-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0009: Random Team Shuffling, 1-to-1 Owner Assignment & Lock

-- 1. Add team_allocation_locked flag to auctions
ALTER TABLE public.auctions
  ADD COLUMN IF NOT EXISTS team_allocation_locked boolean NOT NULL DEFAULT false;

-- 2. Enforce lock on manual assign_member_team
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

  IF v_auction.team_allocation_locked THEN
    RAISE EXCEPTION 'Team-owner allocation is locked for this auction';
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

-- 3. ADMIN: RANDOMLY SHUFFLE ALL TEAMS AND ASSIGN 1-TO-1 TO ACTIVE PARTICIPANTS
CREATE OR REPLACE FUNCTION public.shuffle_assign_teams(p_auction_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_team_ids uuid[];
  v_member_ids uuid[];
  v_team_count integer;
  v_member_count integer;
  v_idx integer;
  v_results jsonb := '[]'::jsonb;
  v_team public.teams;
  v_member_id uuid;
  v_owner_name text;
  v_owner_user_id uuid;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_TEAM_SHUFFLE', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;

  IF v_auction.team_allocation_locked THEN
    RAISE EXCEPTION 'Team-owner list is locked and cannot be re-shuffled';
  END IF;

  IF v_auction.status NOT IN ('draft', 'lobby') THEN
    RAISE EXCEPTION 'Teams can only be shuffled before the auction starts';
  END IF;

  -- Lock teams and members in deterministic order first, then shuffle arrays
  PERFORM 1 FROM public.teams WHERE auction_id = p_auction_id FOR UPDATE;
  PERFORM 1 FROM public.auction_members WHERE auction_id = p_auction_id FOR UPDATE;

  SELECT array_agg(id ORDER BY random()) INTO v_team_ids
  FROM public.teams
  WHERE auction_id = p_auction_id;

  v_team_count := COALESCE(array_length(v_team_ids, 1), 0);
  IF v_team_count = 0 THEN
    RAISE EXCEPTION 'No teams configured in this auction';
  END IF;

  SELECT array_agg(id ORDER BY random()) INTO v_member_ids
  FROM public.auction_members
  WHERE auction_id = p_auction_id
    AND membership_status = 'active'
    AND role <> 'spectator'
    AND role <> 'admin';

  v_member_count := COALESCE(array_length(v_member_ids, 1), 0);
  IF v_member_count = 0 THEN
    RAISE EXCEPTION 'No joined participants available to assign teams';
  END IF;

  -- Clear prior assignments so reassignment is strictly 1-to-1
  UPDATE public.auction_members
  SET team_id = NULL
  WHERE auction_id = p_auction_id;

  FOR v_idx IN 1..v_team_count LOOP
    SELECT * INTO v_team FROM public.teams WHERE id = v_team_ids[v_idx];
    v_member_id := NULL;
    v_owner_name := NULL;
    v_owner_user_id := NULL;

    IF v_idx <= v_member_count THEN
      v_member_id := v_member_ids[v_idx];
      UPDATE public.auction_members
      SET team_id = v_team.id, role = 'team_owner'
      WHERE id = v_member_id
      RETURNING user_id INTO v_owner_user_id;

      SELECT COALESCE(NULLIF(trim(display_name), ''), email, 'Participant')
      INTO v_owner_name
      FROM public.profiles
      WHERE id = v_owner_user_id;
    END IF;

    v_results := v_results || jsonb_build_object(
      'order', v_idx,
      'team_id', v_team.id,
      'team_name', v_team.team_name,
      'team_code', v_team.team_code,
      'logo_url', v_team.logo_url,
      'theme_color', v_team.theme_color,
      'member_id', v_member_id,
      'user_id', v_owner_user_id,
      'owner_name', v_owner_name
    );
  END LOOP;

  PERFORM private.log_audit(
    p_auction_id,
    v_uid,
    'TEAMS_SHUFFLED',
    'info',
    jsonb_build_object('teams_count', v_team_count, 'assigned_count', LEAST(v_team_count, v_member_count))
  );

  RETURN jsonb_build_object(
    'teams_count', v_team_count,
    'assigned_count', LEAST(v_team_count, v_member_count),
    'allocations', v_results
  );
END;
$$;

-- 4. ADMIN: CONFIRM AND LOCK 1-TO-1 TEAM-OWNER ALLOCATION
CREATE OR REPLACE FUNCTION public.confirm_lock_team_allocation(p_auction_id uuid)
RETURNS public.auctions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auction public.auctions;
  v_team_count integer;
  v_valid_one_to_one integer;
BEGIN
  IF NOT private.is_auction_admin(p_auction_id, v_uid) THEN
    PERFORM private.log_audit(p_auction_id, v_uid, 'UNAUTHORIZED_LOCK_TEAMS', 'security', '{}'::jsonb);
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_auction FROM public.auctions WHERE id = p_auction_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction not found';
  END IF;

  IF v_auction.team_allocation_locked THEN
    RETURN v_auction;
  END IF;

  SELECT count(*) INTO v_team_count FROM public.teams WHERE auction_id = p_auction_id;
  IF v_team_count = 0 THEN
    RAISE EXCEPTION 'No teams found in this auction';
  END IF;

  SELECT count(*) INTO v_valid_one_to_one
  FROM (
    SELECT t.id
    FROM public.teams t
    LEFT JOIN public.auction_members am
      ON am.team_id = t.id
      AND am.auction_id = p_auction_id
      AND am.membership_status = 'active'
      AND am.role = 'team_owner'
    WHERE t.auction_id = p_auction_id
    GROUP BY t.id
    HAVING count(am.id) = 1
  ) sub;

  IF v_valid_one_to_one <> v_team_count THEN
    RAISE EXCEPTION 'All % teams must each have exactly one assigned owner before locking (% of % currently 1-to-1)',
      v_team_count, v_valid_one_to_one, v_team_count;
  END IF;

  UPDATE public.auctions
  SET
    team_allocation_locked = true,
    allow_multiple_owners_per_team = false
  WHERE id = p_auction_id
  RETURNING * INTO v_auction;

  PERFORM private.log_audit(
    p_auction_id,
    v_uid,
    'TEAM_ALLOCATION_LOCKED',
    'info',
    jsonb_build_object('teams_count', v_team_count)
  );

  RETURN v_auction;
END;
$$;

REVOKE ALL ON FUNCTION public.shuffle_assign_teams(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shuffle_assign_teams(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.confirm_lock_team_allocation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_lock_team_allocation(uuid) TO authenticated;
