-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0003: Server-Authoritative Atomic Auction RPCs

-- Helper: Next event sequence number (must be called under auction_state lock)
CREATE OR REPLACE FUNCTION private.next_event_seq(p_auction_id uuid)
RETURNS bigint
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(MAX(sequence_number), 0) + 1
  FROM public.auction_events
  WHERE auction_id = p_auction_id;
$$;

-- Helper: Log audit event
CREATE OR REPLACE FUNCTION private.log_audit(
  p_auction_id uuid,
  p_actor_id uuid,
  p_action text,
  p_severity text,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.audit_logs (auction_id, actor_user_id, action, severity, details)
  VALUES (p_auction_id, p_actor_id, p_action, p_severity, p_details);
$$;

-- 1. SERVER CLOCK SYNC
CREATE OR REPLACE FUNCTION public.get_server_time()
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT now();
$$;

-- 2. CREATE AUCTION ROOM
CREATE OR REPLACE FUNCTION public.create_auction_room(
  p_auction_name text,
  p_tournament_name text,
  p_season text,
  p_description text,
  p_auction_date timestamptz,
  p_host_name text,
  p_visibility text,
  p_currency text,
  p_max_teams integer,
  p_initial_purse bigint,
  p_minimum_increment bigint,
  p_min_base_price bigint,
  p_max_base_price bigint,
  p_bid_timer_seconds integer,
  p_timer_extension_seconds integer,
  p_timer_extension_threshold_seconds integer,
  p_squad_minimum integer,
  p_squad_maximum integer,
  p_overseas_limit integer,
  p_home_country text,
  p_retention_enabled boolean,
  p_max_retained_players integer,
  p_rtm_enabled boolean,
  p_allow_spectators boolean,
  p_allow_multiple_owners_per_team boolean,
  p_open_lobby boolean DEFAULT false
)
RETURNS public.auctions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text;
  v_auction public.auctions;
  v_attempts integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Generate unique 6-character alphanumeric room code
  LOOP
    v_attempts := v_attempts + 1;
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.auctions WHERE room_code = v_code);
    IF v_attempts > 15 THEN
      RAISE EXCEPTION 'Unable to generate unique room code';
    END IF;
  END LOOP;

  INSERT INTO public.auctions (
    auction_name, tournament_name, season, description, auction_date, host_name,
    created_by, room_code, status, visibility, currency, max_teams,
    initial_purse, minimum_increment, min_base_price, max_base_price,
    bid_timer_seconds, timer_extension_seconds, timer_extension_threshold_seconds,
    squad_minimum, squad_maximum, overseas_limit, home_country,
    retention_enabled, max_retained_players, rtm_enabled,
    allow_spectators, allow_multiple_owners_per_team
  ) VALUES (
    trim(p_auction_name), NULLIF(trim(p_tournament_name), ''), trim(p_season), p_description, p_auction_date, p_host_name,
    v_uid, v_code, CASE WHEN p_open_lobby THEN 'lobby' ELSE 'draft' END, p_visibility, p_currency, p_max_teams,
    p_initial_purse, p_minimum_increment, p_min_base_price, p_max_base_price,
    p_bid_timer_seconds, p_timer_extension_seconds, p_timer_extension_threshold_seconds,
    p_squad_minimum, p_squad_maximum, p_overseas_limit, COALESCE(NULLIF(trim(p_home_country), ''), 'India'),
    p_retention_enabled, p_max_retained_players, p_rtm_enabled,
    p_allow_spectators, p_allow_multiple_owners_per_team
  )
  RETURNING * INTO v_auction;

  INSERT INTO public.auction_members (auction_id, user_id, role, membership_status, is_ready)
  VALUES (v_auction.id, v_uid, 'admin', 'active', true);

  INSERT INTO public.auction_state (auction_id, bidding_status, state_version)
  VALUES (v_auction.id, 'idle', 1);

  PERFORM private.log_audit(v_auction.id, v_uid, 'AUCTION_CREATED', 'info', jsonb_build_object('room_code', v_code));

  RETURN v_auction;
END;
$$;

-- 3. JOIN AUCTION BY ROOM CODE
CREATE OR REPLACE FUNCTION public.join_auction_by_code(
  p_room_code text,
  p_as_spectator boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_member public.auction_members;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_auction
  FROM public.auctions
  WHERE room_code = upper(trim(p_room_code));

  IF NOT FOUND THEN
    PERFORM private.log_audit(NULL, v_uid, 'JOIN_INVALID_ROOM_CODE', 'warning', jsonb_build_object('room_code', p_room_code));
    RAISE EXCEPTION 'Invalid room code';
  END IF;

  IF v_auction.status = 'cancelled' THEN
    RAISE EXCEPTION 'This auction has been cancelled';
  END IF;

  IF v_auction.status = 'draft' AND v_auction.created_by <> v_uid THEN
    PERFORM private.log_audit(v_auction.id, v_uid, 'JOIN_DRAFT_BLOCKED', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'This auction lobby is not open yet';
  END IF;

  SELECT * INTO v_member
  FROM public.auction_members
  WHERE auction_id = v_auction.id AND user_id = v_uid;

  IF FOUND THEN
    IF v_member.membership_status = 'removed' THEN
      PERFORM private.log_audit(v_auction.id, v_uid, 'REMOVED_USER_REJOIN_BLOCKED', 'security', '{}'::jsonb);
      RAISE EXCEPTION 'You were removed from this auction room by the administrator';
    END IF;

    UPDATE public.auction_members
    SET last_seen_at = now()
    WHERE id = v_member.id
    RETURNING * INTO v_member;
  ELSE
    IF p_as_spectator AND NOT v_auction.allow_spectators THEN
      PERFORM private.log_audit(v_auction.id, v_uid, 'SPECTATOR_JOIN_BLOCKED', 'security', '{}'::jsonb);
      RAISE EXCEPTION 'Spectators are disabled for this auction';
    END IF;

    INSERT INTO public.auction_members (auction_id, user_id, role, membership_status)
    VALUES (
      v_auction.id,
      v_uid,
      CASE WHEN p_as_spectator THEN 'spectator' ELSE 'team_owner' END,
      'active'
    )
    RETURNING * INTO v_member;

    PERFORM private.log_audit(v_auction.id, v_uid, 'MEMBER_JOINED', 'info', jsonb_build_object('role', v_member.role));
  END IF;

  RETURN jsonb_build_object(
    'auction_id', v_auction.id,
    'room_code', v_auction.room_code,
    'role', v_member.role,
    'team_id', v_member.team_id
  );
END;
$$;

-- 4. TOGGLE READY STATUS IN LOBBY
CREATE OR REPLACE FUNCTION public.set_member_ready(
  p_auction_id uuid,
  p_is_ready boolean
)
RETURNS public.auction_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_member public.auction_members;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.auction_members
  SET is_ready = p_is_ready, last_seen_at = now()
  WHERE auction_id = p_auction_id
    AND user_id = v_uid
    AND membership_status = 'active'
  RETURNING * INTO v_member;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active membership required';
  END IF;

  RETURN v_member;
END;
$$;

-- 5. ADMIN: ASSIGN MEMBER TEAM
CREATE OR REPLACE FUNCTION public.assign_member_team(
  p_auction_id uuid,
  p_member_id uuid,
  p_team_id uuid
)
RETURNS public.auction_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_member public.auction_members;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_TEAM_ASSIGN', 'security', jsonb_build_object('member_id', p_member_id));
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;

  IF p_team_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id = p_team_id AND auction_id = p_auction_id) THEN
      RAISE EXCEPTION 'Team does not belong to this auction';
    END IF;

    IF NOT v_auction.allow_multiple_owners_per_team THEN
      IF EXISTS (
        SELECT 1 FROM public.auction_members
        WHERE auction_id = p_auction_id
          AND team_id = p_team_id
          AND id <> p_member_id
          AND membership_status = 'active'
      ) THEN
        RAISE EXCEPTION 'This team already has an assigned owner';
      END IF;
    END IF;
  END IF;

  UPDATE public.auction_members
  SET
    team_id = p_team_id,
    role = CASE
      WHEN role = 'admin' THEN 'admin'
      WHEN p_team_id IS NOT NULL THEN 'team_owner'
      ELSE role
    END
  WHERE id = p_member_id AND auction_id = p_auction_id
  RETURNING * INTO v_member;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found';
  END IF;

  PERFORM private.log_audit(p_auction_id, v_uid, 'MEMBER_TEAM_ASSIGNED', 'info', jsonb_build_object('member_id', p_member_id, 'team_id', p_team_id));
  RETURN v_member;
END;
$$;

-- 6. ADMIN: REMOVE MEMBER
CREATE OR REPLACE FUNCTION public.remove_auction_member(
  p_auction_id uuid,
  p_member_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target public.auction_members;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_target FROM public.auction_members WHERE id = p_member_id AND auction_id = p_auction_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found';
  END IF;
  IF v_target.role = 'admin' THEN
    RAISE EXCEPTION 'Cannot remove the auction administrator';
  END IF;

  UPDATE public.auction_members
  SET membership_status = 'removed', team_id = NULL, is_ready = false
  WHERE id = p_member_id;

  PERFORM private.log_audit(p_auction_id, v_uid, 'MEMBER_REMOVED', 'warning', jsonb_build_object('removed_user_id', v_target.user_id));
END;
$$;

-- 7. ADMIN: OPEN LOBBY OR START AUCTION
CREATE OR REPLACE FUNCTION public.open_auction_lobby(p_auction_id uuid)
RETURNS public.auctions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  UPDATE public.auctions
  SET status = 'lobby'
  WHERE id = p_auction_id AND status = 'draft'
  RETURNING * INTO v_auction;

  IF NOT FOUND THEN
    SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  END IF;

  PERFORM private.log_audit(p_auction_id, v_uid, 'LOBBY_OPENED', 'info', '{}'::jsonb);
  RETURN v_auction;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_auction(p_auction_id uuid)
RETURNS public.auctions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_team_count integer;
  v_player_count integer;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT count(*) INTO v_team_count FROM public.teams WHERE auction_id = p_auction_id;
  IF v_team_count < 2 THEN
    RAISE EXCEPTION 'At least 2 teams are required to start the auction';
  END IF;

  SELECT count(*) INTO v_player_count FROM public.auction_players WHERE auction_id = p_auction_id;
  IF v_player_count < 1 THEN
    RAISE EXCEPTION 'Import or add at least 1 player before starting the auction';
  END IF;

  UPDATE public.auctions
  SET status = 'live', started_at = COALESCE(started_at, now())
  WHERE id = p_auction_id AND status IN ('draft', 'lobby', 'paused')
  RETURNING * INTO v_auction;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction cannot be started from its current status';
  END IF;

  PERFORM private.log_audit(p_auction_id, v_uid, 'AUCTION_STARTED', 'info', '{}'::jsonb);
  RETURN v_auction;
END;
$$;

-- 8. ADMIN: MANUAL PLAYER NOMINATION (Never automatic)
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
  IF v_state.bidding_status IN ('nominated', 'bidding', 'paused') THEN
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

-- 9. ADMIN: OPEN BIDDING ON NOMINATED PLAYER
CREATE OR REPLACE FUNCTION public.start_bidding(p_auction_id uuid)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_state public.auction_state;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF v_auction.status <> 'live' THEN
    RAISE EXCEPTION 'Auction is not live';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status <> 'nominated' OR v_state.current_auction_player_id IS NULL THEN
    RAISE EXCEPTION 'A nominated player is required before opening bidding';
  END IF;

  UPDATE public.auction_players
  SET auction_status = 'bidding'
  WHERE id = v_state.current_auction_player_id;

  UPDATE public.auction_state
  SET
    bidding_status = 'bidding',
    bid_started_at = now(),
    bid_ends_at = now() + make_interval(secs => v_auction.bid_timer_seconds),
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'BIDDING_STARTED',
    v_uid,
    v_state.current_player_id,
    jsonb_build_object('auction_player_id', v_state.current_auction_player_id, 'bid_ends_at', v_state.bid_ends_at),
    v_seq
  );

  RETURN v_state;
END;
$$;

-- 10. TEAM OWNER: PLACE ATOMIC BID
CREATE OR REPLACE FUNCTION public.place_bid(
  p_auction_id uuid,
  p_auction_player_id uuid,
  p_bid_amount bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_member public.auction_members;
  v_state public.auction_state;
  v_team public.teams;
  v_player public.players;
  v_ap public.auction_players;
  v_squad_count integer;
  v_overseas_count integer;
  v_required_min bigint;
  v_mandatory_reserve bigint;
  v_next_bid_seq integer;
  v_new_bid public.bids;
  v_prev_bid bigint;
  v_prev_team uuid;
  v_prev_user uuid;
  v_extended boolean := false;
  v_new_ends_at timestamptz;
  v_seq bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_member
  FROM public.auction_members
  WHERE auction_id = p_auction_id AND user_id = v_uid AND membership_status = 'active';

  IF NOT FOUND OR v_member.role = 'spectator' OR v_member.team_id IS NULL THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_BID_ATTEMPT', 'security', jsonb_build_object('bid_amount', p_bid_amount));
    RAISE EXCEPTION 'Only assigned team owners can place bids';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF v_auction.status <> 'live' THEN
    RAISE EXCEPTION 'Auction is not live';
  END IF;

  -- Lock authoritative auction_state row first to serialize concurrent bids
  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status <> 'bidding' OR v_state.current_auction_player_id <> p_auction_player_id THEN
    RAISE EXCEPTION 'Bidding is not currently open for this player';
  END IF;

  IF v_state.bid_ends_at IS NOT NULL AND now() > v_state.bid_ends_at THEN
    RAISE EXCEPTION 'Bid timer has expired';
  END IF;

  IF v_state.highest_team_id = v_member.team_id THEN
    RAISE EXCEPTION 'Your team already holds the highest bid';
  END IF;

  SELECT * INTO v_ap FROM public.auction_players WHERE id = p_auction_player_id AND auction_id = p_auction_id;
  SELECT * INTO v_player FROM public.players WHERE id = v_ap.player_id;

  v_required_min := CASE
    WHEN v_state.highest_bid IS NULL OR v_state.highest_team_id IS NULL THEN v_player.base_price
    ELSE v_state.highest_bid + v_auction.minimum_increment
  END;

  IF p_bid_amount < v_required_min THEN
    RAISE EXCEPTION 'Bid amount (%) is below minimum required bid (%)', p_bid_amount, v_required_min;
  END IF;

  -- Lock team row for consistent purse and squad check
  SELECT * INTO v_team FROM public.teams WHERE id = v_member.team_id AND auction_id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assigned team not found in this auction';
  END IF;

  SELECT count(*) INTO v_squad_count
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND team_id = v_team.id;

  IF v_squad_count >= LEAST(v_team.squad_limit, v_auction.squad_maximum) THEN
    RAISE EXCEPTION 'Team squad limit reached';
  END IF;

  IF v_auction.overseas_limit IS NOT NULL AND lower(trim(v_player.nationality)) <> lower(trim(v_auction.home_country)) THEN
    SELECT count(*) INTO v_overseas_count
    FROM public.team_squad ts
    JOIN public.players p ON p.id = ts.player_id
    WHERE ts.auction_id = p_auction_id
      AND ts.team_id = v_team.id
      AND lower(trim(p.nationality)) <> lower(trim(v_auction.home_country));

    IF v_overseas_count >= v_auction.overseas_limit THEN
      RAISE EXCEPTION 'Overseas player limit (%) reached for your team', v_auction.overseas_limit;
    END IF;
  END IF;

  IF p_bid_amount > v_team.remaining_purse THEN
    RAISE EXCEPTION 'Insufficient remaining purse';
  END IF;

  v_mandatory_reserve := GREATEST(0, v_auction.squad_minimum - (v_squad_count + 1)) * GREATEST(0, v_auction.min_base_price);
  IF (v_team.remaining_purse - p_bid_amount) < v_mandatory_reserve THEN
    RAISE EXCEPTION 'Insufficient purse after reserving funds for mandatory squad slots';
  END IF;

  SELECT COALESCE(MAX(bid_sequence), 0) + 1 INTO v_next_bid_seq
  FROM public.bids WHERE auction_player_id = p_auction_player_id;

  INSERT INTO public.bids (auction_id, auction_player_id, team_id, bidder_user_id, bid_amount, bid_sequence)
  VALUES (p_auction_id, p_auction_player_id, v_team.id, v_uid, p_bid_amount, v_next_bid_seq)
  RETURNING * INTO v_new_bid;

  v_prev_bid := v_state.highest_bid;
  v_prev_team := v_state.highest_team_id;
  v_prev_user := v_state.highest_bidder_user_id;

  v_new_ends_at := v_state.bid_ends_at;
  IF v_auction.timer_extension_seconds > 0 AND v_state.bid_ends_at IS NOT NULL THEN
    IF EXTRACT(EPOCH FROM (v_state.bid_ends_at - now())) <= v_auction.timer_extension_threshold_seconds THEN
      v_new_ends_at := GREATEST(v_state.bid_ends_at, now() + make_interval(secs => v_auction.timer_extension_seconds));
      v_extended := v_new_ends_at > v_state.bid_ends_at;
    END IF;
  END IF;

  UPDATE public.auction_state
  SET
    highest_bid = p_bid_amount,
    highest_team_id = v_team.id,
    highest_bidder_user_id = v_uid,
    bid_ends_at = v_new_ends_at,
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'BID_ACCEPTED',
    v_uid,
    v_team.id,
    v_player.id,
    jsonb_build_object(
      'bid_id', v_new_bid.id,
      'auction_player_id', p_auction_player_id,
      'bid_amount', p_bid_amount,
      'bid_sequence', v_next_bid_seq,
      'previous_highest_bid', v_prev_bid,
      'previous_highest_team_id', v_prev_team,
      'previous_highest_bidder_user_id', v_prev_user
    ),
    v_seq
  );

  IF v_extended THEN
    v_seq := private.next_event_seq(p_auction_id);
    INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
    VALUES (
      p_auction_id,
      'TIMER_EXTENDED',
      v_uid,
      v_team.id,
      v_player.id,
      jsonb_build_object('new_bid_ends_at', v_new_ends_at),
      v_seq
    );
  END IF;

  RETURN jsonb_build_object('bid', to_jsonb(v_new_bid), 'state', to_jsonb(v_state), 'timer_extended', v_extended);
END;
$$;

-- 11. ADMIN: PAUSE & RESUME
CREATE OR REPLACE FUNCTION public.pause_auction(p_auction_id uuid)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_state public.auction_state;
  v_remaining_secs integer := 0;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;

  IF v_state.bid_ends_at IS NOT NULL THEN
    v_remaining_secs := GREATEST(0, ceil(EXTRACT(EPOCH FROM (v_state.bid_ends_at - now())))::integer);
  END IF;

  UPDATE public.auctions
  SET status = 'paused'
  WHERE id = p_auction_id AND status = 'live';

  UPDATE public.auction_state
  SET
    bidding_status = CASE WHEN bidding_status = 'bidding' THEN 'paused' ELSE bidding_status END,
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, player_id, event_payload, sequence_number)
  VALUES (p_auction_id, 'AUCTION_PAUSED', v_uid, v_state.current_player_id, jsonb_build_object('remaining_seconds', v_remaining_secs), v_seq);

  RETURN v_state;
END;
$$;

CREATE OR REPLACE FUNCTION public.resume_auction(p_auction_id uuid, p_reset_timer_seconds integer DEFAULT NULL)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_state public.auction_state;
  v_secs integer;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;

  v_secs := COALESCE(p_reset_timer_seconds, v_auction.bid_timer_seconds);

  UPDATE public.auctions
  SET status = 'live'
  WHERE id = p_auction_id AND status = 'paused';

  UPDATE public.auction_state
  SET
    bidding_status = CASE WHEN bidding_status = 'paused' THEN 'bidding' ELSE bidding_status END,
    bid_ends_at = CASE WHEN bidding_status = 'paused' THEN now() + make_interval(secs => v_secs) ELSE bid_ends_at END,
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, player_id, event_payload, sequence_number)
  VALUES (p_auction_id, 'AUCTION_RESUMED', v_uid, v_state.current_player_id, jsonb_build_object('bid_ends_at', v_state.bid_ends_at), v_seq);

  RETURN v_state;
END;
$$;

-- 12. ADMIN: CONFIRM SOLD
CREATE OR REPLACE FUNCTION public.confirm_sold(p_auction_id uuid)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_state public.auction_state;
  v_team public.teams;
  v_ap public.auction_players;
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

  SELECT * INTO v_team FROM public.teams WHERE id = v_state.highest_team_id FOR UPDATE;
  IF v_team.remaining_purse < v_state.highest_bid THEN
    RAISE EXCEPTION 'Winning team no longer has sufficient purse';
  END IF;

  UPDATE public.teams
  SET remaining_purse = remaining_purse - v_state.highest_bid
  WHERE id = v_team.id;

  INSERT INTO public.team_squad (auction_id, team_id, player_id, auction_player_id, purchase_price, purchase_type)
  VALUES (p_auction_id, v_team.id, v_ap.player_id, v_ap.id, v_state.highest_bid, 'auction');

  UPDATE public.auction_players
  SET
    auction_status = 'sold',
    final_price = v_state.highest_bid,
    winning_team_id = v_team.id,
    completed_at = now()
  WHERE id = v_ap.id;

  UPDATE public.auction_state
  SET
    bidding_status = 'sold',
    bid_ends_at = now(),
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id
  RETURNING * INTO v_state;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'PLAYER_SOLD',
    v_uid,
    v_team.id,
    v_ap.player_id,
    jsonb_build_object(
      'auction_player_id', v_ap.id,
      'final_price', v_state.highest_bid,
      'winning_team_id', v_team.id,
      'highest_bidder_user_id', v_state.highest_bidder_user_id
    ),
    v_seq
  );

  PERFORM private.log_audit(p_auction_id, v_uid, 'PLAYER_SOLD', 'info', jsonb_build_object('player_id', v_ap.player_id, 'team_id', v_team.id, 'price', v_state.highest_bid));
  RETURN v_state;
END;
$$;

-- 13. ADMIN: CONFIRM UNSOLD
CREATE OR REPLACE FUNCTION public.confirm_unsold(p_auction_id uuid)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_state public.auction_state;
  v_ap public.auction_players;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status NOT IN ('nominated', 'bidding', 'paused') OR v_state.current_auction_player_id IS NULL THEN
    RAISE EXCEPTION 'No active player to mark UNSOLD';
  END IF;

  SELECT * INTO v_ap FROM public.auction_players WHERE id = v_state.current_auction_player_id FOR UPDATE;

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
    jsonb_build_object('auction_player_id', v_ap.id),
    v_seq
  );

  RETURN v_state;
END;
$$;

-- 14. ADMIN: RETAIN PLAYER / EXERCISE RTM / RE-AUCTION / WITHDRAW
CREATE OR REPLACE FUNCTION public.retain_player(
  p_auction_id uuid,
  p_auction_player_id uuid,
  p_team_id uuid,
  p_retention_price bigint
)
RETURNS public.team_squad
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_team public.teams;
  v_ap public.auction_players;
  v_retained_count integer;
  v_squad_count integer;
  v_entry public.team_squad;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF NOT v_auction.retention_enabled THEN
    RAISE EXCEPTION 'Player retention is disabled in auction settings';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  SELECT * INTO v_team FROM public.teams WHERE id = p_team_id AND auction_id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team not found';
  END IF;

  SELECT count(*) INTO v_retained_count
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND team_id = p_team_id AND purchase_type = 'retention';

  IF v_retained_count >= v_auction.max_retained_players THEN
    RAISE EXCEPTION 'Retention limit (%) reached for this team', v_auction.max_retained_players;
  END IF;

  SELECT count(*) INTO v_squad_count
  FROM public.team_squad WHERE auction_id = p_auction_id AND team_id = p_team_id;
  IF v_squad_count >= LEAST(v_team.squad_limit, v_auction.squad_maximum) THEN
    RAISE EXCEPTION 'Squad limit reached';
  END IF;

  IF v_team.remaining_purse < p_retention_price OR p_retention_price < 0 THEN
    RAISE EXCEPTION 'Invalid retention price or insufficient purse';
  END IF;

  SELECT * INTO v_ap FROM public.auction_players WHERE id = p_auction_player_id AND auction_id = p_auction_id FOR UPDATE;
  IF NOT FOUND OR v_ap.auction_status <> 'available' THEN
    RAISE EXCEPTION 'Player is not available for retention';
  END IF;

  UPDATE public.teams SET remaining_purse = remaining_purse - p_retention_price WHERE id = p_team_id;
  UPDATE public.auction_players
  SET auction_status = 'sold', final_price = p_retention_price, winning_team_id = p_team_id, completed_at = now()
  WHERE id = p_auction_player_id;

  INSERT INTO public.team_squad (auction_id, team_id, player_id, auction_player_id, purchase_price, purchase_type)
  VALUES (p_auction_id, p_team_id, v_ap.player_id, v_ap.id, p_retention_price, 'retention')
  RETURNING * INTO v_entry;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (p_auction_id, 'PLAYER_RETAINED', v_uid, p_team_id, v_ap.player_id, jsonb_build_object('auction_player_id', v_ap.id, 'price', p_retention_price), v_seq);

  RETURN v_entry;
END;
$$;

CREATE OR REPLACE FUNCTION public.exercise_rtm(
  p_auction_id uuid,
  p_auction_player_id uuid,
  p_rtm_team_id uuid
)
RETURNS public.team_squad
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_ap public.auction_players;
  v_old_team public.teams;
  v_rtm_team public.teams;
  v_squad_count integer;
  v_entry public.team_squad;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF NOT v_auction.rtm_enabled THEN
    RAISE EXCEPTION 'RTM is disabled in auction settings';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  SELECT * INTO v_ap FROM public.auction_players WHERE id = p_auction_player_id AND auction_id = p_auction_id FOR UPDATE;
  IF NOT FOUND OR v_ap.auction_status <> 'sold' OR v_ap.final_price IS NULL OR v_ap.winning_team_id IS NULL THEN
    RAISE EXCEPTION 'RTM can only be exercised on a sold player';
  END IF;

  IF v_ap.winning_team_id = p_rtm_team_id THEN
    RAISE EXCEPTION 'Player already belongs to the selected team';
  END IF;

  SELECT * INTO v_rtm_team FROM public.teams WHERE id = p_rtm_team_id AND auction_id = p_auction_id FOR UPDATE;
  SELECT * INTO v_old_team FROM public.teams WHERE id = v_ap.winning_team_id FOR UPDATE;

  IF v_rtm_team.remaining_purse < v_ap.final_price THEN
    RAISE EXCEPTION 'RTM team does not have sufficient remaining purse';
  END IF;

  SELECT count(*) INTO v_squad_count FROM public.team_squad WHERE auction_id = p_auction_id AND team_id = p_rtm_team_id;
  IF v_squad_count >= LEAST(v_rtm_team.squad_limit, v_auction.squad_maximum) THEN
    RAISE EXCEPTION 'RTM team squad limit reached';
  END IF;

  UPDATE public.teams SET remaining_purse = remaining_purse + v_ap.final_price WHERE id = v_old_team.id;
  UPDATE public.teams SET remaining_purse = remaining_purse - v_ap.final_price WHERE id = v_rtm_team.id;
  UPDATE public.auction_players SET winning_team_id = v_rtm_team.id WHERE id = v_ap.id;

  UPDATE public.team_squad
  SET team_id = v_rtm_team.id, purchase_type = 'RTM', purchased_at = now()
  WHERE auction_player_id = v_ap.id
  RETURNING * INTO v_entry;

  UPDATE public.auction_state
  SET state_version = state_version + 1, updated_at = now()
  WHERE auction_id = p_auction_id;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'RTM_EXERCISED',
    v_uid,
    v_rtm_team.id,
    v_ap.player_id,
    jsonb_build_object('auction_player_id', v_ap.id, 'previous_team_id', v_old_team.id, 'price', v_ap.final_price),
    v_seq
  );

  RETURN v_entry;
END;
$$;

CREATE OR REPLACE FUNCTION public.reauction_unsold_player(
  p_auction_id uuid,
  p_auction_player_id uuid
)
RETURNS public.auction_players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ap public.auction_players;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;

  UPDATE public.auction_players
  SET auction_status = 'available', final_price = NULL, winning_team_id = NULL, completed_at = NULL
  WHERE id = p_auction_player_id AND auction_id = p_auction_id AND auction_status = 'unsold'
  RETURNING * INTO v_ap;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only unsold players can be returned for re-auction';
  END IF;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, player_id, event_payload, sequence_number)
  VALUES (p_auction_id, 'PLAYER_REAUCTIONED', v_uid, v_ap.player_id, jsonb_build_object('auction_player_id', v_ap.id), v_seq);

  RETURN v_ap;
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_player(
  p_auction_id uuid,
  p_auction_player_id uuid
)
RETURNS public.auction_players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ap public.auction_players;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;

  UPDATE public.auction_players
  SET auction_status = 'withdrawn', completed_at = now()
  WHERE id = p_auction_player_id AND auction_id = p_auction_id AND auction_status IN ('available', 'unsold')
  RETURNING * INTO v_ap;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only available or unsold players can be withdrawn';
  END IF;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, player_id, event_payload, sequence_number)
  VALUES (p_auction_id, 'PLAYER_WITHDRAWN', v_uid, v_ap.player_id, jsonb_build_object('auction_player_id', v_ap.id), v_seq);

  RETURN v_ap;
END;
$$;

-- 15. ADMIN: UNDO LAST ELIGIBLE ACTION (Preserves immutable history)
CREATE OR REPLACE FUNCTION public.undo_last_action(p_auction_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_state public.auction_state;
  v_event public.auction_events;
  v_ap_id uuid;
  v_price bigint;
  v_team_id uuid;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_UNDO', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;

  -- Find most recent reversible event not already undone
  SELECT e.* INTO v_event
  FROM public.auction_events e
  WHERE e.auction_id = p_auction_id
    AND e.event_type IN ('PLAYER_SOLD', 'PLAYER_UNSOLD', 'BID_ACCEPTED', 'PLAYER_NOMINATED')
    AND NOT EXISTS (
      SELECT 1 FROM public.auction_events u
      WHERE u.auction_id = p_auction_id
        AND u.event_type = 'AUCTION_UNDONE'
        AND (u.event_payload->>'undone_event_id')::uuid = e.id
    )
  ORDER BY e.sequence_number DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No eligible auction action available to undo';
  END IF;

  v_ap_id := (v_event.event_payload->>'auction_player_id')::uuid;

  IF v_event.event_type = 'PLAYER_SOLD' THEN
    v_price := (v_event.event_payload->>'final_price')::bigint;
    v_team_id := (v_event.event_payload->>'winning_team_id')::uuid;

    DELETE FROM public.team_squad WHERE auction_player_id = v_ap_id;
    UPDATE public.teams SET remaining_purse = remaining_purse + v_price WHERE id = v_team_id;
    UPDATE public.auction_players
    SET auction_status = 'bidding', final_price = NULL, winning_team_id = NULL, completed_at = NULL
    WHERE id = v_ap_id;

    UPDATE public.auction_state
    SET
      current_player_id = v_event.player_id,
      current_auction_player_id = v_ap_id,
      highest_bid = v_price,
      highest_team_id = v_team_id,
      highest_bidder_user_id = NULLIF(v_event.event_payload->>'highest_bidder_user_id', '')::uuid,
      bidding_status = 'paused',
      state_version = state_version + 1,
      updated_at = now()
    WHERE auction_id = p_auction_id
    RETURNING * INTO v_state;

  ELSIF v_event.event_type = 'PLAYER_UNSOLD' THEN
    UPDATE public.auction_players
    SET auction_status = 'nominated', completed_at = NULL
    WHERE id = v_ap_id;

    UPDATE public.auction_state
    SET
      current_player_id = v_event.player_id,
      current_auction_player_id = v_ap_id,
      highest_bid = NULL,
      highest_team_id = NULL,
      highest_bidder_user_id = NULL,
      bidding_status = 'nominated',
      state_version = state_version + 1,
      updated_at = now()
    WHERE auction_id = p_auction_id
    RETURNING * INTO v_state;

  ELSIF v_event.event_type = 'BID_ACCEPTED' THEN
    IF v_state.current_auction_player_id <> v_ap_id OR v_state.bidding_status NOT IN ('bidding', 'paused') THEN
      RAISE EXCEPTION 'Cannot undo bid after player round has closed; undo the SOLD/UNSOLD result first';
    END IF;

    UPDATE public.auction_state
    SET
      highest_bid = NULLIF(v_event.event_payload->>'previous_highest_bid', '')::bigint,
      highest_team_id = NULLIF(v_event.event_payload->>'previous_highest_team_id', '')::uuid,
      highest_bidder_user_id = NULLIF(v_event.event_payload->>'previous_highest_bidder_user_id', '')::uuid,
      state_version = state_version + 1,
      updated_at = now()
    WHERE auction_id = p_auction_id
    RETURNING * INTO v_state;

  ELSIF v_event.event_type = 'PLAYER_NOMINATED' THEN
    UPDATE public.auction_players
    SET auction_status = 'available', nominated_at = NULL
    WHERE id = v_ap_id;

    UPDATE public.auction_state
    SET
      current_player_id = NULL,
      current_auction_player_id = NULL,
      highest_bid = NULL,
      highest_team_id = NULL,
      highest_bidder_user_id = NULL,
      bidding_status = 'idle',
      bid_started_at = NULL,
      bid_ends_at = NULL,
      state_version = state_version + 1,
      updated_at = now()
    WHERE auction_id = p_auction_id
    RETURNING * INTO v_state;
  END IF;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'AUCTION_UNDONE',
    v_uid,
    v_event.team_id,
    v_event.player_id,
    jsonb_build_object('undone_event_id', v_event.id, 'undone_event_type', v_event.event_type),
    v_seq
  );

  PERFORM private.log_audit(p_auction_id, v_uid, 'AUCTION_UNDONE', 'warning', jsonb_build_object('undone_event_id', v_event.id, 'undone_event_type', v_event.event_type));
  RETURN jsonb_build_object('undone_event_type', v_event.event_type, 'state', to_jsonb(v_state));
END;
$$;

-- 16. ADMIN: COMPLETE OR CANCEL AUCTION
CREATE OR REPLACE FUNCTION public.complete_auction(p_auction_id uuid)
RETURNS public.auctions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_seq bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;

  UPDATE public.auctions
  SET status = 'completed', completed_at = now()
  WHERE id = p_auction_id
  RETURNING * INTO v_auction;

  UPDATE public.auction_state
  SET bidding_status = 'idle', state_version = state_version + 1, updated_at = now()
  WHERE auction_id = p_auction_id;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, event_payload, sequence_number)
  VALUES (p_auction_id, 'AUCTION_COMPLETED', v_uid, '{}'::jsonb, v_seq);

  PERFORM private.log_audit(p_auction_id, v_uid, 'AUCTION_COMPLETED', 'info', '{}'::jsonb);
  RETURN v_auction;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_auction(p_auction_id uuid)
RETURNS public.auctions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  UPDATE public.auctions
  SET status = 'cancelled', completed_at = now()
  WHERE id = p_auction_id
  RETURNING * INTO v_auction;

  PERFORM private.log_audit(p_auction_id, v_uid, 'AUCTION_CANCELLED', 'warning', '{}'::jsonb);
  RETURN v_auction;
END;
$$;

-- Lock down RPC execution strictly to authenticated users (never anon)
REVOKE ALL ON FUNCTION public.create_auction_room(text,text,text,text,timestamptz,text,text,text,integer,bigint,bigint,bigint,bigint,integer,integer,integer,integer,integer,integer,text,boolean,integer,boolean,boolean,boolean,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_auction_room(text,text,text,text,timestamptz,text,text,text,integer,bigint,bigint,bigint,bigint,integer,integer,integer,integer,integer,integer,text,boolean,integer,boolean,boolean,boolean,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.join_auction_by_code(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_auction_by_code(text, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.set_member_ready(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_ready(uuid, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.assign_member_team(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_member_team(uuid, uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.remove_auction_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_auction_member(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.open_auction_lobby(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_auction_lobby(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.start_auction(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_auction(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.nominate_player(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nominate_player(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.start_bidding(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_bidding(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.place_bid(uuid, uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_bid(uuid, uuid, bigint) TO authenticated;

REVOKE ALL ON FUNCTION public.pause_auction(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pause_auction(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.resume_auction(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resume_auction(uuid, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.confirm_sold(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_sold(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.confirm_unsold(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_unsold(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.retain_player(uuid, uuid, uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retain_player(uuid, uuid, uuid, bigint) TO authenticated;

REVOKE ALL ON FUNCTION public.exercise_rtm(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exercise_rtm(uuid, uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.reauction_unsold_player(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reauction_unsold_player(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.withdraw_player(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_player(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.undo_last_action(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_last_action(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.complete_auction(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_auction(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_auction(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_auction(uuid) TO authenticated;
