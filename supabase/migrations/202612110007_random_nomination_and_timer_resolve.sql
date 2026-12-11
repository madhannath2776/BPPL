-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0007: Random Player Nomination & Server-Verified Timer Auto-Settle RPCs

-- 1. ADMIN: RANDOMLY NOMINATE AN AVAILABLE PLAYER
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
  IF v_state.bidding_status IN ('nominated', 'bidding', 'paused') THEN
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

-- 2. IDEMPOTENT SERVER-TIME EXPIRY AUTO-SETTLE (SOLD TO HIGHEST BIDDER OR UNSOLD IF NO BIDS)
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
  v_team public.teams;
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

  -- If there is a valid highest bidder, auto-mark SOLD
  IF v_state.highest_team_id IS NOT NULL AND v_state.highest_bid IS NOT NULL THEN
    IF v_ap.auction_status = 'sold' THEN
      RETURN jsonb_build_object('resolved', false, 'reason', 'Already sold');
    END IF;

    SELECT * INTO v_team FROM public.teams WHERE id = v_state.highest_team_id FOR UPDATE;
    IF v_team.remaining_purse < v_state.highest_bid THEN
      RAISE EXCEPTION 'Winning team purse insufficient during auto-settle';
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
        'highest_bidder_user_id', v_state.highest_bidder_user_id,
        'auto_settled', true
      ),
      v_seq
    );

    PERFORM private.log_audit(p_auction_id, v_uid, 'PLAYER_AUTO_SOLD', 'info', jsonb_build_object('player_id', v_ap.player_id, 'team_id', v_team.id, 'price', v_state.highest_bid));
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

REVOKE ALL ON FUNCTION public.nominate_random_player(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nominate_random_player(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_expired_round(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_expired_round(uuid) TO authenticated;
