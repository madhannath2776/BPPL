import type {
  Auction,
  AuctionEvent,
  AuctionMember,
  AuctionPlayer,
  AuctionState,
  Bid,
  PlayerActiveStatus,
  PlayerStats,
  Team,
  TeamSquadEntry,
} from './database'

export type ConnectionStatus = 'connected' | 'reconnecting' | 'disconnected'

export interface PresenceParticipant {
  user_id: string
  display_name: string
  role: string
  team_id: string | null
  online_at: string
}

export interface LiveAuctionSnapshot {
  auction: Auction
  state: AuctionState
  teams: Team[]
  members: AuctionMember[]
  auctionPlayers: AuctionPlayer[]
  squads: TeamSquadEntry[]
  recentBids: Bid[]
  recentEvents: AuctionEvent[]
  serverTimeOffsetMs: number
}

export interface BidValidationResult {
  allowed: boolean
  reason?: string
  nextMinimumBid: number
  remainingPurse: number
  currentSquadSize: number
  squadLimit: number
}

export interface CsvMapping {
  external_player_id: string
  player_name: string
  nationality: string
  age: string
  player_role: string
  batting_style: string
  bowling_style: string
  player_category: string
  base_price: string
  previous_team: string
  photo_url: string
  matches: string
  runs: string
  wickets: string
  strike_rate: string
  economy: string
}

export interface CsvParsedRow {
  rowIndex: number
  valid: boolean
  errors: string[]
  isDuplicate: boolean
  data: {
    external_player_id: string
    player_name: string
    nationality: string
    age: number | null
    date_of_birth?: string | null
    player_role: 'batter' | 'bowler' | 'all-rounder' | 'wicketkeeper'
    batting_style: string | null
    bowling_style: string | null
    player_category: string | null
    base_price: number
    previous_team: string | null
    ipl_debut_year?: number | null
    active_status?: PlayerActiveStatus
    source_url?: string | null
    photo_url: string | null
    photo_source_url?: string | null
    photo_attribution?: string | null
    stats_scope?: string | null
    player_statistics: PlayerStats
  }
}

export interface PlayerValidationSummary {
  totalPlayers: number
  uniquePlayerIds: number
  duplicateCount: number
  withVerifiedPhoto: number
  avatarFallbackCount: number
  photoCoveragePercent: number
  activeCount: number
  retiredHistoricalCount: number
  missingFieldCounts: Record<string, number>
}
