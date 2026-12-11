-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0008: Direct Team Owner Post-Auction Retention (No Admin Control, No Cross-Team Claiming)

-- 1. Extend auction_events allowed event types with PLAYER_UNRETAINED
ALTER TABLE public.auction_events
  DROP CONSTRAINT IF EXISTS auction_events_event_type_check;

ALTER TABLE public.auction_events
  ADD CONSTRAINT auction_events_event_type_check CHECK (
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
      'PLAYER_REAUCTIONED',
      'AUCTION_UNDONE',
      'AUCTION_COMPLETED'
    )
  );

-- 2. Remove legacy admin-controlled retention and cross-team RTM RPCs
DROP FUNCTION IF EXISTS public.retain_player(uuid, uuid, uuid, bigint);
DROP FUNCTION IF EXISTS public.exercise_rtm(uuid, uuid, uuid);

-- 3. TEAM OWNER: DIRECT POST-AUCTION PLAYER RETENTION
-- Only an active team_owner may retain players who were SOLD to their own team during this auction.
-- Retention preserves the exact sold purchase_price (no additional purse deduction and no cross-team claims).
CREATE OR REPLACE FUNCTION public.retain_player(
  p_auction_id uuid,
  p_auction_player_id uuid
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
  v_entry public.team_squad;
  v_retained_count integer;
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
    RAISE EXCEPTION 'Only an assigned team owner can select players for their own team retention';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;

  IF NOT v_auction.retention_enabled THEN
    RAISE EXCEPTION 'Player retention is disabled in auction settings';
  END IF;

  IF v_auction.status <> 'completed' THEN
    RAISE EXCEPTION 'Team retention opens after the auction ends';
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

  IF NOT FOUND OR v_ap.auction_status <> 'sold' OR v_ap.winning_team_id IS DISTINCT FROM v_member.team_id THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_OTHER_TEAM_RETENTION', 'security', jsonb_build_object('auction_player_id', p_auction_player_id, 'team_id', v_member.team_id));
    RAISE EXCEPTION 'You can only retain players sold to your own team in this auction';
  END IF;

  SELECT * INTO v_entry
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND auction_player_id = p_auction_player_id
  FOR UPDATE;

  IF NOT FOUND OR v_entry.team_id <> v_member.team_id THEN
    RAISE EXCEPTION 'Player is not in your team squad';
  END IF;

  IF v_entry.purchase_type = 'retention' THEN
    RAISE EXCEPTION 'Player is already selected for retention';
  END IF;

  SELECT count(*) INTO v_retained_count
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND team_id = v_member.team_id AND purchase_type = 'retention';

  IF v_retained_count >= v_auction.max_retained_players THEN
    RAISE EXCEPTION 'Retention limit (%) reached for your team', v_auction.max_retained_players;
  END IF;

  UPDATE public.team_squad
  SET purchase_type = 'retention', purchased_at = now()
  WHERE id = v_entry.id
  RETURNING * INTO v_entry;

  v_seq := private.next_event_seq(p_auction_id);
  INSERT INTO public.auction_events (auction_id, event_type, actor_user_id, team_id, player_id, event_payload, sequence_number)
  VALUES (
    p_auction_id,
    'PLAYER_RETAINED',
    v_uid,
    v_member.team_id,
    v_ap.player_id,
    jsonb_build_object('auction_player_id', v_ap.id, 'price', v_entry.purchase_price, 'mode', 'team_direct'),
    v_seq
  );

  PERFORM private.log_audit(
    p_auction_id,
    v_uid,
    'PLAYER_RETAINED',
    'info',
    jsonb_build_object('player_id', v_ap.player_id, 'team_id', v_member.team_id, 'price', v_entry.purchase_price)
  );

  RETURN v_entry;
END;
$$;

-- 4. TEAM OWNER: REMOVE RETENTION SELECTION (REVERTS TO AUCTION SQUAD ENTRY AT SAME PRICE)
CREATE OR REPLACE FUNCTION public.unretain_player(
  p_auction_id uuid,
  p_auction_player_id uuid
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

  IF v_auction.status <> 'completed' THEN
    RAISE EXCEPTION 'Team retention can only be modified after the auction ends';
  END IF;

  PERFORM 1 FROM public.auction_state WHERE auction_id = p_auction_id FOR UPDATE;
  SELECT * INTO v_ap FROM public.auction_players WHERE id = p_auction_player_id AND auction_id = p_auction_id FOR UPDATE;

  SELECT * INTO v_entry
  FROM public.team_squad
  WHERE auction_id = p_auction_id AND auction_player_id = p_auction_player_id
  FOR UPDATE;

  IF NOT FOUND OR v_entry.team_id <> v_member.team_id THEN
    RAISE EXCEPTION 'Player is not in your team squad';
  END IF;

  IF v_entry.purchase_type <> 'retention' THEN
    RAISE EXCEPTION 'Player is not currently retained';
  END IF;

  UPDATE public.team_squad
  SET purchase_type = 'auction', purchased_at = now()
  WHERE id = v_entry.id
  RETURNING * INTO v_entry;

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

  RETURN v_entry;
END;
$$;

REVOKE ALL ON FUNCTION public.retain_player(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retain_player(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.unretain_player(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unretain_player(uuid, uuid) TO authenticated;
