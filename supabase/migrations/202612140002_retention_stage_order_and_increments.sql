-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0015: Pre-Auction Team Retention Completion Gate, Retention-First Order & Allowed Bid Increments (₹10L / ₹25L)

-- 1. Track per-team retention completion state
ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS retention_completed boolean NOT NULL DEFAULT false;

-- 2. Extend auction_events allowed event types with TEAM_RETENTION_COMPLETED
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
      'TEAM_RETENTION_COMPLETED',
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

-- 3. Backfill nomination_order for any existing retained players so retention players stay ordered first
WITH ordered_retentions AS (
  SELECT
    ap.id AS auction_player_id,
    ap.auction_id,
    ROW_NUMBER() OVER (PARTITION BY ap.auction_id ORDER BY ts.purchased_at ASC, ap.id ASC) AS seq_no
  FROM public.auction_players ap
  JOIN public.team_squad ts ON ts.auction_player_id = ap.id
  WHERE ts.purchase_type = 'retention'
    AND ap.nomination_order IS NULL
)
UPDATE public.auction_players ap
SET nomination_order = o.seq_no
FROM ordered_retentions o
WHERE ap.id = o.auction_player_id;

-- 4. Private helper: verify retention stage completed before starting live auction / remaining pool
CREATE OR REPLACE FUNCTION private.assert_retention_stage_complete(p_auction_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auction public.auctions;
  v_owned_teams integer;
  v_pending_owned integer;
  v_pending_locked integer;
BEGIN
  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;

  IF NOT v_auction.retention_enabled THEN
    RETURN;
  END IF;

  SELECT count(*) INTO v_owned_teams
  FROM public.teams t
  WHERE t.auction_id = p_auction_id
    AND EXISTS (
      SELECT 1
      FROM public.auction_members m
      WHERE m.auction_id = p_auction_id
        AND m.team_id = t.id
        AND m.role = 'team_owner'
        AND m.membership_status = 'active'
    );

  IF v_owned_teams = 0 THEN
    RAISE EXCEPTION 'Every participating team must have an owner and select a retention player before the auction begins';
  END IF;

  SELECT count(*) INTO v_pending_owned
  FROM public.teams t
  WHERE t.auction_id = p_auction_id
    AND EXISTS (
      SELECT 1
      FROM public.auction_members m
      WHERE m.auction_id = p_auction_id
        AND m.team_id = t.id
        AND m.role = 'team_owner'
        AND m.membership_status = 'active'
    )
    AND (
      NOT t.retention_completed
      OR NOT EXISTS (
        SELECT 1
        FROM public.team_squad ts
        WHERE ts.auction_id = p_auction_id
          AND ts.team_id = t.id
          AND ts.purchase_type = 'retention'
      )
    );

  IF v_pending_owned > 0 THEN
    RAISE EXCEPTION 'Waiting for % team(s) to select retention players and finish retention before starting the auction', v_pending_owned;
  END IF;

  IF v_auction.team_allocation_locked THEN
    SELECT count(*) INTO v_pending_locked
    FROM public.teams t
    WHERE t.auction_id = p_auction_id
      AND (
        NOT t.retention_completed
        OR NOT EXISTS (
          SELECT 1
          FROM public.team_squad ts
          WHERE ts.auction_id = p_auction_id
            AND ts.team_id = t.id
            AND ts.purchase_type = 'retention'
        )
      );

    IF v_pending_locked > 0 THEN
      RAISE EXCEPTION 'All locked teams must finish selecting retention players (% team(s) remaining)', v_pending_locked;
    END IF;
  END IF;
END;
$$;

-- 5. Enforce ₹10 Lakhs (1000000) & ₹25 Lakhs (2500000) options in create_auction_room & update_financial_rules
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

  IF p_minimum_increment NOT IN (1000000, 2500000) THEN
    RAISE EXCEPTION 'Minimum bid increment must be either ₹10 Lakhs (1000000) or ₹25 Lakhs (2500000)';
  END IF;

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

CREATE OR REPLACE FUNCTION public.update_financial_rules(
  p_auction_id uuid,
  p_auction_name text,
  p_description text,
  p_visibility text,
  p_currency text,
  p_initial_purse bigint,
  p_minimum_increment bigint,
  p_min_base_price bigint,
  p_max_base_price bigint,
  p_squad_minimum integer,
  p_squad_maximum integer,
  p_overseas_limit integer,
  p_home_country text,
  p_bid_timer_seconds integer,
  p_timer_extension_seconds integer,
  p_timer_extension_threshold_seconds integer,
  p_allow_spectators boolean,
  p_allow_multiple_owners_per_team boolean,
  p_retention_enabled boolean,
  p_max_retained_players integer
)
RETURNS public.auctions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_team record;
  v_spent bigint;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_SETTINGS_UPDATE', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;

  IF p_initial_purse IS NULL OR p_initial_purse <= 0 THEN
    RAISE EXCEPTION 'Initial purse must be greater than 0';
  END IF;
  IF p_minimum_increment NOT IN (1000000, 2500000) THEN
    RAISE EXCEPTION 'Minimum bid increment must be either ₹10 Lakhs (1000000) or ₹25 Lakhs (2500000)';
  END IF;
  IF p_min_base_price IS NULL OR p_min_base_price < 0 THEN
    RAISE EXCEPTION 'Minimum base price cannot be negative';
  END IF;
  IF p_max_base_price IS NOT NULL AND p_max_base_price < p_min_base_price THEN
    RAISE EXCEPTION 'Maximum base price must be greater than or equal to minimum base price';
  END IF;
  IF p_squad_minimum < 0 OR p_squad_maximum < GREATEST(1, p_squad_minimum) THEN
    RAISE EXCEPTION 'Invalid squad minimum/maximum range';
  END IF;
  IF p_bid_timer_seconds < 5 OR p_bid_timer_seconds > 300 THEN
    RAISE EXCEPTION 'Bid timer must be between 5 and 300 seconds';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;

  FOR v_team IN
    SELECT id, team_name, initial_purse, remaining_purse
    FROM public.teams
    WHERE auction_id = p_auction_id
    FOR UPDATE
  LOOP
    SELECT COALESCE(SUM(ts.purchase_price), 0) INTO v_spent
    FROM public.team_squad ts
    WHERE ts.auction_id = p_auction_id AND ts.team_id = v_team.id;

    IF p_initial_purse < v_spent THEN
      RAISE EXCEPTION 'New purse (%) cannot be less than already spent (%) for %',
        p_initial_purse, v_spent, v_team.team_name;
    END IF;

    UPDATE public.teams
    SET
      initial_purse = p_initial_purse,
      remaining_purse = p_initial_purse - v_spent,
      squad_limit = p_squad_maximum
    WHERE id = v_team.id;
  END LOOP;

  UPDATE public.auctions
  SET
    auction_name = COALESCE(NULLIF(trim(p_auction_name), ''), auction_name),
    description = p_description,
    visibility = p_visibility,
    currency = COALESCE(NULLIF(trim(p_currency), ''), 'INR'),
    initial_purse = p_initial_purse,
    minimum_increment = p_minimum_increment,
    min_base_price = p_min_base_price,
    max_base_price = p_max_base_price,
    squad_minimum = p_squad_minimum,
    squad_maximum = p_squad_maximum,
    overseas_limit = p_overseas_limit,
    home_country = COALESCE(NULLIF(trim(p_home_country), ''), 'India'),
    bid_timer_seconds = p_bid_timer_seconds,
    timer_extension_seconds = p_timer_extension_seconds,
    timer_extension_threshold_seconds = p_timer_extension_threshold_seconds,
    allow_spectators = p_allow_spectators,
    allow_multiple_owners_per_team = p_allow_multiple_owners_per_team,
    retention_enabled = p_retention_enabled,
    max_retained_players = CASE WHEN p_retention_enabled THEN GREATEST(0, p_max_retained_players) ELSE 0 END,
    rtm_enabled = false
  WHERE id = p_auction_id
  RETURNING * INTO v_auction;

  UPDATE public.auction_state
  SET
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id;

  PERFORM private.log_audit(
    p_auction_id,
    v_uid,
    'FINANCIAL_RULES_UPDATED',
    'info',
    jsonb_build_object(
      'initial_purse', p_initial_purse,
      'minimum_increment', p_minimum_increment,
      'squad_minimum', p_squad_minimum,
      'squad_maximum', p_squad_maximum,
      'currency', p_currency
    )
  );

  RETURN v_auction;
END;
$$;

-- 6. Update retain_player & unretain_player to record retention players FIRST in nomination_order and reset completion flag until confirmed
CREATE OR REPLACE FUNCTION public.retain_player(
  p_auction_id uuid,
  p_auction_player_id uuid,
  p_retention_price bigint DEFAULT NULL
)
RETURNS public.team_squad
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_member public.auction_members;
  v_auction public.auctions;
  v_team public.teams;
  v_ap public.auction_players;
  v_player public.players;
  v_entry public.team_squad;
  v_retained_count integer;
  v_squad_count integer;
  v_overseas_count integer;
  v_price bigint;
  v_mandatory_reserve bigint;
  v_next_order integer;
  v_seq bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_member
  FROM public.auction_members
  WHERE auction_id = p_auction_id AND user_id = v_uid AND membership_status = 'active';

  IF NOT FOUND OR v_member.role <> 'team_owner' OR v_member.team_id IS NULL THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_TEAM_RETENTION', 'security', jsonb_build_object('auction_player_id', p_auction_player_id));
    RAISE EXCEPTION 'Only an assigned team owner can retain players for their own team';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;

  IF NOT v_auction.retention_enabled THEN
    RAISE EXCEPTION 'Player retention is disabled in auction settings';
  END IF;

  IF v_auction.status NOT IN ('draft', 'lobby') THEN
    RAISE EXCEPTION 'Pre-auction retention is only available before live bidding starts';
  END IF;

  IF v_auction.max_retained_players <= 0 THEN
    RAISE EXCEPTION 'Maximum retained players is set to 0';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_member.team_id AND auction_id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assigned team not found in this auction';
  END IF;

  SELECT * INTO v_ap FROM public.auction_players
  WHERE id = p_auction_player_id AND auction_id = p_auction_id
  FOR UPDATE;

  IF NOT FOUND OR v_ap.auction_status <> 'available' THEN
    RAISE EXCEPTION 'Player is not available for retention';
  END IF;

  SELECT * INTO v_player FROM public.players WHERE id = v_ap.player_id;
  v_price := COALESCE(p_retention_price, v_player.base_price);

  IF v_price IS NULL OR v_price <= 0 THEN
    RAISE EXCEPTION 'Retention price must be greater than 0';
  END IF;

  SELECT count(*) INTO v_retained_count
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND team_id = v_team.id AND purchase_type = 'retention';

  IF v_retained_count >= v_auction.max_retained_players THEN
    RAISE EXCEPTION 'Retention limit (%) reached for your team', v_auction.max_retained_players;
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

  IF v_team.remaining_purse < v_price THEN
    RAISE EXCEPTION 'Insufficient remaining purse for retention';
  END IF;

  v_mandatory_reserve := GREATEST(0, v_auction.squad_minimum - (v_squad_count + 1)) * GREATEST(0, v_auction.min_base_price);
  IF (v_team.remaining_purse - v_price) < v_mandatory_reserve THEN
    RAISE EXCEPTION 'Insufficient purse after reserving funds for mandatory squad slots';
  END IF;

  SELECT COALESCE(MAX(nomination_order), 0) + 1 INTO v_next_order
  FROM public.auction_players
  WHERE auction_id = p_auction_id;

  UPDATE public.teams
  SET
    remaining_purse = remaining_purse - v_price,
    retention_completed = false
  WHERE id = v_team.id;

  UPDATE public.auction_players
  SET
    auction_status = 'sold',
    final_price = v_price,
    winning_team_id = v_team.id,
    nomination_order = v_next_order,
    nominated_at = COALESCE(nominated_at, now()),
    completed_at = now()
  WHERE id = v_ap.id;

  INSERT INTO public.team_squad (auction_id, team_id, player_id, auction_player_id, purchase_price, purchase_type)
  VALUES (p_auction_id, v_team.id, v_ap.player_id, v_ap.id, v_price, 'retention')
  RETURNING * INTO v_entry;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'PLAYER_RETAINED',
    v_uid,
    v_team.id,
    v_ap.player_id,
    jsonb_build_object('auction_player_id', v_ap.id, 'price', v_price, 'nomination_order', v_next_order, 'mode', 'pre_auction_team_direct'),
    v_seq
  );

  PERFORM private.log_audit(
    p_auction_id,
    v_uid,
    'PLAYER_RETAINED',
    'info',
    jsonb_build_object('player_id', v_ap.player_id, 'team_id', v_team.id, 'price', v_price)
  );

  RETURN v_entry;
END;
$$;

CREATE OR REPLACE FUNCTION public.unretain_player(
  p_auction_id uuid,
  p_auction_player_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_member public.auction_members;
  v_auction public.auctions;
  v_entry public.team_squad;
  v_ap public.auction_players;
  v_seq bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_member
  FROM public.auction_members
  WHERE auction_id = p_auction_id AND user_id = v_uid AND membership_status = 'active';

  IF NOT FOUND OR v_member.role <> 'team_owner' OR v_member.team_id IS NULL THEN
    RAISE EXCEPTION 'Only an assigned team owner can modify their own team retention';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF NOT FOUND OR NOT v_auction.retention_enabled THEN
    RAISE EXCEPTION 'Player retention is disabled in auction settings';
  END IF;

  IF v_auction.status NOT IN ('draft', 'lobby') THEN
    RAISE EXCEPTION 'Pre-auction retention can only be modified before live bidding starts';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  PERFORM 1 FROM public.teams WHERE id = v_member.team_id AND auction_id = p_auction_id FOR UPDATE;
  SELECT * INTO v_ap FROM public.auction_players WHERE id = p_auction_player_id AND auction_id = p_auction_id FOR UPDATE;

  SELECT * INTO v_entry
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND auction_player_id = p_auction_player_id
  FOR UPDATE;

  IF NOT FOUND OR v_entry.team_id <> v_member.team_id OR v_entry.purchase_type <> 'retention' THEN
    RAISE EXCEPTION 'Retained player not found in your team squad';
  END IF;

  UPDATE public.teams
  SET
    remaining_purse = LEAST(initial_purse, remaining_purse + v_entry.purchase_price),
    retention_completed = false
  WHERE id = v_member.team_id;

  DELETE FROM public.team_squad WHERE id = v_entry.id;

  UPDATE public.auction_players
  SET
    auction_status = 'available',
    final_price = NULL,
    winning_team_id = NULL,
    nomination_order = NULL,
    nominated_at = NULL,
    completed_at = NULL
  WHERE id = p_auction_player_id;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'PLAYER_UNRETAINED',
    v_uid,
    v_member.team_id,
    v_ap.player_id,
    jsonb_build_object('auction_player_id', v_ap.id, 'price', v_entry.purchase_price),
    v_seq
  );
END;
$$;

-- 7. TEAM OWNER: CONFIRM & FINISH RETENTION SELECTION (Auto-starts live auction once all teams finish)
CREATE OR REPLACE FUNCTION public.confirm_team_retention(p_auction_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_member public.auction_members;
  v_auction public.auctions;
  v_team public.teams;
  v_retained_count integer;
  v_total_teams integer;
  v_owned_teams integer;
  v_done_owned integer;
  v_auction_started boolean := false;
  v_seq bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_member
  FROM public.auction_members
  WHERE auction_id = p_auction_id AND user_id = v_uid AND membership_status = 'active';

  IF NOT FOUND OR v_member.role <> 'team_owner' OR v_member.team_id IS NULL THEN
    RAISE EXCEPTION 'Only an assigned team owner can confirm retention for their team';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;

  IF NOT v_auction.retention_enabled THEN
    RAISE EXCEPTION 'Player retention is disabled in auction settings';
  END IF;

  IF v_auction.status NOT IN ('draft', 'lobby') THEN
    RAISE EXCEPTION 'Retention is already closed now that the auction has started';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_member.team_id AND auction_id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assigned team not found in this auction';
  END IF;

  SELECT count(*) INTO v_retained_count
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND team_id = v_team.id AND purchase_type = 'retention';

  IF v_retained_count < 1 THEN
    RAISE EXCEPTION 'Select at least 1 retention player for % before confirming', v_team.team_name;
  END IF;

  UPDATE public.teams
  SET retention_completed = true
  WHERE id = v_team.id
  RETURNING * INTO v_team;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'TEAM_RETENTION_COMPLETED',
    v_uid,
    v_team.id,
    jsonb_build_object('team_id', v_team.id, 'retained_count', v_retained_count),
    v_seq
  );

  SELECT count(*) INTO v_total_teams FROM public.teams WHERE auction_id = p_auction_id;

  SELECT count(*) INTO v_owned_teams
  FROM public.teams t
  WHERE t.auction_id = p_auction_id
    AND EXISTS (
      SELECT 1
      FROM public.auction_members m
      WHERE m.auction_id = p_auction_id
        AND m.team_id = t.id
        AND m.role = 'team_owner'
        AND m.membership_status = 'active'
    );

  SELECT count(*) INTO v_done_owned
  FROM public.teams t
  WHERE t.auction_id = p_auction_id
    AND t.retention_completed = true
    AND EXISTS (
      SELECT 1
      FROM public.auction_members m
      WHERE m.auction_id = p_auction_id
        AND m.team_id = t.id
        AND m.role = 'team_owner'
        AND m.membership_status = 'active'
    )
    AND EXISTS (
      SELECT 1
      FROM public.team_squad ts
      WHERE ts.auction_id = p_auction_id
        AND ts.team_id = t.id
        AND ts.purchase_type = 'retention'
    );

  -- Once all participating teams finish selecting in lobby (and either allocation is locked or all room teams are owned), begin the live auction automatically
  IF v_auction.status = 'lobby'
     AND v_owned_teams >= 2
     AND v_done_owned = v_owned_teams
     AND (v_auction.team_allocation_locked OR v_owned_teams = v_total_teams)
     AND EXISTS (SELECT 1 FROM public.auction_players WHERE auction_id = p_auction_id)
  THEN
    UPDATE public.auctions
    SET status = 'live', started_at = COALESCE(started_at, now())
    WHERE id = p_auction_id;

    UPDATE public.auction_state
    SET state_version = state_version + 1, updated_at = now()
    WHERE auction_id = p_auction_id;

    v_auction_started := true;

    PERFORM private.log_audit(
      p_auction_id,
      v_uid,
      'AUCTION_AUTO_STARTED_AFTER_RETENTION',
      'info',
      jsonb_build_object('completed_teams', v_done_owned, 'required_teams', v_owned_teams)
    );
  END IF;

  RETURN jsonb_build_object(
    'team', to_jsonb(v_team),
    'auction_started', v_auction_started,
    'completed_teams', v_done_owned,
    'required_teams', v_owned_teams
  );
END;
$$;

-- 8. Gate start_auction, nominate_player, and nominate_random_player on retention completion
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

  PERFORM private.assert_retention_stage_complete(p_auction_id);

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

  PERFORM private.assert_retention_stage_complete(p_auction_id);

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

  PERFORM private.assert_retention_stage_complete(p_auction_id);

  SELECT * INTO v_state FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  IF v_state.bidding_status IN ('nominated', 'bidding', 'paused', 'rtm_offer', 'rtm_counter', 'rtm_match') THEN
    RAISE EXCEPTION 'Complete or resolve the current nominated player first';
  END IF;

  -- Picks only from remaining pool (retained players already marked sold with earlier nomination_order)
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

-- 9. Enforce ONLY ₹10 Lakhs (1000000) and ₹25 Lakhs (2500000) bid increments in place_bid and submit_rtm_counter_bid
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
  v_increment bigint;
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

  IF v_state.highest_bid IS NULL OR v_state.highest_team_id IS NULL THEN
    v_required_min := v_player.base_price;
    IF p_bid_amount < v_required_min THEN
      RAISE EXCEPTION 'Opening bid (%) cannot be below base price (%)', p_bid_amount, v_required_min;
    END IF;
    IF p_bid_amount > v_player.base_price AND (p_bid_amount - v_player.base_price) NOT IN (1000000, 2500000) THEN
      RAISE EXCEPTION 'Opening bid jump must use ₹10 Lakhs or ₹25 Lakhs increment';
    END IF;
  ELSE
    v_increment := p_bid_amount - v_state.highest_bid;
    IF v_increment NOT IN (1000000, 2500000) THEN
      RAISE EXCEPTION 'Bid increment must be only ₹10 Lakhs or ₹25 Lakhs';
    END IF;
    IF v_increment < v_auction.minimum_increment THEN
      RAISE EXCEPTION 'Bid increment (%) is below auction minimum increment (%)', v_increment, v_auction.minimum_increment;
    END IF;
  END IF;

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
      'previous_highest_bidder_user_id', v_prev_user,
      'timer_extended', v_extended
    ),
    v_seq
  );

  RETURN jsonb_build_object('bid', to_jsonb(v_new_bid), 'state', to_jsonb(v_state), 'timer_extended', v_extended);
END;
$$;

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
  v_increment bigint;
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
    v_increment := p_new_bid - v_prev_bid;
    IF v_increment NOT IN (1000000, 2500000) THEN
      RAISE EXCEPTION 'Counter-bid increment must be only ₹10 Lakhs or ₹25 Lakhs';
    END IF;
    IF v_increment < v_auction.minimum_increment THEN
      RAISE EXCEPTION 'Counter-bid increment (%) is below auction minimum increment (%)', v_increment, v_auction.minimum_increment;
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

-- 10. Reset retention_completed when resetting an auction room
CREATE OR REPLACE FUNCTION public.reset_auction_room(p_auction_id uuid)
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
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_AUCTION_RESET', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;

  DELETE FROM public.bids WHERE auction_id = p_auction_id;
  DELETE FROM public.team_squad WHERE auction_id = p_auction_id;
  DELETE FROM public.auction_events WHERE auction_id = p_auction_id;
  DELETE FROM public.audit_logs WHERE auction_id = p_auction_id;

  UPDATE public.auction_players
  SET
    auction_status = 'available',
    final_price = NULL,
    winning_team_id = NULL,
    nomination_order = NULL,
    nominated_at = NULL,
    completed_at = NULL
  WHERE auction_id = p_auction_id;

  UPDATE public.teams
  SET
    remaining_purse = initial_purse,
    retention_completed = false
  WHERE auction_id = p_auction_id;

  UPDATE public.auction_members
  SET
    team_id = NULL,
    is_ready = false
  WHERE auction_id = p_auction_id;

  UPDATE public.auction_state
  SET
    current_player_id = NULL,
    current_auction_player_id = NULL,
    highest_bid = NULL,
    highest_team_id = NULL,
    highest_bidder_user_id = NULL,
    rtm_team_id = NULL,
    rtm_initial_bid = NULL,
    bidding_status = 'idle',
    bid_started_at = NULL,
    bid_ends_at = NULL,
    state_version = state_version + 1,
    updated_at = now()
  WHERE auction_id = p_auction_id;

  UPDATE public.auctions
  SET
    status = 'lobby',
    team_allocation_locked = false,
    started_at = NULL,
    completed_at = NULL
  WHERE id = p_auction_id
  RETURNING * INTO v_auction;

  RETURN v_auction;
END;
$$;

-- Permissions
REVOKE ALL ON FUNCTION private.assert_retention_stage_complete(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_team_retention(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_team_retention(uuid) TO authenticated;
