import { describe, expect, it } from 'vitest'
import {
  ALLOWED_BID_INCREMENTS,
  computeRemainingSeconds,
  getNextBidOptions,
  getRetentionProgress,
  validateClientBidEligibility,
} from '@/utils/auctionRules'
import type {
  Auction,
  AuctionMember,
  AuctionPlayer,
  AuctionState,
  Player,
  Team,
  TeamSquadEntry,
} from '@/types/database'

const baseAuction: Auction = {
  id: 'auc-1',
  auction_name: 'BTPL Test',
  tournament_name: 'BTPL',
  season: '2026',
  description: null,
  auction_date: null,
  host_name: 'Admin',
  created_by: 'admin-1',
  room_code: 'TEST01',
  status: 'live',
  visibility: 'private',
  currency: 'INR',
  max_teams: 8,
  initial_purse: 10000000,
  minimum_increment: 1000000,
  min_base_price: 200000,
  max_base_price: null,
  bid_timer_seconds: 30,
  timer_extension_seconds: 10,
  timer_extension_threshold_seconds: 5,
  squad_minimum: 2,
  squad_maximum: 5,
  overseas_limit: 1,
  home_country: 'India',
  retention_enabled: true,
  max_retained_players: 2,
  rtm_enabled: true,
  allow_spectators: true,
  allow_multiple_owners_per_team: false,
  created_at: '',
  started_at: null,
  completed_at: null,
}

const overseasPlayer: Player = {
  id: 'p-1',
  external_player_id: 'OS1',
  player_name: 'Liam Striker',
  photo_url: null,
  nationality: 'Australia',
  age: 27,
  player_role: 'all-rounder',
  batting_style: null,
  bowling_style: null,
  player_category: 'Marquee',
  base_price: 1000000,
  previous_team: null,
  player_statistics: {},
  created_by: null,
  created_at: '',
  updated_at: '',
}

const currentAp: AuctionPlayer = {
  id: 'ap-1',
  auction_id: 'auc-1',
  player_id: 'p-1',
  auction_status: 'bidding',
  final_price: null,
  winning_team_id: null,
  nomination_order: 1,
  nominated_at: null,
  completed_at: null,
  player: overseasPlayer,
}

const teamA: Team = {
  id: 'team-a',
  auction_id: 'auc-1',
  team_name: 'Alpha',
  team_code: 'ALP',
  logo_url: null,
  theme_color: '#F59E0B',
  initial_purse: 10000000,
  remaining_purse: 5000000,
  squad_limit: 5,
  created_at: '',
}

describe('Auction Rules & Synchronized Countdown', () => {
  it('computes opening bid from base price and increments thereafter', () => {
    const idleState: AuctionState = {
      auction_id: 'auc-1',
      current_player_id: 'p-1',
      current_auction_player_id: 'ap-1',
      highest_bid: null,
      highest_team_id: null,
      highest_bidder_user_id: null,
      bidding_status: 'bidding',
      bid_started_at: null,
      bid_ends_at: new Date(Date.now() + 20000).toISOString(),
      state_version: 2,
      updated_at: '',
    }

    expect(getNextBidOptions(baseAuction, idleState, currentAp)).toEqual([1000000, 2500000])

    const activeState: AuctionState = {
      ...idleState,
      highest_bid: 2000000,
      highest_team_id: 'team-b',
    }
    expect(getNextBidOptions(baseAuction, activeState, currentAp)).toEqual([3000000, 4500000])
    expect([...ALLOWED_BID_INCREMENTS]).toEqual([1000000, 2500000])
  })

  it('rejects self-outbid, expired timer, insufficient purse, and overseas limit', () => {
    const now = 1_700_000_000_000
    const activeState: AuctionState = {
      auction_id: 'auc-1',
      current_player_id: 'p-1',
      current_auction_player_id: 'ap-1',
      highest_bid: 2000000,
      highest_team_id: 'team-b',
      highest_bidder_user_id: 'u-b',
      bidding_status: 'bidding',
      bid_started_at: null,
      bid_ends_at: new Date(now + 15000).toISOString(),
      state_version: 3,
      updated_at: '',
    }

    // Valid bid (+₹10L and +₹25L)
    expect(
      validateClientBidEligibility({
        auction: baseAuction,
        state: activeState,
        currentPlayer: currentAp,
        team: teamA,
        squads: [],
        bidAmount: 3000000,
        nowMs: now,
      }).allowed
    ).toBe(true)

    expect(
      validateClientBidEligibility({
        auction: baseAuction,
        state: activeState,
        currentPlayer: currentAp,
        team: teamA,
        squads: [],
        bidAmount: 4500000,
        nowMs: now,
      }).allowed
    ).toBe(true)

    // Invalid increment (not ₹10L or ₹25L)
    expect(
      validateClientBidEligibility({
        auction: baseAuction,
        state: activeState,
        currentPlayer: currentAp,
        team: teamA,
        squads: [],
        bidAmount: 2500000,
        nowMs: now,
      }).allowed
    ).toBe(false)

    // Expired timer
    expect(
      validateClientBidEligibility({
        auction: baseAuction,
        state: { ...activeState, bid_ends_at: new Date(now - 1000).toISOString() },
        currentPlayer: currentAp,
        team: teamA,
        squads: [],
        bidAmount: 3000000,
        nowMs: now,
      }).allowed
    ).toBe(false)

    // Already highest bidder
    expect(
      validateClientBidEligibility({
        auction: baseAuction,
        state: { ...activeState, highest_team_id: 'team-a' },
        currentPlayer: currentAp,
        team: teamA,
        squads: [],
        bidAmount: 3000000,
        nowMs: now,
      }).allowed
    ).toBe(false)

    // Overseas limit reached
    const existingOverseasSquad: TeamSquadEntry[] = [
      {
        id: 'sq-1',
        auction_id: 'auc-1',
        team_id: 'team-a',
        player_id: 'p-os',
        auction_player_id: 'ap-os',
        purchase_price: 1000000,
        purchase_type: 'auction',
        purchased_at: '',
        player: { ...overseasPlayer, id: 'p-os' },
      },
    ]
    const osCheck = validateClientBidEligibility({
      auction: baseAuction,
      state: activeState,
      currentPlayer: currentAp,
      team: teamA,
      squads: existingOverseasSquad,
      bidAmount: 3000000,
      nowMs: now,
    })
    expect(osCheck.allowed).toBe(false)
    expect(osCheck.reason).toContain('Overseas limit')
  })

  it('computes synchronized remaining seconds using server offset', () => {
    const now = 1_700_000_000_000
    const endsAt = new Date(now + 12_000).toISOString()
    expect(computeRemainingSeconds(endsAt, 0, now)).toBe(12)
    expect(computeRemainingSeconds(endsAt, 5_000, now)).toBe(7)
    expect(computeRemainingSeconds(endsAt, 15_000, now)).toBe(0)
  })

  it('requires every participating team to retain and confirm before auction starts', () => {
    const teamB: Team = { ...teamA, id: 'team-b', team_name: 'Beta', team_code: 'BET', retention_completed: false }
    const members: AuctionMember[] = [
      {
        id: 'm-a',
        auction_id: 'auc-1',
        user_id: 'u-a',
        team_id: 'team-a',
        role: 'team_owner',
        membership_status: 'active',
        is_ready: true,
        joined_at: '',
        last_seen_at: '',
      },
      {
        id: 'm-b',
        auction_id: 'auc-1',
        user_id: 'u-b',
        team_id: 'team-b',
        role: 'team_owner',
        membership_status: 'active',
        is_ready: true,
        joined_at: '',
        last_seen_at: '',
      },
    ]
    const squads: TeamSquadEntry[] = [
      {
        id: 'sq-a',
        auction_id: 'auc-1',
        team_id: 'team-a',
        player_id: 'p-1',
        auction_player_id: 'ap-1',
        purchase_price: 2000000,
        purchase_type: 'retention',
        purchased_at: '',
      },
    ]

    const incomplete = getRetentionProgress(
      baseAuction,
      [{ ...teamA, retention_completed: true }, teamB],
      members,
      squads
    )
    expect(incomplete.allDone).toBe(false)
    expect(incomplete.pendingTeams.map((t) => t.id)).toEqual(['team-b'])

    const complete = getRetentionProgress(
      baseAuction,
      [{ ...teamA, retention_completed: true }, { ...teamB, retention_completed: true }],
      members,
      [
        ...squads,
        {
          id: 'sq-b',
          auction_id: 'auc-1',
          team_id: 'team-b',
          player_id: 'p-2',
          auction_player_id: 'ap-2',
          purchase_price: 2000000,
          purchase_type: 'retention',
          purchased_at: '',
        },
      ]
    )
    expect(complete.allDone).toBe(true)
    expect(complete.completedTeams.length).toBe(2)
  })
})
