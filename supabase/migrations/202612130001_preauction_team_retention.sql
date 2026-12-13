-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0012: Pre-Auction Direct Team Retention (Lobby/Draft Only, Purse Deducted Upfront)

DROP FUNCTION IF EXISTS public.retain_player(uuid, uuid);
DROP FUNCTION IF EXISTS public.unretain_player(uuid, uuid);

-- 1. TEAM OWNER: PRE-AUCTION DIRECT RETENTION (AT BASE PRICE OR CUSTOM RETENTION PRICE)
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

  UPDATE public.teams
  SET remaining_purse = remaining_purse - v_price
  WHERE id = v_team.id;

  UPDATE public.auction_players
  SET
    auction_status = 'sold',
    final_price = v_price,
    winning_team_id = v_team.id,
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
    jsonb_build_object('auction_player_id', v_ap.id, 'price', v_price, 'mode', 'pre_auction_team_direct'),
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

-- 2. TEAM OWNER: REMOVE PRE-AUCTION RETENTION (REFUNDS PURSE & RESTORES AVAILABLE POOL)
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
  SET remaining_purse = LEAST(initial_purse, remaining_purse + v_entry.purchase_price)
  WHERE id = v_member.team_id;

  DELETE FROM public.team_squad WHERE id = v_entry.id;

  UPDATE public.auction_players
  SET
    auction_status = 'available',
    final_price = NULL,
    winning_team_id = NULL,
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

REVOKE ALL ON FUNCTION public.retain_player(uuid, uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retain_player(uuid, uuid, bigint) TO authenticated;

REVOKE ALL ON FUNCTION public.unretain_player(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unretain_player(uuid, uuid) TO authenticated;
