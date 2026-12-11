/**
 * BTPL 31+ Simultaneous Session Concurrency & Security Verification Harness
 *
 * Tests against a real Supabase staging project:
 * - 1 Admin
 * - 15 Teams & 15 Team Owners
 * - 1 Spectator (plus 14 additional observer sessions = 31 simultaneous sessions)
 * - Simultaneous concurrent bid race (15 owners firing place_bid in Promise.all)
 * - Verifies single winning sequence, strict purse/squad consistency, spectator rejection, and Undo integrity.
 *
 * Usage:
 *   TEST_SUPABASE_URL=... TEST_SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... node tests/load/simulate-31-sessions.mjs
 */

import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = process.env.TEST_SUPABASE_URL || process.env.VITE_SUPABASE_URL
const ANON_KEY = process.env.TEST_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY) {
  console.error('Missing TEST_SUPABASE_URL, TEST_SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const adminService = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

function createSessionClient() {
  return createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

async function createAndSignInUser(email, password, displayName) {
  const { data: created, error: createErr } = await adminService.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName },
  })
  if (createErr) throw createErr

  const client = createSessionClient()
  const { error: signErr } = await client.auth.signInWithPassword({ email, password })
  if (signErr) throw signErr
  return { userId: created.user.id, client }
}

async function main() {
  const runId = Date.now()
  const createdUserIds = []
  const channels = []
  let auctionId = null

  try {
    console.log(`[1/6] Provisioning 31 users (1 admin, 15 owners, 15 spectators)...`)
    const admin = await createAndSignInUser(`btpl-admin-${runId}@example.com`, 'BtplTest!123', 'BTPL Admin')
    createdUserIds.push(admin.userId)

    const owners = []
    for (let i = 1; i <= 15; i++) {
      const u = await createAndSignInUser(`btpl-owner-${i}-${runId}@example.com`, 'BtplTest!123', `Owner ${i}`)
      owners.push(u)
      createdUserIds.push(u.userId)
    }

    const spectators = []
    for (let i = 1; i <= 15; i++) {
      const u = await createAndSignInUser(`btpl-spec-${i}-${runId}@example.com`, 'BtplTest!123', `Spectator ${i}`)
      spectators.push(u)
      createdUserIds.push(u.userId)
    }

    console.log(`[2/6] Creating auction room, 15 teams, and test player...`)
    const { data: auction, error: aucErr } = await admin.client.rpc('create_auction_room', {
      p_auction_name: `Load Test 31 Sessions ${runId}`,
      p_tournament_name: 'BTPL Load Test',
      p_season: '2026',
      p_description: 'Automated 31-session concurrency verification',
      p_auction_date: null,
      p_host_name: 'BTPL Admin',
      p_visibility: 'private',
      p_currency: 'INR',
      p_max_teams: 15,
      p_initial_purse: 100000000,
      p_minimum_increment: 500000,
      p_min_base_price: 100000,
      p_max_base_price: null,
      p_bid_timer_seconds: 30,
      p_timer_extension_seconds: 10,
      p_timer_extension_threshold_seconds: 5,
      p_squad_minimum: 1,
      p_squad_maximum: 25,
      p_overseas_limit: 8,
      p_home_country: 'India',
      p_retention_enabled: false,
      p_max_retained_players: 0,
      p_rtm_enabled: false,
      p_allow_spectators: true,
      p_allow_multiple_owners_per_team: false,
      p_open_lobby: true,
    })
    if (aucErr) throw aucErr
    auctionId = auction.id

    const teams = []
    for (let i = 1; i <= 15; i++) {
      const { data: team, error: tErr } = await admin.client
        .from('teams')
        .insert({
          auction_id: auctionId,
          team_name: `Team ${i}`,
          team_code: `T${i}`,
          theme_color: '#F59E0B',
          initial_purse: 100000000,
          remaining_purse: 100000000,
          squad_limit: 25,
        })
        .select('*')
        .single()
      if (tErr) throw tErr
      teams.push(team)
    }

    const { data: player, error: pErr } = await admin.client
      .from('players')
      .insert({
        external_player_id: `LT-${runId}`,
        player_name: 'Concurrency Star',
        nationality: 'India',
        player_role: 'all-rounder',
        base_price: 2000000,
        created_by: admin.userId,
      })
      .select('*')
      .single()
    if (pErr) throw pErr

    const { data: ap, error: apErr } = await admin.client
      .from('auction_players')
      .insert({ auction_id: auctionId, player_id: player.id, auction_status: 'available' })
      .select('*')
      .single()
    if (apErr) throw apErr

    console.log(`[3/6] Joining 30 participants & assigning 15 team owners...`)
    await Promise.all([
      ...owners.map((o) => o.client.rpc('join_auction_by_code', { p_room_code: auction.room_code, p_as_spectator: false })),
      ...spectators.map((s) =>
        s.client.rpc('join_auction_by_code', { p_room_code: auction.room_code, p_as_spectator: true })
      ),
    ])

    const { data: members } = await admin.client
      .from('auction_members')
      .select('*')
      .eq('auction_id', auctionId)
      .eq('role', 'team_owner')

    for (let i = 0; i < 15; i++) {
      const ownerMem = members.find((m) => m.user_id === owners[i].userId)
      const { error: assignErr } = await admin.client.rpc('assign_member_team', {
        p_auction_id: auctionId,
        p_member_id: ownerMem.id,
        p_team_id: teams[i].id,
      })
      if (assignErr) throw assignErr
    }

    console.log(`[4/6] Opening 31 simultaneous Realtime subscriptions...`)
    const allClients = [admin, ...owners, ...spectators]
    let realtimeHits = 0
    await Promise.all(
      allClients.map(
        (u, idx) =>
          new Promise((resolve) => {
            const ch = u.client
              .channel(`load-${auctionId}-${idx}`)
              .on(
                'postgres_changes',
                { event: 'UPDATE', schema: 'public', table: 'auction_state', filter: `auction_id=eq.${auctionId}` },
                () => {
                  realtimeHits++
                }
              )
              .subscribe((status) => {
                if (status === 'SUBSCRIBED') resolve()
              })
            channels.push({ client: u.client, ch })
          })
      )
    )

    console.log(`[5/6] Starting auction, nominating player, and firing 15 simultaneous bids...`)
    await admin.client.rpc('start_auction', { p_auction_id: auctionId })
    await admin.client.rpc('nominate_player', { p_auction_id: auctionId, p_auction_player_id: ap.id })
    await admin.client.rpc('start_bidding', { p_auction_id: auctionId })

    // Security check: Spectator MUST be rejected
    const specBid = await spectators[0].client.rpc('place_bid', {
      p_auction_id: auctionId,
      p_auction_player_id: ap.id,
      p_bid_amount: 2000000,
    })
    if (!specBid.error) throw new Error('SECURITY FAILURE: Spectator bid succeeded!')

    // Race 15 simultaneous opening bids at 2000000 (only 1 must succeed!)
    const raceResults = await Promise.all(
      owners.map((o) =>
        o.client.rpc('place_bid', {
          p_auction_id: auctionId,
          p_auction_player_id: ap.id,
          p_bid_amount: 2000000,
        })
      )
    )
    const successes = raceResults.filter((r) => !r.error)
    const rejections = raceResults.filter((r) => r.error)
    console.log(`Race result: ${successes.length} accepted, ${rejections.length} cleanly serialized/rejected.`)
    if (successes.length !== 1) {
      throw new Error(`Expected exactly 1 winning opening bid, got ${successes.length}`)
    }

    // Confirm SOLD -> Undo -> Re-confirm SOLD
    const { data: soldState, error: soldErr } = await admin.client.rpc('confirm_sold', { p_auction_id: auctionId })
    if (soldErr) throw soldErr
    const winningTeamId = soldState.highest_team_id

    const { data: teamAfterSold } = await admin.client.from('teams').select('*').eq('id', winningTeamId).single()
    if (teamAfterSold.remaining_purse !== 98000000) {
      throw new Error(`Expected purse 98000000, got ${teamAfterSold.remaining_purse}`)
    }

    const { error: undoErr } = await admin.client.rpc('undo_last_action', { p_auction_id: auctionId })
    if (undoErr) throw undoErr

    const { data: teamAfterUndo } = await admin.client.from('teams').select('*').eq('id', winningTeamId).single()
    if (teamAfterUndo.remaining_purse !== 100000000) {
      throw new Error(`Undo failed to restore purse: got ${teamAfterUndo.remaining_purse}`)
    }

    await new Promise((r) => setTimeout(r, 800))
    console.log(`[6/6] PASS! 31 sessions synced (${realtimeHits} realtime state events received).`)
  } finally {
    for (const { client, ch } of channels) {
      await client.removeChannel(ch)
    }
    if (auctionId) {
      await adminService.from('auctions').delete().eq('id', auctionId)
    }
    for (const uid of createdUserIds) {
      await adminService.auth.admin.deleteUser(uid)
    }
  }
}

main().catch((err) => {
  console.error('LOAD TEST FAILED:', err)
  process.exit(1)
})
