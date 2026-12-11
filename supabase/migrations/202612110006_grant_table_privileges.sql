-- BTPL Multiplayer Cricket Auction Platform
-- Migration 0006: Explicit Table Grants for Supabase Data API (authenticated role)
-- RLS policies on every table enforce row-level authorization.

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.auctions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.teams TO authenticated;
GRANT SELECT ON TABLE public.auction_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.players TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.auction_players TO authenticated;
GRANT SELECT ON TABLE public.bids TO authenticated;
GRANT SELECT ON TABLE public.auction_state TO authenticated;
GRANT SELECT ON TABLE public.team_squad TO authenticated;
GRANT SELECT ON TABLE public.auction_events TO authenticated;
GRANT SELECT ON TABLE public.audit_logs TO authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
