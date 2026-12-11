-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0010: Admin Reset Auction Room (Full History Wipe & Fresh State) & Delete Auction Room

-- 1. ADMIN: COMPLETELY RESET AN AUCTION ROOM BACK TO FRESH LOBBY
-- Removes all bids, squads, retention marks, auction events, and audit logs for this auction only;
-- restores all teams' initial purses, resets all auction_players to available, clears team-owner allocations,
-- and keeps the permanent master public.players table completely intact.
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

  -- Completely wipe this auction's previous history & transactional records
  DELETE FROM public.bids WHERE auction_id = p_auction_id;
  DELETE FROM public.team_squad WHERE auction_id = p_auction_id;
  DELETE FROM public.auction_events WHERE auction_id = p_auction_id;
  DELETE FROM public.audit_logs WHERE auction_id = p_auction_id;

  -- Restore all auction players to available (permanent master public.players rows untouched)
  UPDATE public.auction_players
  SET
    auction_status = 'available',
    final_price = NULL,
    winning_team_id = NULL,
    nomination_order = NULL,
    nominated_at = NULL,
    completed_at = NULL
  WHERE auction_id = p_auction_id;

  -- Restore all franchises' original purses
  UPDATE public.teams
  SET remaining_purse = initial_purse
  WHERE auction_id = p_auction_id;

  -- Clear all previous team-owner allocations
  UPDATE public.auction_members
  SET
    team_id = NULL,
    is_ready = false
  WHERE auction_id = p_auction_id;

  -- Reset live state back to clean idle while incrementing state_version so Realtime clients sync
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

-- 2. ADMIN: DELETE AN AUCTION ROOM COMPLETELY (Cascades room records only; master players intact)
CREATE OR REPLACE FUNCTION public.delete_auction_room(p_auction_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_AUCTION_DELETE', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  DELETE FROM public.auctions WHERE id = p_auction_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.reset_auction_room(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_auction_room(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.delete_auction_room(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_auction_room(uuid) TO authenticated;
