import type { BidValidationResult } from '@/types/auction'
import type { Auction, AuctionMember, AuctionPlayer, AuctionState, Team, TeamSquadEntry } from '@/types/database'

export const ALLOWED_BID_INCREMENTS = [1_000_000, 2_500_000] as const
export type AllowedBidIncrement = (typeof ALLOWED_BID_INCREMENTS)[number]

export function isAllowedBidIncrement(value: number): value is AllowedBidIncrement {
  return value === 1_000_000 || value === 2_500_000
}

export function normalizeAllowedIncrement(value: number | null | undefined): AllowedBidIncrement {
  return value === 2_500_000 ? 2_500_000 : 1_000_000
}

export interface RetentionProgressSummary {
  retentionRequired: boolean
  totalTeamsCount: number
  requiredTeams: Team[]
  completedTeams: Team[]
  pendingTeams: Team[]
  allDone: boolean
}

export function getRetentionProgress(
  auction: Auction,
  teams: Team[] = [],
  members: AuctionMember[] = [],
  squads: TeamSquadEntry[] = []
): RetentionProgressSummary {
  if (!auction.retention_enabled) {
    return {
      retentionRequired: false,
      totalTeamsCount: teams.length,
      requiredTeams: [],
      completedTeams: [],
      pendingTeams: [],
      allDone: true,
    }
  }

  const ownedTeamIds = new Set(
    members
      .filter((m) => m.membership_status === 'active' && m.role === 'team_owner' && m.team_id)
      .map((m) => m.team_id as string)
  )

  const requiredTeams = auction.team_allocation_locked
    ? teams
    : teams.filter((t) => ownedTeamIds.has(t.id))

  const hasRetained = (teamId: string) =>
    squads.some((s) => s.team_id === teamId && s.purchase_type === 'retention')

  const isTeamDone = (team: Team) => Boolean(team.retention_completed) && hasRetained(team.id)

  const completedTeams = requiredTeams.filter(isTeamDone)
  const pendingTeams = requiredTeams.filter((t) => !isTeamDone(t))
  const allDone = ownedTeamIds.size > 0 && requiredTeams.length > 0 && pendingTeams.length === 0

  return {
    retentionRequired: true,
    totalTeamsCount: teams.length,
    requiredTeams,
    completedTeams,
    pendingTeams,
    allDone,
  }
}

export function getNextBidOptions(
  auction: Auction,
  state: AuctionState,
  currentPlayer: AuctionPlayer | null
): number[] {
  if (!currentPlayer?.player) return []
  const basePrice = currentPlayer.player.base_price
  const minInc = normalizeAllowedIncrement(auction.minimum_increment)
  const availableIncrements = ALLOWED_BID_INCREMENTS.filter((inc) => inc >= minInc)

  if (state.highest_bid === null || state.highest_team_id === null) {
    return availableIncrements.map((inc) => basePrice + (inc - minInc))
  }

  return availableIncrements.map((inc) => state.highest_bid! + inc)
}

export function validateClientBidEligibility(params: {
  auction: Auction
  state: AuctionState
  currentPlayer: AuctionPlayer | null
  team: Team | null
  squads: TeamSquadEntry[]
  bidAmount: number
  nowMs: number
}): BidValidationResult {
  const { auction, state, currentPlayer, team, squads, bidAmount, nowMs } = params

  if (!team) {
    return {
      allowed: false,
      reason: 'No team assigned to your account.',
      nextMinimumBid: 0,
      remainingPurse: 0,
      currentSquadSize: 0,
      squadLimit: auction.squad_maximum,
    }
  }

  const teamSquad = squads.filter((s) => s.team_id === team.id)
  const squadLimit = Math.min(team.squad_limit, auction.squad_maximum)
  const basePrice = currentPlayer?.player?.base_price ?? 0
  const minInc = normalizeAllowedIncrement(auction.minimum_increment)
  const isOpening = state.highest_bid === null || state.highest_team_id === null
  const nextMinimumBid = isOpening ? basePrice : (state.highest_bid ?? 0) + minInc

  if (auction.status !== 'live') {
    return {
      allowed: false,
      reason: 'Auction is not live.',
      nextMinimumBid,
      remainingPurse: team.remaining_purse,
      currentSquadSize: teamSquad.length,
      squadLimit,
    }
  }

  if (state.bidding_status !== 'bidding' || !currentPlayer?.player) {
    return {
      allowed: false,
      reason: 'Bidding is not open for a player.',
      nextMinimumBid,
      remainingPurse: team.remaining_purse,
      currentSquadSize: teamSquad.length,
      squadLimit,
    }
  }

  if (state.bid_ends_at && nowMs > new Date(state.bid_ends_at).getTime()) {
    return {
      allowed: false,
      reason: 'Bidding timer has expired.',
      nextMinimumBid,
      remainingPurse: team.remaining_purse,
      currentSquadSize: teamSquad.length,
      squadLimit,
    }
  }

  if (state.highest_team_id === team.id) {
    return {
      allowed: false,
      reason: 'Your team already holds the highest bid.',
      nextMinimumBid,
      remainingPurse: team.remaining_purse,
      currentSquadSize: teamSquad.length,
      squadLimit,
    }
  }

  if (teamSquad.length >= squadLimit) {
    return {
      allowed: false,
      reason: 'Squad capacity reached.',
      nextMinimumBid,
      remainingPurse: team.remaining_purse,
      currentSquadSize: teamSquad.length,
      squadLimit,
    }
  }

  const playerCountry = currentPlayer.player.nationality.trim().toLowerCase()
  const homeCountry = (auction.home_country || 'India').trim().toLowerCase()
  const isOverseas = playerCountry !== homeCountry
  if (isOverseas && auction.overseas_limit !== null) {
    const overseasCount = teamSquad.filter(
      (s) => s.player && s.player.nationality.trim().toLowerCase() !== homeCountry
    ).length
    if (overseasCount >= auction.overseas_limit) {
      return {
        allowed: false,
        reason: `Overseas limit (${auction.overseas_limit}) reached.`,
        nextMinimumBid,
        remainingPurse: team.remaining_purse,
        currentSquadSize: teamSquad.length,
        squadLimit,
      }
    }
  }

  if (bidAmount < nextMinimumBid) {
    return {
      allowed: false,
      reason: 'Bid must meet the minimum increment.',
      nextMinimumBid,
      remainingPurse: team.remaining_purse,
      currentSquadSize: teamSquad.length,
      squadLimit,
    }
  }

  if (!isOpening && state.highest_bid !== null && !isAllowedBidIncrement(bidAmount - state.highest_bid)) {
    return {
      allowed: false,
      reason: 'Bid increment must be ₹10 Lakhs or ₹25 Lakhs.',
      nextMinimumBid,
      remainingPurse: team.remaining_purse,
      currentSquadSize: teamSquad.length,
      squadLimit,
    }
  }

  if (bidAmount > team.remaining_purse) {
    return {
      allowed: false,
      reason: 'Insufficient remaining purse.',
      nextMinimumBid,
      remainingPurse: team.remaining_purse,
      currentSquadSize: teamSquad.length,
      squadLimit,
    }
  }

  // Reserve minimum base price for remaining mandatory slots if squad_minimum > 0
  const remainingMandatory = Math.max(0, auction.squad_minimum - (teamSquad.length + 1))
  const minReserve = remainingMandatory * Math.max(0, auction.min_base_price)
  if (team.remaining_purse - bidAmount < minReserve) {
    return {
      allowed: false,
      reason: `Must retain purse reserve for ${remainingMandatory} mandatory squad slot(s).`,
      nextMinimumBid,
      remainingPurse: team.remaining_purse,
      currentSquadSize: teamSquad.length,
      squadLimit,
    }
  }

  return {
    allowed: true,
    nextMinimumBid,
    remainingPurse: team.remaining_purse,
    currentSquadSize: teamSquad.length,
    squadLimit,
  }
}

export function getCountryBadge(nationality: string): string {
  const n = nationality.trim().toLowerCase()
  const flags: Record<string, string> = {
    india: '🇮🇳',
    australia: '🇦🇺',
    england: '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
    'south africa': '🇿🇦',
    'new zealand': '🇳🇿',
    pakistan: '🇵🇰',
    'sri lanka': '🇱🇰',
    bangladesh: '🇧🇩',
    afghanistan: '🇦🇫',
    'west indies': '🌴',
    ireland: '🇮🇪',
    zimbabwe: '🇿🇼',
    netherlands: '🇳🇱',
    scotland: '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
    nepal: '🇳🇵',
    uae: '🇦🇪',
    usa: '🇺🇸',
  }
  return flags[n] ?? '🏏'
}

export function computeRemainingSeconds(bidEndsAt: string | null, serverTimeOffsetMs: number, nowMs = Date.now()): number {
  if (!bidEndsAt) return 0
  const serverNow = nowMs + serverTimeOffsetMs
  const endMs = new Date(bidEndsAt).getTime()
  return Math.max(0, Math.ceil((endMs - serverNow) / 1000))
}
