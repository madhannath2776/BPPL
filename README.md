# BTPL — Multiplayer Cricket Auction Platform

A real-time, server-authoritative multiplayer cricket player auction platform built with **React + Vite + TypeScript + Tailwind CSS + Framer Motion** and **Supabase** (PostgreSQL, Auth, Realtime, Storage, RLS, and atomic PL/pgSQL RPCs).

---

## Key Features

- **Server-Authoritative Auction Engine**: Atomic PostgreSQL transactions (`SELECT ... FOR UPDATE`) serialize simultaneous bids with monotonic `state_version` and `bid_sequence` counters.
- **Manual Admin Nomination**: Administrators manually pick each player from the searchable catalogue. The platform never auto-nominates.
- **Synchronized Countdown**: Server-stamped `bid_ends_at` timestamps with RTT-adjusted server clock offset and optional anti-snipe timer extensions.
- **Role-Based Access & RLS**: Strict Postgres Row Level Security separating private rooms, administrators, team owners, and spectators.
- **5-Step Create Auction Wizard**: Configurable tournament details, financial & squad rules, team logos & theme colours, CSV player import with validation/duplicate checks, and room code + invite link generation.
- **Multiplayer Lobby**: Live Supabase Realtime Presence indicators, ready status, admin team assignment, and spectator toggle.
- **Cricket Stadium Animations & Audio**: Non-blocking Framer Motion player reveal (floodlights, bat swing, ball trail), SOLD confetti celebration, UNSOLD stamp, and optional Web Audio SFX with mute/volume controls.
- **Retention, RTM, Re-Auction & Undo**: Full rule-validated retention, Right-to-Match transfers, re-auction of unsold players, and event-preserving Undo.
- **Analytics & Audit Trails**: Team purse & squad composition charts (Recharts), JSON/CSV exports, and administrative security audit logs.

---

## Local Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env.local` and fill in your Supabase project credentials:
   ```bash
   cp .env.example .env.local
   ```
   > Never commit `.env.local` or expose `SUPABASE_SERVICE_ROLE_KEY` in frontend code.

3. **Apply Supabase SQL Migrations**
   Run the migrations in `supabase/migrations/` in order (`0001` -> `0002` -> `0003`) against your Supabase project.

4. **Start the development server**
   ```bash
   npm run dev
   ```

---

## Testing

### Unit & Component Tests
```bash
npm test
```

### 31-Session Concurrent Load & Security Test (Staging Supabase)
Requires `TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in your shell environment (never prefixed with `VITE_`):
```bash
npm run test:load
```

---

## Deployment (Free Tier)

### Supabase Free Tier
- Create a dedicated Supabase project.
- Apply `supabase/migrations/202612110001_initial_schema.sql`, `0002_rls_and_storage.sql`, and `0003_auction_rpcs.sql`.
- Ensure Email Auth is enabled and Site URL / Redirect URLs point to your Vercel domain.
- Note: Supabase Free tier limits active projects (typically 2 active projects per org) and pauses inactive projects after 7 days.

### Vercel Hobby
- Connect this GitHub repository in Vercel (`vite.json` / `vercel.json` handles SPA rewrites).
- Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Environment Variables.
- Deploy to obtain your `https://*.vercel.app` HTTPS URL.
- Note: Vercel Hobby is intended for personal, non-commercial use.
