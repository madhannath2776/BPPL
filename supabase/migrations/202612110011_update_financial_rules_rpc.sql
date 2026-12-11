-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0011: Server-Authoritative Financial Rules Update & Team Purse Sync RPC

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
  IF p_minimum_increment IS NULL OR p_minimum_increment <= 0 THEN
    RAISE EXCEPTION 'Minimum bid increment must be greater than 0';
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

  -- Lock and sync every team's initial_purse, remaining_purse (preserving spent amounts), and squad_limit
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

REVOKE ALL ON FUNCTION public.update_financial_rules(
  uuid, text, text, text, text, bigint, bigint, bigint, bigint,
  integer, integer, integer, text, integer, integer, integer,
  boolean, boolean, boolean, integer
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.update_financial_rules(
  uuid, text, text, text, text, bigint, bigint, bigint, bigint,
  integer, integer, integer, text, integer, integer, integer,
  boolean, boolean, boolean, integer
) TO authenticated;
