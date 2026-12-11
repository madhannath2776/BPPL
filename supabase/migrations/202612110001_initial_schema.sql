-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0001: Core Schema, Constraints, Indexes, Triggers & Realtime

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Participant',
  email text,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. AUCTIONS
CREATE TABLE IF NOT EXISTS public.auctions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_name text NOT NULL,
  tournament_name text,
  season text NOT NULL,
  description text,
  auction_date timestamptz,
  host_name text,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  room_code text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'lobby', 'live', 'paused', 'completed', 'cancelled')),
  visibility text NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('public', 'private')),
  currency text NOT NULL DEFAULT 'INR',
  max_teams integer NOT NULL DEFAULT 10 CHECK (max_teams BETWEEN 2 AND 32),
  initial_purse bigint NOT NULL CHECK (initial_purse > 0),
  minimum_increment bigint NOT NULL CHECK (minimum_increment > 0),
  min_base_price bigint NOT NULL DEFAULT 100000 CHECK (min_base_price >= 0),
  max_base_price bigint CHECK (max_base_price IS NULL OR max_base_price >= min_base_price),
  bid_timer_seconds integer NOT NULL DEFAULT 30 CHECK (bid_timer_seconds BETWEEN 5 AND 300),
  timer_extension_seconds integer NOT NULL DEFAULT 10 CHECK (timer_extension_seconds BETWEEN 0 AND 120),
  timer_extension_threshold_seconds integer NOT NULL DEFAULT 5 CHECK (timer_extension_threshold_seconds BETWEEN 0 AND 60),
  squad_minimum integer NOT NULL DEFAULT 11 CHECK (squad_minimum >= 0),
  squad_maximum integer NOT NULL DEFAULT 25 CHECK (squad_maximum >= 1 AND squad_maximum >= squad_minimum),
  overseas_limit integer CHECK (overseas_limit IS NULL OR overseas_limit >= 0),
  home_country text NOT NULL DEFAULT 'India',
  retention_enabled boolean NOT NULL DEFAULT false,
  max_retained_players integer NOT NULL DEFAULT 0 CHECK (max_retained_players >= 0),
  rtm_enabled boolean NOT NULL DEFAULT false,
  allow_spectators boolean NOT NULL DEFAULT true,
  allow_multiple_owners_per_team boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz
);

-- 3. TEAMS
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id uuid NOT NULL REFERENCES public.auctions(id) ON DELETE CASCADE,
  team_name text NOT NULL,
  team_code text NOT NULL,
  logo_url text,
  theme_color text NOT NULL DEFAULT '#F59E0B',
  initial_purse bigint NOT NULL CHECK (initial_purse > 0),
  remaining_purse bigint NOT NULL CHECK (remaining_purse >= 0 AND remaining_purse <= initial_purse),
  squad_limit integer NOT NULL DEFAULT 25 CHECK (squad_limit >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (auction_id, team_code),
  UNIQUE (auction_id, team_name)
);

-- 4. AUCTION MEMBERS
CREATE TABLE IF NOT EXISTS public.auction_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id uuid NOT NULL REFERENCES public.auctions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  role text NOT NULL DEFAULT 'team_owner'
    CHECK (role IN ('admin', 'team_owner', 'spectator')),
  membership_status text NOT NULL DEFAULT 'active'
    CHECK (membership_status IN ('active', 'removed', 'pending')),
  is_ready boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (auction_id, user_id)
);

-- 5. PLAYERS
CREATE TABLE IF NOT EXISTS public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_player_id text NOT NULL,
  player_name text NOT NULL,
  photo_url text,
  nationality text NOT NULL,
  age integer CHECK (age IS NULL OR (age BETWEEN 14 AND 60)),
  player_role text NOT NULL
    CHECK (player_role IN ('batter', 'bowler', 'all-rounder', 'wicketkeeper')),
  batting_style text,
  bowling_style text,
  player_category text,
  base_price bigint NOT NULL CHECK (base_price > 0),
  previous_team text,
  player_statistics jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. AUCTION PLAYERS
CREATE TABLE IF NOT EXISTS public.auction_players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id uuid NOT NULL REFERENCES public.auctions(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  auction_status text NOT NULL DEFAULT 'available'
    CHECK (auction_status IN ('available', 'nominated', 'bidding', 'sold', 'unsold', 'withdrawn')),
  final_price bigint CHECK (final_price IS NULL OR final_price > 0),
  winning_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  nomination_order integer,
  nominated_at timestamptz,
  completed_at timestamptz,
  UNIQUE (auction_id, player_id)
);

-- 7. BIDS (Immutable)
CREATE TABLE IF NOT EXISTS public.bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id uuid NOT NULL REFERENCES public.auctions(id) ON DELETE CASCADE,
  auction_player_id uuid NOT NULL REFERENCES public.auction_players(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  bidder_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  bid_amount bigint NOT NULL CHECK (bid_amount > 0),
  bid_sequence integer NOT NULL CHECK (bid_sequence > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (auction_player_id, bid_sequence)
);

-- 8. AUCTION STATE (Authoritative Single Row Per Auction)
CREATE TABLE IF NOT EXISTS public.auction_state (
  auction_id uuid PRIMARY KEY REFERENCES public.auctions(id) ON DELETE CASCADE,
  current_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  current_auction_player_id uuid REFERENCES public.auction_players(id) ON DELETE SET NULL,
  highest_bid bigint CHECK (highest_bid IS NULL OR highest_bid > 0),
  highest_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  highest_bidder_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  bidding_status text NOT NULL DEFAULT 'idle'
    CHECK (bidding_status IN ('idle', 'nominated', 'bidding', 'paused', 'sold', 'unsold')),
  bid_started_at timestamptz,
  bid_ends_at timestamptz,
  state_version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 9. TEAM SQUAD
CREATE TABLE IF NOT EXISTS public.team_squad (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id uuid NOT NULL REFERENCES public.auctions(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  auction_player_id uuid NOT NULL UNIQUE REFERENCES public.auction_players(id) ON DELETE CASCADE,
  purchase_price bigint NOT NULL CHECK (purchase_price >= 0),
  purchase_type text NOT NULL DEFAULT 'auction'
    CHECK (purchase_type IN ('auction', 'retention', 'RTM')),
  purchased_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (auction_id, player_id)
);

-- 10. AUCTION EVENTS (Immutable)
CREATE TABLE IF NOT EXISTS public.auction_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id uuid NOT NULL REFERENCES public.auctions(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (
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
      'RTM_EXERCISED',
      'PLAYER_REAUCTIONED',
      'AUCTION_UNDONE',
      'AUCTION_COMPLETED'
    )
  ),
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  event_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  sequence_number bigint NOT NULL CHECK (sequence_number > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (auction_id, sequence_number)
);

-- 11. AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id uuid REFERENCES public.auctions(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'security')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_auctions_room_code ON public.auctions (room_code);
CREATE INDEX IF NOT EXISTS idx_auctions_status ON public.auctions (status);
CREATE INDEX IF NOT EXISTS idx_auctions_created_by ON public.auctions (created_by);

CREATE INDEX IF NOT EXISTS idx_teams_auction_id ON public.teams (auction_id);

CREATE INDEX IF NOT EXISTS idx_auction_members_auction_id ON public.auction_members (auction_id);
CREATE INDEX IF NOT EXISTS idx_auction_members_user_id ON public.auction_members (user_id);
CREATE INDEX IF NOT EXISTS idx_auction_members_team_id ON public.auction_members (team_id);

CREATE INDEX IF NOT EXISTS idx_players_external_id ON public.players (external_player_id);
CREATE INDEX IF NOT EXISTS idx_players_created_by ON public.players (created_by);
CREATE INDEX IF NOT EXISTS idx_players_role ON public.players (player_role);

CREATE INDEX IF NOT EXISTS idx_auction_players_auction_id ON public.auction_players (auction_id);
CREATE INDEX IF NOT EXISTS idx_auction_players_player_id ON public.auction_players (player_id);
CREATE INDEX IF NOT EXISTS idx_auction_players_status ON public.auction_players (auction_id, auction_status);

CREATE INDEX IF NOT EXISTS idx_bids_auction_id ON public.bids (auction_id);
CREATE INDEX IF NOT EXISTS idx_bids_player_seq ON public.bids (auction_player_id, bid_sequence DESC);
CREATE INDEX IF NOT EXISTS idx_bids_team_id ON public.bids (team_id);

CREATE INDEX IF NOT EXISTS idx_team_squad_auction_team ON public.team_squad (auction_id, team_id);
CREATE INDEX IF NOT EXISTS idx_team_squad_player ON public.team_squad (player_id);

CREATE INDEX IF NOT EXISTS idx_auction_events_seq ON public.auction_events (auction_id, sequence_number DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_auction_created ON public.audit_logs (auction_id, created_at DESC);

-- UPDATED_AT TRIGGER HELPER
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_players_updated_at ON public.players;
CREATE TRIGGER trg_players_updated_at
  BEFORE UPDATE ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- AUTO-CREATE PROFILE ON SIGNUP
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, email, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'display_name'), ''), split_part(COALESCE(NEW.email, 'User'), '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, public.profiles.email);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- REALTIME PUBLICATION
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'auctions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.auctions;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'teams'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.teams;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'auction_members'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.auction_members;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'auction_players'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.auction_players;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'bids'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bids;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'auction_state'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.auction_state;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'team_squad'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.team_squad;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'auction_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.auction_events;
  END IF;
END
$$;
