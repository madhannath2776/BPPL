import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoadingProvider } from '@/contexts/LoadingContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { RetentionRtmPage } from '@/pages/room/RetentionRtmPage'

const mockRetainPlayer = vi.fn().mockResolvedValue(undefined)
const mockUnretainPlayer = vi.fn().mockResolvedValue(undefined)
const mockConfirmTeamRetention = vi.fn().mockResolvedValue({
  team: { id: 't-mi', retention_completed: true },
  auction_started: true,
  completed_teams: 1,
  required_teams: 1,
})
const mockResync = vi.fn().mockResolvedValue(undefined)
const mockUseAuctionRoom = vi.fn()

vi.mock('@/services/auctionService', () => ({
  retainPlayer: (...args: unknown[]) => mockRetainPlayer(...args),
  unretainPlayer: (...args: unknown[]) => mockUnretainPlayer(...args),
  confirmTeamRetention: (...args: unknown[]) => mockConfirmTeamRetention(...args),
}))

vi.mock('@/pages/room/AuctionRoomShell', () => ({
  useAuctionRoom: () => mockUseAuctionRoom(),
}))

const miTeam = {
  id: 't-mi',
  auction_id: 'a1',
  team_name: 'Mumbai Indians',
  team_code: 'MI',
  logo_url: null,
  theme_color: '#2563EB',
  initial_purse: 1200000000,
  remaining_purse: 1200000000,
  squad_limit: 25,
  created_at: '',
}

const availablePlayer = {
  id: 'ap-1',
  auction_id: 'a1',
  player_id: 'p-1',
  auction_status: 'available' as const,
  final_price: null,
  winning_team_id: null,
  nomination_order: null,
  nominated_at: null,
  completed_at: null,
  player: {
    id: 'p-1',
    external_player_id: 'TATA2027-008',
    player_name: 'Ben Stokes',
    photo_url: null,
    nationality: 'England',
    age: 35,
    player_role: 'all-rounder' as const,
    batting_style: 'Left-hand bat',
    bowling_style: 'RIGHT ARM Medium Fast',
    player_category: 'Capped (AL1)',
    base_price: 20000000,
    previous_team: null,
    player_statistics: {},
    created_by: null,
    created_at: '',
    updated_at: '',
  },
}

const baseSnapshot = {
  auction: {
    id: 'a1',
    auction_name: 'BTPL Mega',
    tournament_name: 'BPPL',
    season: '2026',
    description: null,
    auction_date: null,
    host_name: 'Host',
    created_by: 'u-admin',
    room_code: 'ROOM1',
    status: 'lobby' as const,
    visibility: 'private' as const,
    currency: 'INR',
    max_teams: 15,
    initial_purse: 1200000000,
    minimum_increment: 500000,
    min_base_price: 500000,
    max_base_price: null,
    bid_timer_seconds: 30,
    timer_extension_seconds: 10,
    timer_extension_threshold_seconds: 5,
    squad_minimum: 11,
    squad_maximum: 25,
    overseas_limit: 8,
    home_country: 'India',
    retention_enabled: true,
    max_retained_players: 4,
    rtm_enabled: false,
    allow_spectators: true,
    allow_multiple_owners_per_team: false,
    created_at: '',
    started_at: '',
    completed_at: '',
  },
  teams: [miTeam],
  auctionPlayers: [availablePlayer],
  squads: [],
}

describe('Pre-Auction Direct Team Retention UI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('allows a team owner in lobby before auction starts to retain an available player at base or custom price', async () => {
    mockUseAuctionRoom.mockReturnValue({
      snapshot: baseSnapshot,
      myRole: 'team_owner',
      myTeam: miTeam,
      isAdmin: false,
      resync: mockResync,
    })

    render(
      <LoadingProvider>
        <ToastProvider>
          <RetentionRtmPage />
        </ToastProvider>
      </LoadingProvider>
    )

    expect(screen.getByText('Mumbai Indians · Pre-Auction Direct Retention')).toBeInTheDocument()
    const priceInput = screen.getByLabelText('Retention Price') as HTMLInputElement
    fireEvent.change(priceInput, { target: { value: '50000000' } })

    const retainBtn = screen.getByRole('button', { name: /Retain for ₹5 Cr/i })
    fireEvent.click(retainBtn)

    await waitFor(() => {
      expect(mockRetainPlayer).toHaveBeenCalledWith('a1', 'ap-1', 50000000)
      expect(mockResync).toHaveBeenCalled()
    })
  })

  it('locks pre-auction retention once the auction goes live', () => {
    mockUseAuctionRoom.mockReturnValue({
      snapshot: {
        ...baseSnapshot,
        auction: { ...baseSnapshot.auction, status: 'live' },
      },
      myRole: 'team_owner',
      myTeam: miTeam,
      isAdmin: false,
      resync: mockResync,
    })

    render(
      <LoadingProvider>
        <ToastProvider>
          <RetentionRtmPage />
        </ToastProvider>
      </LoadingProvider>
    )

    expect(screen.getByText(/Pre-auction retention is closed now/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Retain for/i })).not.toBeInTheDocument()
  })

  it('shows read-only overview to admin with no admin retention controls', () => {
    mockUseAuctionRoom.mockReturnValue({
      snapshot: baseSnapshot,
      myRole: 'admin',
      myTeam: null,
      isAdmin: true,
      resync: mockResync,
    })

    render(
      <LoadingProvider>
        <ToastProvider>
          <RetentionRtmPage />
        </ToastProvider>
      </LoadingProvider>
    )

    expect(screen.getByText(/Retention happens at the start of the auction/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Retain for/i })).not.toBeInTheDocument()
  })

  it('allows a team owner to confirm & finish retention once at least one player is retained', async () => {
    mockUseAuctionRoom.mockReturnValue({
      snapshot: {
        ...baseSnapshot,
        members: [
          {
            id: 'm-1',
            auction_id: 'a1',
            user_id: 'u-mi',
            team_id: 't-mi',
            role: 'team_owner',
            membership_status: 'active',
            is_ready: true,
            joined_at: '',
            last_seen_at: '',
          },
        ],
        squads: [
          {
            id: 'sq-1',
            auction_id: 'a1',
            team_id: 't-mi',
            player_id: 'p-1',
            auction_player_id: 'ap-1',
            purchase_price: 20000000,
            purchase_type: 'retention',
            purchased_at: '',
            player: availablePlayer.player,
          },
        ],
      },
      myRole: 'team_owner',
      myTeam: miTeam,
      isAdmin: false,
      resync: mockResync,
    })

    render(
      <LoadingProvider>
        <ToastProvider>
          <RetentionRtmPage />
        </ToastProvider>
      </LoadingProvider>
    )

    const confirmBtn = screen.getByRole('button', { name: /Confirm & Finish Retention/i })
    expect(confirmBtn).toBeEnabled()
    fireEvent.click(confirmBtn)

    await waitFor(() => {
      expect(mockConfirmTeamRetention).toHaveBeenCalledWith('a1')
      expect(mockResync).toHaveBeenCalled()
    })
  })
})
