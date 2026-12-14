-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0014: Live Right To Match (RTM) Auction Flow During Bidding

-- 1. Extend auction_state with RTM tracking columns and statuses
ALTER TABLE public.auction_state
  ADD COLUMN IF NOT EXISTS rtm_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rtm_initial_bid bigint;

DO $$
DECLARE
  v_con_name text;
BEGIN
  FOR v_con_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'auction_state'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%bidding_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.auction_state DROP CONSTRAINT IF EXISTS %I', v_con_name);
  END LOOP;
END $$;

ALTER TABLE public.auction_state
  ADD CONSTRAINT auction_state_bidding_status_check
  CHECK (
    bidding_status IN (
      'idle',
      'nominated',
      'bidding',
      'paused',
      'rtm_offer',
      'rtm_counter',
      'rtm_match',
      'sold',
      'unsold'
    )
  );

-- 2. Extend auction_events event_type constraint to record full RTM lifecycle
DO $$
DECLARE
  v_con_name text;
BEGIN
  FOR v_con_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'auction_events'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%event_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.auction_events DROP CONSTRAINT IF EXISTS %I', v_con_name);
  END LOOP;
END $$;

ALTER TABLE public.auction_events
  ADD CONSTRAINT auction_events_event_type_check
  CHECK (
    event_type IN (
      'PLAYER_NOMINATED',
      'BIDDING_STARTED',
      'BID_ACCEPTED',
      'BID_REJECTED',
      'TIMER_EXTENDED',
      'AUCTION_PAUSED',
      'AUCTION_RESUMED',
      'PLAYER_SOLD',
      'PLAYER_UNSOLD',
      'PLAYER_WITHDRAWN',
      'PLAYER_RETAINED',
      'PLAYER_UNRETAINED',
      'RTM_EXERCISED',
      'RTM_OFFERED',
      'RTM_ACCEPTED',
      'RTM_COUNTER_BID',
      'RTM_COUNTER_SKIPPED',
      'RTM_DECLINED',
      'PLAYER_REAUCTIONED',
      'AUCTION_UNDONE',
      'AUCTION_COMPLETED'
    )
  );

-- 3. Private helper: check whether a team is an active team_owner controlled franchise
CREATE OR REPLACE FUNCTION private.is_team_owner_for_team(
  p_auction_id uuid,
  p_team_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.auction_members m
    WHERE m.auction_id = p_auction_id
      AND m.team_id = p_team_id
      AND m.user_id = p_user_id
      AND m.role = 'team_owner'
      AND m.membership_status = 'active'
  );
$$;

-- 4. Private helper: identify and validate eligible previous team for RTM
CREATE OR REPLACE FUNCTION private.find_eligible_rtm_team(
  p_auction_id uuid,
  p_player public.players,
  p_highest_team_id uuid,
  p_current_bid bigint
)
RETURNS public.teams
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auction public.auctions;
  v_prev_name text;
  v_team public.teams;
  v_squad_count integer;
  v_overseas_count integer;
  v_mandatory_reserve bigint;
BEGIN
  IF p_player.previous_team IS NULL OR btrim(p_player.previous_team) = '' THEN
    RETURN NULL;
  END IF;

  v_prev_name := lower(btrim(p_player.previous_team));

  SELECT t.* INTO v_team
  FROM public.teams t
  WHERE t.auction_id = p_auction_id
    AND t.id <> p_highest_team_id
    AND (
      lower(btrim(t.team_name)) = v_prev_name
      OR lower(btrim(t.team_code)) = v_prev_name
      OR (v_prev_name = 'royal challengers bangalore' AND lower(btrim(t.team_name)) = 'royal challengers bengaluru')
    )
    AND EXISTS (
      SELECT 1
      FROM public.auction_members m
      WHERE m.auction_id = p_auction_id
        AND m.team_id = t.id
        AND m.role = 'team_owner'
        AND m.membership_status = 'active'
    )
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;

  SELECT count(*) INTO v_squad_count
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND team_id = v_team.id;

  IF v_squad_count >= LEAST(v_team.squad_limit, v_auction.squad_maximum) THEN
    RETURN NULL;
  END IF;

  IF v_auction.overseas_limit IS NOT NULL AND lower(btrim(p_player.nationality)) <> lower(btrim(v_auction.home_country)) THEN
    SELECT count(*) INTO v_overseas_count
    FROM public.team_squad ts
    JOIN public.players p ON p.id = ts.player_id
    WHERE ts.auction_id = p_auction_id
      AND ts.team_id = v_team.id
      AND lower(btrim(p.nationality)) <> lower(btrim(v_auction.home_country));

    IF v_overseas_count >= v_auction.overseas_limit THEN
      RETURN NULL;
    END IF;
  END IF;

  IF v_team.remaining_purse < p_current_bid THEN
    RETURN NULL;
  END IF;

  v_mandatory_reserve := GREATEST(0, v_auction.squad_minimum - (v_squad_count + 1)) * GREATEST(0, v_auction.min_base_price);
  IF (v_team.remaining_purse - p_current_bid) < v_mandatory_reserve THEN
    RETURN NULL;
  END IF;

  RETURN v_team;
END;
$$;

-- 5. Private helper: finalize SOLD transfer (standard auction or RTM)
CREATE OR REPLACE FUNCTION private.finalize_player_sale(
  p_auction_id uuid,
  p_actor_uid uuid,
  p_winning_team_id uuid,
  p_final_price bigint,
  p_purchase_type text,
  p_highest_bidder_user_id uuid,
  p_auto_settled boolean DEFAULT false
)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_state public.auction_state;
  v_ap public.auction_players;
  v_team public.teams;
  v_auction public.auctions;
  v_player public.players;
  v_squad_count integer;
  v_overseas_count integer;
  v_mandatory_reserve bigint;
  v_seq bigint;
  v_prev_highest_team uuid;
BEGIN
  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id;
  v_prev_highest_team := v_state.highest_team_id;

  SELECT * INTO v_ap FROM public.auction_players WHERE id = v_state.current_auction_player_id FOR UPDATE;
  IF NOT FOUND OR v_ap.auction_status = 'sold' THEN
    RAISE EXCEPTION 'Player is already sold or unavailable in this auction';
  END IF;

  SELECT * INTO v_player FROM public.players WHERE id = v_ap.player_id;
  SELECT * INTO v_team FROM public.teams WHERE id = p_winning_team_id AND auction_id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Winning team not found in this auction';
  END IF;

  SELECT count(*) INTO v_squad_count
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND team_id = v_team.id;

  IF v_squad_count >= LEAST(v_team.squad_limit, v_auction.squad_maximum) THEN
    RAISE EXCEPTION 'Winning team squad limit has been reached';
  END IF;

  IF v_auction.overseas_limit IS NOT NULL AND lower(btrim(v_player.nationality)) <> lower(btrim(v_auction.home_country)) THEN
    SELECT count(*) INTO v_overseas_count
    FROM public.team_squad ts
    JOIN public.players p ON p.id = ts.player_id
    WHERE ts.auction_id = p_auction_id
      AND ts.team_id = v_team.id
      AND lower(btrim(p.nationality)) <> lower(btrim(v_auction.home_country));

    IF v_overseas_count >= v_auction.overseas_limit THEN
      RAISE EXCEPTION 'Winning team overseas player limit reached';
    END IF;
  END IF;

  IF v_team.remaining_purse < p_final_price THEN
    RAISE EXCEPTION 'Winning team has insufficient remaining purse';
  END IF;

  v_mandatory_reserve := GREATEST(0, v_auction.squad_minimum - (v_squad_count + 1)) * GREATEST(0, v_auction.min_base_price);
  IF (v_team.remaining_purse - p_final_price) < v_mandatory_reserve THEN
    RAISE EXCEPTION 'Insufficient purse after reserving funds for mandatory squad slots';
  END IF;

  UPDATE public.teams
  SET remaining_purse = remaining_purse - p_final_price
  WHERE id = v_team.id;

  INSERT INTO public.team_squad (auction_id, team_id, player_id, auction_player_id, purchase_price, purchase_type)
  VALUES (p_auction_id, v_team.id, v_ap.player_id, v_ap.id, p_final_price, p_purchase_type);

  UPDATE public.auction_players
  SET
    auction_status = 'sold',
    final_price = p_final_price,
    winning_team_id = v_team.id,
    completed_at = now()
  WHERE id = v_ap.id;

  UPDATE public.auction_state
  SET
    bidding_status = 'sold',
    highest_team_id = v_team.id,
    highest_bid = p_final_price,
    highest_bidder_user_id = CASE WHEN p_purchase_type = 'RTM' THEN p_actor_uid ELSE COALESCE(p_highest_bidder_user_id, highest_bidder_user_id) END,
    rtm_team_id = CASE WHEN p_purchase_type = 'RTM' THEN v_team.id ELSE NULL END,
    bid_ends_at = now(),
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  IF p_purchase_type = 'RTM' THEN
    v_seq := private.next_event_seq(p_auction_id);
    INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
    VALUES (
      p_auction_id,
      'RTM_EXERCISED',
      p_actor_uid,
      v_team.id,
      v_ap.player_id,
      jsonb_build_object(
        'auction_player_id', v_ap.id,
        'rtm_team_id', v_team.id,
        'previous_highest_team_id', v_prev_highest_team,
        'initial_winning_bid', v_state.rtm_initial_bid,
        'final_price', p_final_price
      ),
      v_seq
    );
  END IF;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'PLAYER_SOLD',
    p_actor_uid,
    v_team.id,
    v_ap.player_id,
    jsonb_build_object(
      'auction_player_id', v_ap.id,
      'final_price', p_final_price,
      'winning_team_id', v_team.id,
      'highest_bidder_user_id', v_state.highest_bidder_user_id,
      'purchase_type', p_purchase_type,
      'auto_settled', p_auto_settled
    ),
    v_seq
  );

  PERFORM private.log_audit(
    p_auction_id,
    p_actor_uid,
    CASE WHEN p_purchase_type = 'RTM' THEN 'PLAYER_RTM_SOLD' WHEN p_auto_settled THEN 'PLAYER_AUTO_SOLD' ELSE 'PLAYER_SOLD' END,
    'info',
    jsonb_build_object('player_id', v_ap.player_id, 'team_id', v_team.id, 'price', p_final_price, 'purchase_type', p_purchase_type)
  );

  RETURN v_state;
END;
$$;

-- 6. Guard nominate_player & nominate_random_player against active RTM states and clear rtm columns
CREATE OR REPLACE FUNCTION public.nominate_player(
  p_auction_id uuid,
  p_auction_player_id uuid
)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_state public.auction_state;
  v_ap public.auction_players;
  v_next_order integer;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_NOMINATE', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'Admin privileges required to nominate players';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF v_auction.status <> 'live' THEN
    RAISE EXCEPTION 'Auction must be live to nominate a player';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status IN ('nominated', 'bidding', 'paused', 'rtm_offer', 'rtm_counter', 'rtm_match') THEN
    RAISE EXCEPTION 'Complete or resolve the current nominated player first';
  END IF;

  SELECT * INTO v_ap
  FROM public.auction_players
  WHERE id = p_auction_player_id AND auction_id = p_auction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found in this auction';
  END IF;

  IF v_ap.auction_status <> 'available' THEN
    RAISE EXCEPTION 'Only available players can be nominated (current status: %)', v_ap.auction_status;
  END IF;

  SELECT COALESCE(MAX(nomination_order), 0) + 1 INTO v_next_order
  FROM public.auction_players WHERE auction_id = p_auction_id;

  UPDATE public.auction_players
  SET auction_status = 'nominated', nomination_order = v_next_order, nominated_at = now()
  WHERE id = v_ap.id;

  UPDATE public.auction_state
  SET
    current_player_id = v_ap.player_id,
    current_auction_player_id = v_ap.id,
    highest_bid = NULL,
    highest_team_id = NULL,
    highest_bidder_user_id = NULL,
    rtm_team_id = NULL,
    rtm_initial_bid = NULL,
    bidding_status = 'nominated',
    bid_started_at = NULL,
    bid_ends_at = NULL,
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'PLAYER_NOMINATED',
    v_uid,
    v_ap.player_id,
    jsonb_build_object('auction_player_id', v_ap.id, 'nomination_order', v_next_order),
    v_seq
  );

  RETURN v_state;
END;
$$;

CREATE OR REPLACE FUNCTION public.nominate_random_player(p_auction_id uuid)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_state public.auction_state;
  v_ap public.auction_players;
  v_next_order integer;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_RANDOM_NOMINATE', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'Admin privileges required to nominate players';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF v_auction.status <> 'live' THEN
    RAISE EXCEPTION 'Auction must be live to nominate a player';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status IN ('nominated', 'bidding', 'paused', 'rtm_offer', 'rtm_counter', 'rtm_match') THEN
    RAISE EXCEPTION 'Complete or resolve the current nominated player first';
  END IF;

  SELECT * INTO v_ap
  FROM public.auction_players
  WHERE auction_id = p_auction_id AND auction_status = 'available'
  ORDER BY random()
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No available players left to nominate';
  END IF;

  SELECT COALESCE(MAX(nomination_order), 0) + 1 INTO v_next_order
  FROM public.auction_players WHERE auction_id = p_auction_id;

  UPDATE public.auction_players
  SET auction_status = 'nominated', nomination_order = v_next_order, nominated_at = now()
  WHERE id = v_ap.id;

  UPDATE public.auction_state
  SET
    current_player_id = v_ap.player_id,
    current_auction_player_id = v_ap.id,
    highest_bid = NULL,
    highest_team_id = NULL,
    highest_bidder_user_id = NULL,
    rtm_team_id = NULL,
    rtm_initial_bid = NULL,
    bidding_status = 'nominated',
    bid_started_at = NULL,
    bid_ends_at = NULL,
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'PLAYER_NOMINATED',
    v_uid,
    v_ap.player_id,
    jsonb_build_object('auction_player_id', v_ap.id, 'nomination_order', v_next_order, 'mode', 'random'),
    v_seq
  );

  RETURN v_state;
END;
$$;

-- 7. Update confirm_sold: offer RTM if eligible previous_team exists, else finalize SOLD
CREATE OR REPLACE FUNCTION public.confirm_sold(p_auction_id uuid)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_state public.auction_state;
  v_ap public.auction_players;
  v_player public.players;
  v_rtm_team public.teams;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_CONFIRM_SOLD', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status NOT IN ('bidding', 'paused') OR v_state.current_auction_player_id IS NULL THEN
    RAISE EXCEPTION 'No active bidding player to mark SOLD';
  END IF;

  IF v_state.highest_team_id IS NULL OR v_state.highest_bid IS NULL THEN
    RAISE EXCEPTION 'Cannot mark SOLD without an accepted bid';
  END IF;

  SELECT * INTO v_ap FROM public.auction_players WHERE id = v_state.current_auction_player_id FOR UPDATE;
  IF v_ap.auction_status = 'sold' THEN
    RAISE EXCEPTION 'Player is already sold in this auction';
  END IF;

  SELECT * INTO v_player FROM public.players WHERE id = v_ap.player_id;
  v_rtm_team := private.find_eligible_rtm_team(p_auction_id, v_player, v_state.highest_team_id, v_state.highest_bid);

  IF v_rtm_team.id IS NOT NULL THEN
    UPDATE public.auction_state
    SET
      bidding_status = 'rtm_offer',
      rtm_team_id = v_rtm_team.id,
      rtm_initial_bid = v_state.highest_bid,
      bid_ends_at = now(),
      state_version = state_version + 1,
      updated_at = now()
    WHERE auction_id = p_auction_id
    RETURNING * INTO v_state;

    v_seq := private.next_event_seq(p_auction_id);
    INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
    VALUES (
      p_auction_id,
      'RTM_OFFERED',
      v_uid,
      v_rtm_team.id,
      v_ap.player_id,
      jsonb_build_object(
        'auction_player_id', v_ap.id,
        'rtm_team_id', v_rtm_team.id,
        'highest_team_id', v_state.highest_team_id,
        'highest_bid', v_state.highest_bid
      ),
      v_seq
    );

    RETURN v_state;
  END IF;

  RETURN private.finalize_player_sale(
    p_auction_id,
    v_uid,
    v_state.highest_team_id,
    v_state.highest_bid,
    'auction',
    v_state.highest_bidder_user_id,
    false
  );
END;
$$;

-- 8. Update resolve_expired_round: offer RTM if eligible previous_team exists, else auto-SOLD or UNSOLD
CREATE OR REPLACE FUNCTION public.resolve_expired_round(p_auction_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_state public.auction_state;
  v_ap public.auction_players;
  v_player public.players;
  v_rtm_team public.teams;
  v_seq bigint;
BEGIN
  IF v_uid IS NULL OR NOT private.is_auction_member(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Active auction membership required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF NOT FOUND OR v_auction.status <> 'live' THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'Auction not live');
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;

  IF v_state.bidding_status <> 'bidding' OR v_state.current_auction_player_id IS NULL THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'Round already settled or not bidding');
  END IF;

  IF v_state.bid_ends_at IS NULL OR now() < v_state.bid_ends_at THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'Countdown has not expired yet');
  END IF;

  SELECT * INTO v_ap FROM public.auction_players WHERE id = v_state.current_auction_player_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('resolved', false, 'reason', 'Auction player missing');
  END IF;

  IF v_state.highest_team_id IS NOT NULL AND v_state.highest_bid IS NOT NULL THEN
    IF v_ap.auction_status = 'sold' THEN
      RETURN jsonb_build_object('resolved', false, 'reason', 'Already sold');
    END IF;

    SELECT * INTO v_player FROM public.players WHERE id = v_ap.player_id;
    v_rtm_team := private.find_eligible_rtm_team(p_auction_id, v_player, v_state.highest_team_id, v_state.highest_bid);

    IF v_rtm_team.id IS NOT NULL THEN
      UPDATE public.auction_state
      SET
        bidding_status = 'rtm_offer',
        rtm_team_id = v_rtm_team.id,
        rtm_initial_bid = v_state.highest_bid,
        bid_ends_at = now(),
        state_version = state_version + 1,
        updated_at = now()
      WHERE auction_id = p_auction_id
      RETURNING * INTO v_state;

      v_seq := private.next_event_seq(p_auction_id);
      INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
      VALUES (
        p_auction_id,
        'RTM_OFFERED',
        v_uid,
        v_rtm_team.id,
        v_ap.player_id,
        jsonb_build_object(
          'auction_player_id', v_ap.id,
          'rtm_team_id', v_rtm_team.id,
          'highest_team_id', v_state.highest_team_id,
          'highest_bid', v_state.highest_bid,
          'auto_settled', true
        ),
        v_seq
      );

      RETURN jsonb_build_object('resolved', true, 'outcome', 'rtm_offer', 'state', to_jsonb(v_state));
    END IF;

    v_state := private.finalize_player_sale(
      p_auction_id,
      v_uid,
      v_state.highest_team_id,
      v_state.highest_bid,
      'auction',
      v_state.highest_bidder_user_id,
      true
    );
    RETURN jsonb_build_object('resolved', true, 'outcome', 'sold', 'state', to_jsonb(v_state));
  END IF;

  -- Otherwise no bids placed -> auto-mark UNSOLD
  UPDATE public.auction_players
  SET
    auction_status = 'unsold',
    final_price = NULL,
    winning_team_id = NULL,
    completed_at = now()
  WHERE id = v_ap.id;

  UPDATE public.auction_state
  SET
    bidding_status = 'unsold',
    highest_bid = NULL,
    highest_team_id = NULL,
    highest_bidder_user_id = NULL,
    rtm_team_id = NULL,
    rtm_initial_bid = NULL,
    bid_ends_at = now(),
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'PLAYER_UNSOLD',
    v_uid,
    v_ap.player_id,
    jsonb_build_object('auction_player_id', v_ap.id, 'auto_settled', true),
    v_seq
  );

  RETURN jsonb_build_object('resolved', true, 'outcome', 'unsold', 'state', to_jsonb(v_state));
END;
$$;

-- 9. RTM STEP 2/3: Previous team accepts or declines initial RTM offer
CREATE OR REPLACE FUNCTION public.respond_rtm_offer(
  p_auction_id uuid,
  p_accept boolean
)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_state public.auction_state;
  v_ap public.auction_players;
  v_player public.players;
  v_rtm_check public.teams;
  v_is_rtm_owner boolean;
  v_is_admin boolean;
  v_seq bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status <> 'rtm_offer' OR v_state.rtm_team_id IS NULL OR v_state.current_auction_player_id IS NULL THEN
    RAISE EXCEPTION 'No active RTM offer pending';
  END IF;

  v_is_rtm_owner := private.is_team_owner_for_team(p_auction_id, v_state.rtm_team_id, v_uid);
  v_is_admin := private.is_auction_admin(p_auction_id, v_uid);

  IF p_accept AND NOT v_is_rtm_owner THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_RTM_ACCEPT', 'security', jsonb_build_object('rtm_team_id', v_state.rtm_team_id));
    RAISE EXCEPTION 'Only the previous team owner can accept the RTM offer';
  END IF;

  IF NOT p_accept AND NOT v_is_rtm_owner AND NOT v_is_admin THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_RTM_DECLINE', 'security', jsonb_build_object('rtm_team_id', v_state.rtm_team_id));
    RAISE EXCEPTION 'Only the previous team owner or admin can decline the RTM offer';
  END IF;

  SELECT * INTO v_ap FROM public.auction_players WHERE id = v_state.current_auction_player_id FOR UPDATE;
  SELECT * INTO v_player FROM public.players WHERE id = v_ap.player_id;

  IF NOT p_accept THEN
    v_seq := private.next_event_seq(p_auction_id);
    INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
    VALUES (
      p_auction_id,
      'RTM_DECLINED',
      v_uid,
      v_state.rtm_team_id,
      v_ap.player_id,
      jsonb_build_object(
        'auction_player_id', v_ap.id,
        'stage', 'offer',
        'price', v_state.highest_bid,
        'highest_team_id', v_state.highest_team_id
      ),
      v_seq
    );

    RETURN private.finalize_player_sale(
      p_auction_id,
      v_uid,
      v_state.highest_team_id,
      v_state.highest_bid,
      'auction',
      v_state.highest_bidder_user_id,
      false
    );
  END IF;

  -- Re-verify previous team still satisfies purse/squad/overseas rules
  v_rtm_check := private.find_eligible_rtm_team(p_auction_id, v_player, v_state.highest_team_id, v_state.highest_bid);
  IF v_rtm_check.id IS NULL THEN
    RAISE EXCEPTION 'Previous team no longer meets purse, squad, or overseas eligibility for RTM';
  END IF;

  UPDATE public.auction_state
  SET
    bidding_status = 'rtm_counter',
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'RTM_ACCEPTED',
    v_uid,
    v_state.rtm_team_id,
    v_ap.player_id,
    jsonb_build_object(
      'auction_player_id', v_ap.id,
      'current_bid', v_state.highest_bid,
      'highest_team_id', v_state.highest_team_id
    ),
    v_seq
  );

  RETURN v_state;
END;
$$;

-- 10. RTM STEP 3: Highest bidder submits ONE final bid increase (or passes with NULL)
CREATE OR REPLACE FUNCTION public.submit_rtm_counter_bid(
  p_auction_id uuid,
  p_new_bid bigint DEFAULT NULL
)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_state public.auction_state;
  v_ap public.auction_players;
  v_team public.teams;
  v_is_highest_owner boolean;
  v_is_admin boolean;
  v_min_required bigint;
  v_squad_count integer;
  v_mandatory_reserve bigint;
  v_next_bid_seq integer;
  v_prev_bid bigint;
  v_seq bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status <> 'rtm_counter' OR v_state.highest_team_id IS NULL OR v_state.rtm_team_id IS NULL THEN
    RAISE EXCEPTION 'Auction is not awaiting an RTM counter-bid';
  END IF;

  v_is_highest_owner := private.is_team_owner_for_team(p_auction_id, v_state.highest_team_id, v_uid);
  v_is_admin := private.is_auction_admin(p_auction_id, v_uid);

  IF p_new_bid IS NOT NULL AND NOT v_is_highest_owner THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_RTM_COUNTER', 'security', jsonb_build_object('highest_team_id', v_state.highest_team_id));
    RAISE EXCEPTION 'Only the current highest bidding team can raise the bid';
  END IF;

  IF p_new_bid IS NULL AND NOT v_is_highest_owner AND NOT v_is_admin THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_RTM_PASS', 'security', jsonb_build_object('highest_team_id', v_state.highest_team_id));
    RAISE EXCEPTION 'Only the highest bidding team or admin can pass the counter-bid';
  END IF;

  SELECT * INTO v_ap FROM public.auction_players WHERE id = v_state.current_auction_player_id FOR UPDATE;
  v_prev_bid := v_state.highest_bid;

  IF p_new_bid IS NOT NULL THEN
    v_min_required := v_prev_bid + GREATEST(1, v_auction.minimum_increment);
    IF p_new_bid < v_min_required THEN
      RAISE EXCEPTION 'Counter-bid (%) must be at least %', p_new_bid, v_min_required;
    END IF;

    SELECT * INTO v_team FROM public.teams WHERE id = v_state.highest_team_id AND auction_id = p_auction_id FOR UPDATE;
    SELECT count(*) INTO v_squad_count
    FROM public.team_squad
    WHERE auction_id = p_auction_id AND team_id = v_team.id;

    IF v_squad_count >= LEAST(v_team.squad_limit, v_auction.squad_maximum) THEN
      RAISE EXCEPTION 'Squad capacity reached';
    END IF;

    IF p_new_bid > v_team.remaining_purse THEN
      RAISE EXCEPTION 'Insufficient remaining purse for counter-bid';
    END IF;

    v_mandatory_reserve := GREATEST(0, v_auction.squad_minimum - (v_squad_count + 1)) * GREATEST(0, v_auction.min_base_price);
    IF (v_team.remaining_purse - p_new_bid) < v_mandatory_reserve THEN
      RAISE EXCEPTION 'Insufficient purse after reserving funds for mandatory squad slots';
    END IF;

    SELECT COALESCE(MAX(bid_sequence), 0) + 1 INTO v_next_bid_seq
    FROM public.bids WHERE auction_player_id = v_ap.id;

    INSERT INTO public.bids (auction_id, auction_player_id, team_id, bidder_user_id, bid_amount, bid_sequence)
    VALUES (p_auction_id, v_ap.id, v_team.id, v_uid, p_new_bid, v_next_bid_seq);

    UPDATE public.auction_state
    SET
      highest_bid = p_new_bid,
      highest_bidder_user_id = v_uid,
      bidding_status = 'rtm_match',
      state_version = state_version + 1,
      updated_at = now()
    WHERE auction_id = p_auction_id
    RETURNING * INTO v_state;

    v_seq := private.next_event_seq(p_auction_id);
    INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
    VALUES (
      p_auction_id,
      'RTM_COUNTER_BID',
      v_uid,
      v_team.id,
      v_ap.player_id,
      jsonb_build_object(
        'auction_player_id', v_ap.id,
        'previous_bid', v_prev_bid,
        'revised_bid', p_new_bid,
        'rtm_team_id', v_state.rtm_team_id
      ),
      v_seq
    );

    RETURN v_state;
  END IF;

  -- Highest bidder chose not to raise further -> proceed to RTM match at current highest_bid
  UPDATE public.auction_state
  SET
    bidding_status = 'rtm_match',
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'RTM_COUNTER_SKIPPED',
    v_uid,
    v_state.highest_team_id,
    v_ap.player_id,
    jsonb_build_object(
      'auction_player_id', v_ap.id,
      'kept_bid', v_prev_bid,
      'rtm_team_id', v_state.rtm_team_id
    ),
    v_seq
  );

  RETURN v_state;
END;
$$;

-- 11. RTM STEP 4-8: Previous team matches the revised bid OR declines (awarding to highest bidder)
CREATE OR REPLACE FUNCTION public.finalize_rtm_match(
  p_auction_id uuid,
  p_match boolean
)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_state public.auction_state;
  v_ap public.auction_players;
  v_is_rtm_owner boolean;
  v_is_admin boolean;
  v_seq bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status <> 'rtm_match' OR v_state.rtm_team_id IS NULL OR v_state.highest_team_id IS NULL THEN
    RAISE EXCEPTION 'Auction is not awaiting final RTM match decision';
  END IF;

  v_is_rtm_owner := private.is_team_owner_for_team(p_auction_id, v_state.rtm_team_id, v_uid);
  v_is_admin := private.is_auction_admin(p_auction_id, v_uid);

  IF p_match AND NOT v_is_rtm_owner THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_RTM_MATCH', 'security', jsonb_build_object('rtm_team_id', v_state.rtm_team_id));
    RAISE EXCEPTION 'Only the previous team owner can confirm matching the revised bid';
  END IF;

  IF NOT p_match AND NOT v_is_rtm_owner AND NOT v_is_admin THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_RTM_MATCH_DECLINE', 'security', jsonb_build_object('rtm_team_id', v_state.rtm_team_id));
    RAISE EXCEPTION 'Only the previous team owner or admin can decline the RTM match';
  END IF;

  SELECT * INTO v_ap FROM public.auction_players WHERE id = v_state.current_auction_player_id FOR UPDATE;

  IF p_match THEN
    RETURN private.finalize_player_sale(
      p_auction_id,
      v_uid,
      v_state.rtm_team_id,
      v_state.highest_bid,
      'RTM',
      v_uid,
      false
    );
  END IF;

  -- Declined to match -> highest bidder retains player at highest_bid
  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'RTM_DECLINED',
    v_uid,
    v_state.rtm_team_id,
    v_ap.player_id,
    jsonb_build_object(
      'auction_player_id', v_ap.id,
      'stage', 'match',
      'price', v_state.highest_bid,
      'highest_team_id', v_state.highest_team_id
    ),
    v_seq
  );

  RETURN private.finalize_player_sale(
    p_auction_id,
    v_uid,
    v_state.highest_team_id,
    v_state.highest_bid,
    'auction',
    v_state.highest_bidder_user_id,
    false
  );
END;
$$;

-- Permissions
REVOKE ALL ON FUNCTION private.is_team_owner_for_team(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.find_eligible_rtm_team(uuid, public.players, uuid, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.finalize_player_sale(uuid, uuid, uuid, bigint, text, uuid, boolean) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.respond_rtm_offer(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_rtm_offer(uuid, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.submit_rtm_counter_bid(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_rtm_counter_bid(uuid, bigint) TO authenticated;

REVOKE ALL ON FUNCTION public.finalize_rtm_match(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_rtm_match(uuid, boolean) TO authenticated;
