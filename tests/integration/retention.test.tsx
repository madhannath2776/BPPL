import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ToastProvider } from '@/contexts/ToastContext'
import { RetentionRtmPage } from '@/pages/room/RetentionRtmPage'

const mockRetainPlayer = vi.fn().mockResolvedValue(undefined)
const mockUnretainPlayer = vi.fn().mockResolvedValue(undefined)
const mockResync = vi.fn().mockResolvedValue(undefined)
const mockUseAuctionRoom = vi.fn()

vi.mock('@/services/auctionService', () => ({
  retainPlayer: (...args: unknown[]) => mockRetainPlayer(...args),
  unretainPlayer: (...args: unknown[]) => mockUnretainPlayer(...args),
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
  initial_purse: 100000000,
  remaining_purse: 98000000,
  squad_limit: 25,
  created_at: '',
}

const cskTeam = {
  id: 't-csk',
  auction_id: 'a1',
  team_name: 'Chennai Super Kings',
  team_code: 'CSK',
  logo_url: null,
  theme_color: '#F59E0B',
  initial_purse: 100000000,
  remaining_purse: 95000000,
  squad_limit: 25,
  created_at: '',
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
    status: 'completed' as const,
    visibility: 'private' as const,
    currency: 'INR',
    max_teams: 15,
    initial_purse: 100000000,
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
  teams: [miTeam, cskTeam],
  squads: [
    {
      id: 'sq-1',
      auction_id: 'a1',
      team_id: 't-mi',
      player_id: 'p-1',
      auction_player_id: 'ap-1',
      purchase_price: 2000000,
      purchase_type: 'auction' as const,
      purchased_at: '',
      team: miTeam,
      player: {
        id: 'p-1',
        external_player_id: 'BTPL001',
        player_name: 'Rohit Sharma',
        photo_url: null,
        nationality: 'India',
        age: 39,
        player_role: 'batter' as const,
        batting_style: 'Right-hand bat',
        bowling_style: null,
        player_category: 'Marquee',
        base_price: 2000000,
        previous_team: 'Mumbai Indians',
        player_statistics: {},
        created_by: null,
        created_at: '',
        updated_at: '',
      },
    },
    {
      id: 'sq-2',
      auction_id: 'a1',
      team_id: 't-csk',
      player_id: 'p-2',
      auction_player_id: 'ap-2',
      purchase_price: 5000000,
      purchase_type: 'auction' as const,
      purchased_at: '',
      team: cskTeam,
      player: {
        id: 'p-2',
        external_player_id: 'BTPL002',
        player_name: 'Ravindra Jadeja',
        photo_url: null,
        nationality: 'India',
        age: 37,
        player_role: 'all-rounder' as const,
        batting_style: 'Left-hand bat',
        bowling_style: 'Left-arm orthodox',
        player_category: 'Marquee',
        base_price: 2000000,
        previous_team: 'Chennai Super Kings',
        player_statistics: {},
        created_by: null,
        created_at: '',
        updated_at: '',
      },
    },
  ],
}

describe('Direct Team Retention UI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('allows a team owner after auction completion to retain only their own sold players at the same price', async () => {
    mockUseAuctionRoom.mockReturnValue({
      snapshot: baseSnapshot,
      myRole: 'team_owner',
      myTeam: miTeam,
      isAdmin: false,
      resync: mockResync,
    })

    render(
      <ToastProvider>
        <RetentionRtmPage />
      </ToastProvider>
    )

    expect(screen.getByText('Mumbai Indians · Direct Team Retention')).toBeInTheDocument()
    expect(screen.getAllByText('Rohit Sharma').length).toBeGreaterThan(0)
    expect(screen.queryByText('Ravindra Jadeja')).not.toBeInTheDocument()

    const retainBtn = screen.getByRole('button', { name: /Retain at ₹20 L/i })
    expect(retainBtn).toBeEnabled()
    fireEvent.click(retainBtn)

    await waitFor(() => {
      expect(mockRetainPlayer).toHaveBeenCalledWith('a1', 'ap-1')
      expect(mockResync).toHaveBeenCalled()
    })
  })

  it('locks team retention actions until the auction has ended', () => {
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
      <ToastProvider>
        <RetentionRtmPage />
      </ToastProvider>
    )

    expect(screen.getByText(/Direct team retention opens after the auction ends/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Retain at ₹20 L/i })).toBeDisabled()
  })

  it('shows read-only overview to admin with no admin retention or RTM controls', () => {
    mockUseAuctionRoom.mockReturnValue({
      snapshot: baseSnapshot,
      myRole: 'admin',
      myTeam: null,
      isAdmin: true,
      resync: mockResync,
    })

    render(
      <ToastProvider>
        <RetentionRtmPage />
      </ToastProvider>
    )

    expect(screen.getByText(/Retention is controlled directly by each Team Owner, not by the Admin/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Confirm Retention/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Exercise RTM/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Retain at/i })).not.toBeInTheDocument()
  })
})
