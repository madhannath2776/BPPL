-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0002: Row Level Security (RLS) & Storage Buckets

-- Enable RLS on all public tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auctions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_squad ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Internal security helpers (kept in non-exposed private schema or locked down with explicit grants)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.is_auction_member(p_auction_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.auction_members am
    WHERE am.auction_id = p_auction_id
      AND am.user_id = p_user_id
      AND am.membership_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION private.is_auction_admin(p_auction_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.auctions a
    WHERE a.id = p_auction_id
      AND a.created_by = p_user_id
  )
  OR EXISTS (
    SELECT 1
    FROM public.auction_members am
    WHERE am.auction_id = p_auction_id
      AND am.user_id = p_user_id
      AND am.role = 'admin'
      AND am.membership_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION private.can_read_auction(p_auction_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.auctions a
    WHERE a.id = p_auction_id
      AND (
        a.created_by = p_user_id
        OR (a.visibility = 'public' AND a.status <> 'draft')
        OR private.is_auction_member(p_auction_id, p_user_id)
      )
  );
$$;

GRANT EXECUTE ON FUNCTION private.is_auction_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_auction_admin(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_read_auction(uuid, uuid) TO authenticated;

-- 1. PROFILES POLICIES
-- Authenticated users can read profiles of people in the same auction or their own profile
CREATE POLICY "profiles_select_own_or_comember"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = (select auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.auction_members am1
      JOIN public.auction_members am2 ON am1.auction_id = am2.auction_id
      WHERE am1.user_id = (select auth.uid())
        AND am1.membership_status = 'active'
        AND am2.user_id = profiles.id
        AND am2.membership_status = 'active'
    )
  );

CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = (select auth.uid()))
  WITH CHECK (id = (select auth.uid()));

-- 2. AUCTIONS POLICIES
CREATE POLICY "auctions_select_visible"
  ON public.auctions FOR SELECT
  TO authenticated
  USING (
    created_by = (select auth.uid())
    OR (visibility = 'public' AND status <> 'draft')
    OR private.is_auction_member(id, (select auth.uid()))
  );

CREATE POLICY "auctions_update_admin_only"
  ON public.auctions FOR UPDATE
  TO authenticated
  USING (private.is_auction_admin(id, (select auth.uid())))
  WITH CHECK (private.is_auction_admin(id, (select auth.uid())));

-- Creation happens via create_auction_room RPC, but allow direct owner insert if needed with created_by check
CREATE POLICY "auctions_insert_owner"
  ON public.auctions FOR INSERT
  TO authenticated
  WITH CHECK (created_by = (select auth.uid()));

-- 3. TEAMS POLICIES
CREATE POLICY "teams_select_auction_reader"
  ON public.teams FOR SELECT
  TO authenticated
  USING (private.can_read_auction(auction_id, (select auth.uid())));

-- Only auction admin can create/edit/delete teams BEFORE auction goes live (remaining_purse cannot be arbitrarily edited once live)
CREATE POLICY "teams_insert_admin"
  ON public.teams FOR INSERT
  TO authenticated
  WITH CHECK (private.is_auction_admin(auction_id, (select auth.uid())));

CREATE POLICY "teams_update_admin_prelive"
  ON public.teams FOR UPDATE
  TO authenticated
  USING (
    private.is_auction_admin(auction_id, (select auth.uid()))
    AND EXISTS (
      SELECT 1 FROM public.auctions a
      WHERE a.id = teams.auction_id AND a.status IN ('draft', 'lobby')
    )
  )
  WITH CHECK (
    private.is_auction_admin(auction_id, (select auth.uid()))
  );

CREATE POLICY "teams_delete_admin_prelive"
  ON public.teams FOR DELETE
  TO authenticated
  USING (
    private.is_auction_admin(auction_id, (select auth.uid()))
    AND EXISTS (
      SELECT 1 FROM public.auctions a
      WHERE a.id = teams.auction_id AND a.status IN ('draft', 'lobby')
    )
  );

-- 4. AUCTION MEMBERS POLICIES
CREATE POLICY "auction_members_select_members"
  ON public.auction_members FOR SELECT
  TO authenticated
  USING (private.can_read_auction(auction_id, (select auth.uid())));

-- Prevent direct role/team spoofing: members cannot INSERT/UPDATE/DELETE directly; all mutations go through RPCs!

-- 5. PLAYERS POLICIES
CREATE POLICY "players_select_creator_or_auction_reader"
  ON public.players FOR SELECT
  TO authenticated
  USING (
    created_by = (select auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.auction_players ap
      WHERE ap.player_id = players.id
        AND private.can_read_auction(ap.auction_id, (select auth.uid()))
    )
  );

CREATE POLICY "players_insert_authenticated"
  ON public.players FOR INSERT
  TO authenticated
  WITH CHECK (created_by = (select auth.uid()));

CREATE POLICY "players_update_creator"
  ON public.players FOR UPDATE
  TO authenticated
  USING (created_by = (select auth.uid()))
  WITH CHECK (created_by = (select auth.uid()));

CREATE POLICY "players_delete_creator"
  ON public.players FOR DELETE
  TO authenticated
  USING (
    created_by = (select auth.uid())
    AND NOT EXISTS (
      SELECT 1 FROM public.auction_players ap
      JOIN public.auctions a ON a.id = ap.auction_id
      WHERE ap.player_id = players.id AND a.status IN ('live', 'paused', 'completed')
    )
  );

-- 6. AUCTION PLAYERS POLICIES
CREATE POLICY "auction_players_select_reader"
  ON public.auction_players FOR SELECT
  TO authenticated
  USING (private.can_read_auction(auction_id, (select auth.uid())));

CREATE POLICY "auction_players_insert_admin"
  ON public.auction_players FOR INSERT
  TO authenticated
  WITH CHECK (private.is_auction_admin(auction_id, (select auth.uid())));

CREATE POLICY "auction_players_delete_admin_prelive"
  ON public.auction_players FOR DELETE
  TO authenticated
  USING (
    private.is_auction_admin(auction_id, (select auth.uid()))
    AND auction_status = 'available'
  );

-- Direct UPDATE of auction_players is blocked for everyone; RPCs handle nomination/sold/unsold/withdrawn.

-- 7. BIDS POLICIES (Read-only for members; inserts ONLY via place_bid RPC)
CREATE POLICY "bids_select_reader"
  ON public.bids FOR SELECT
  TO authenticated
  USING (private.can_read_auction(auction_id, (select auth.uid())));

-- 8. AUCTION STATE POLICIES (Read-only for members; mutations ONLY via RPCs)
CREATE POLICY "auction_state_select_reader"
  ON public.auction_state FOR SELECT
  TO authenticated
  USING (private.can_read_auction(auction_id, (select auth.uid())));

-- 9. TEAM SQUAD POLICIES (Read-only for members; mutations ONLY via RPCs)
CREATE POLICY "team_squad_select_reader"
  ON public.team_squad FOR SELECT
  TO authenticated
  USING (private.can_read_auction(auction_id, (select auth.uid())));

-- 10. AUCTION EVENTS POLICIES (Immutable, read-only for members)
CREATE POLICY "auction_events_select_reader"
  ON public.auction_events FOR SELECT
  TO authenticated
  USING (private.can_read_auction(auction_id, (select auth.uid())));

-- 11. AUDIT LOGS POLICIES (Admin-only read; RPCs write)
CREATE POLICY "audit_logs_select_admin"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (
    actor_user_id = (select auth.uid())
    OR (auction_id IS NOT NULL AND private.is_auction_admin(auction_id, (select auth.uid())))
  );

-- STORAGE BUCKETS & POLICIES
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('player-photos', 'player-photos', true),
  ('team-logos', 'team-logos', true),
  ('csv-backups', 'csv-backups', false)
ON CONFLICT (id) DO NOTHING;

-- Public read for player photos and team logos, authenticated upload under user-scoped path
CREATE POLICY "player_photos_public_read"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'player-photos');

CREATE POLICY "player_photos_auth_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'player-photos' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "player_photos_auth_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'player-photos' AND (storage.foldername(name))[1] = (select auth.uid())::text)
  WITH CHECK (bucket_id = 'player-photos' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "team_logos_public_read"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'team-logos');

CREATE POLICY "team_logos_auth_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'team-logos' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "team_logos_auth_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'team-logos' AND (storage.foldername(name))[1] = (select auth.uid())::text)
  WITH CHECK (bucket_id = 'team-logos' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "csv_backups_owner_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'csv-backups' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "csv_backups_owner_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'csv-backups' AND (storage.foldername(name))[1] = (select auth.uid())::text);
