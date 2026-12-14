-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0016: Enhanced Spectator Join, Role Switching & Live Status Routing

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

    IF p_as_spectator AND NOT v_auction.allow_spectators THEN
      PERFORM private.log_audit(v_auction.id, v_uid, 'SPECTATOR_JOIN_BLOCKED', 'security', '{}'::jsonb);
      RAISE EXCEPTION 'Spectators are disabled for this auction';
    END IF;

    -- Allow unassigned non-admin members to switch between spectator and participant pre-lock
    UPDATE public.auction_members
    SET
      role = CASE
        WHEN role = 'admin' THEN 'admin'
        WHEN team_id IS NOT NULL THEN role
        WHEN p_as_spectator THEN 'spectator'
        WHEN role = 'spectator' AND NOT v_auction.team_allocation_locked AND v_auction.status IN ('draft', 'lobby') THEN 'team_owner'
        ELSE role
      END,
      is_ready = CASE
        WHEN role <> 'admin' AND team_id IS NULL AND p_as_spectator THEN false
        ELSE is_ready
      END,
      last_seen_at = now()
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
    'team_id', v_member.team_id,
    'status', v_auction.status
  );
END;
$$;
