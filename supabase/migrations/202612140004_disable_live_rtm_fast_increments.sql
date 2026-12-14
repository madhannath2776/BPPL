-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0017: Remove Live RTM Pause (Immediate SOLD) & Always Allow Both ₹10 Lakhs and ₹25 Lakhs Increments

-- 1. confirm_sold: Immediately finalize SOLD without RTM offer stage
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

-- 2. resolve_expired_round: Immediately auto-settle SOLD or UNSOLD without RTM offer stage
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

-- 3. place_bid: Allow both ₹10 Lakhs (1000000) and ₹25 Lakhs (2500000) increments unconditionally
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
      RAISE EXCEPTION 'Bid increment must be ₹10 Lakhs or ₹25 Lakhs';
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
