-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0004: Advisor Hardening (Trigger Grants & Covering Foreign Key Indexes)

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_auction_events_actor ON public.auction_events (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_auction_events_player ON public.auction_events (player_id);
CREATE INDEX IF NOT EXISTS idx_auction_events_team ON public.auction_events (team_id);

CREATE INDEX IF NOT EXISTS idx_auction_players_winning_team ON public.auction_players (winning_team_id);

CREATE INDEX IF NOT EXISTS idx_auction_state_current_ap ON public.auction_state (current_auction_player_id);
CREATE INDEX IF NOT EXISTS idx_auction_state_current_player ON public.auction_state (current_player_id);
CREATE INDEX IF NOT EXISTS idx_auction_state_highest_bidder ON public.auction_state (highest_bidder_user_id);
CREATE INDEX IF NOT EXISTS idx_auction_state_highest_team ON public.auction_state (highest_team_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_bids_bidder_user ON public.bids (bidder_user_id);
CREATE INDEX IF NOT EXISTS idx_team_squad_team ON public.team_squad (team_id);
