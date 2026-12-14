export type AuctionStatus = 'draft' | 'lobby' | 'live' | 'paused' | 'completed' | 'cancelled'
export type AuctionVisibility = 'public' | 'private'
export type MemberRole = 'admin' | 'team_owner' | 'spectator'
export type MembershipStatus = 'active' | 'removed' | 'pending'
export type PlayerRole = 'batter' | 'bowler' | 'all-rounder' | 'wicketkeeper'
export type PlayerActiveStatus = 'active' | 'retired' | 'historical'
export type AuctionPlayerStatus = 'available' | 'nominated' | 'bidding' | 'sold' | 'unsold' | 'withdrawn'
export type BiddingStatus =
  | 'idle'
  | 'nominated'
  | 'bidding'
  | 'paused'
  | 'rtm_offer'
  | 'rtm_counter'
  | 'rtm_match'
  | 'sold'
  | 'unsold'
export type PurchaseType = 'auction' | 'retention' | 'RTM'
export type AuctionEventType =
  | 'PLAYER_NOMINATED'
  | 'BIDDING_STARTED'
  | 'BID_ACCEPTED'
  | 'BID_REJECTED'
  | 'TIMER_EXTENDED'
  | 'AUCTION_PAUSED'
  | 'AUCTION_RESUMED'
  | 'PLAYER_SOLD'
  | 'PLAYER_UNSOLD'
  | 'PLAYER_WITHDRAWN'
  | 'PLAYER_RETAINED'
  | 'PLAYER_UNRETAINED'
  | 'TEAM_RETENTION_COMPLETED'
  | 'RTM_EXERCISED'
  | 'RTM_OFFERED'
  | 'RTM_ACCEPTED'
  | 'RTM_COUNTER_BID'
  | 'RTM_COUNTER_SKIPPED'
  | 'RTM_DECLINED'
  | 'PLAYER_REAUCTIONED'
  | 'AUCTION_UNDONE'
  | 'AUCTION_COMPLETED'

export interface Profile {
  id: string
  display_name: string
  email: string | null
  avatar_url: string | null
  created_at: string
  updated_at: string
}

export interface Auction {
  id: string
  auction_name: string
  tournament_name: string | null
  season: string
  description: string | null
  auction_date: string | null
  host_name: string | null
  created_by: string
  room_code: string
  status: AuctionStatus
  visibility: AuctionVisibility
  currency: string
  max_teams: number
  initial_purse: number
  minimum_increment: number
  min_base_price: number
  max_base_price: number | null
  bid_timer_seconds: number
  timer_extension_seconds: number
  timer_extension_threshold_seconds: number
  squad_minimum: number
  squad_maximum: number
  overseas_limit: number | null
  home_country: string
  retention_enabled: boolean
  max_retained_players: number
  rtm_enabled: boolean
  allow_spectators: boolean
  allow_multiple_owners_per_team: boolean
  team_allocation_locked?: boolean
  created_at: string
  started_at: string | null
  completed_at: string | null
}

export interface Team {
  id: string
  auction_id: string
  team_name: string
  team_code: string
  logo_url: string | null
  theme_color: string
  initial_purse: number
  remaining_purse: number
  squad_limit: number
  retention_completed?: boolean
  created_at: string
}

export interface AuctionMember {
  id: string
  auction_id: string
  user_id: string
  team_id: string | null
  role: MemberRole
  membership_status: MembershipStatus
  is_ready: boolean
  joined_at: string
  last_seen_at: string
  profile?: Profile | null
  team?: Team | null
}

export interface PlayerStats {
  matches?: number | null
  runs?: number | null
  batting_avg?: number | null
  strike_rate?: number | null
  wickets?: number | null
  economy?: number | null
  bowling_avg?: number | null
  highest_score?: string | null
  best_bowling?: string | null
  hundreds?: number | null
  fifties?: number | null
  catches?: number | null
  [key: string]: string | number | boolean | null | undefined
}

export interface Player {
  id: string
  external_player_id: string
  player_name: string
  photo_url: string | null
  nationality: string
  age: number | null
  date_of_birth?: string | null
  player_role: PlayerRole
  batting_style: string | null
  bowling_style: string | null
  player_category: string | null
  base_price: number
  previous_team: string | null
  ipl_debut_year?: number | null
  active_status?: PlayerActiveStatus
  source_url?: string | null
  photo_source_url?: string | null
  photo_attribution?: string | null
  stats_scope?: string | null
  player_statistics: PlayerStats
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface AuctionPlayer {
  id: string
  auction_id: string
  player_id: string
  auction_status: AuctionPlayerStatus
  final_price: number | null
  winning_team_id: string | null
  nomination_order: number | null
  nominated_at: string | null
  completed_at: string | null
  player?: Player
  winning_team?: Team | null
}

export interface Bid {
  id: string
  auction_id: string
  auction_player_id: string
  team_id: string
  bidder_user_id: string
  bid_amount: number
  bid_sequence: number
  created_at: string
  team?: Team | null
}

export interface AuctionState {
  auction_id: string
  current_player_id: string | null
  current_auction_player_id: string | null
  highest_bid: number | null
  highest_team_id: string | null
  highest_bidder_user_id: string | null
  bidding_status: BiddingStatus
  bid_started_at: string | null
  bid_ends_at: string | null
  rtm_team_id?: string | null
  rtm_initial_bid?: number | null
  state_version: number
  updated_at: string
}

export interface TeamSquadEntry {
  id: string
  auction_id: string
  team_id: string
  player_id: string
  auction_player_id: string
  purchase_price: number
  purchase_type: PurchaseType
  purchased_at: string
  player?: Player
  team?: Team
}

export interface AuctionEvent {
  id: string
  auction_id: string
  event_type: AuctionEventType
  actor_user_id: string | null
  team_id: string | null
  player_id: string | null
  event_payload: Record<string, unknown>
  sequence_number: number
  created_at: string
}

export interface AuditLog {
  id: string
  auction_id: string | null
  actor_user_id: string | null
  action: string
  severity: 'info' | 'warning' | 'security'
  details: Record<string, unknown>
  created_at: string
}
