-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0005: Extended Player Catalogue Metadata & Photo Attribution

ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS date_of_birth date,
  ADD COLUMN IF NOT EXISTS ipl_debut_year integer CHECK (ipl_debut_year IS NULL OR ipl_debut_year BETWEEN 2008 AND 2030),
  ADD COLUMN IF NOT EXISTS active_status text NOT NULL DEFAULT 'active'
    CHECK (active_status IN ('active', 'retired', 'historical')),
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS photo_source_url text,
  ADD COLUMN IF NOT EXISTS photo_attribution text,
  ADD COLUMN IF NOT EXISTS stats_scope text;

CREATE INDEX IF NOT EXISTS idx_players_active_status ON public.players (active_status);
CREATE INDEX IF NOT EXISTS idx_players_nationality ON public.players (nationality);
CREATE INDEX IF NOT EXISTS idx_players_category ON public.players (player_category);
