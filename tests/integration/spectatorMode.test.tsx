import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LoadingProvider } from '@/contexts/LoadingContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { JoinAuctionPage } from '@/pages/JoinAuctionPage'
import { LiveAuctionPage } from '@/pages/room/LiveAuctionPage'

const mockJoinAuctionByCode = vi.fn()
const mockResync = vi.fn().mockResolvedValue(undefined)
const mockUseAuctionRoom = vi.fn()

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-spec', email: 'spec@btpl.app' },
    profile: { id: 'u-spec', display_name: 'Viewer' },
  }),
}))

vi.mock('@/services/auctionService', () => ({
  joinAuctionByCode: (...args: unknown[]) => mockJoinAuctionByCode(...args),
  resolveExpiredRound: vi.fn().mockResolvedValue({ resolved: false }),
}))

vi.mock('@/pages/room/AuctionRoomShell', () => ({
  useAuctionRoom: () => mockUseAuctionRoom(),
}))

describe('Spectator Mode Join & Live Bid Watch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('auto-selects spectator mode from ?spectator=1 link and routes directly to live auction', async () => {
    mockJoinAuctionByCode.mockResolvedValueOnce({
      auction_id: 'a-live',
      room_code: 'SPEC27',
      role: 'spectator',
      team_id: null,
      status: 'live',
    })

    render(
      <MemoryRouter initialEntries={['/join?code=SPEC27&spectator=1']}>
        <LoadingProvider>
          <ToastProvider>
            <Routes>
              <Route path="/join" element={<JoinAuctionPage />} />
              <Route path="/auctions/:auctionId/live" element={<div>LIVE ARENA DEST</div>} />
            </Routes>
          </ToastProvider>
        </LoadingProvider>
      </MemoryRouter>
    )

    const submitBtn = screen.getByRole('button', { name: /Watch Auction as Spectator/i })
    fireEvent.click(submitBtn)

    await waitFor(() => {
      expect(mockJoinAuctionByCode).toHaveBeenCalledWith('SPEC27', true)
      expect(screen.getByText('LIVE ARENA DEST')).toBeInTheDocument()
    })
  })

  it('renders read-only live bid feed and hides bidding/admin buttons for spectators', () => {
    const cskTeam = {
      id: 't-csk',
      auction_id: 'a1',
      team_name: 'Chennai Super Kings',
      team_code: 'CSK',
      logo_url: null,
      theme_color: '#F59E0B',
      initial_purse: 1200000000,
      remaining_purse: 1180000000,
      squad_limit: 25,
      created_at: '',
    }

    mockUseAuctionRoom.mockReturnValue({
      snapshot: {
        auction: {
          id: 'a1',
          auction_name: 'BTPL 2027',
          tournament_name: 'BPPL',
          season: '2027',
          description: null,
          auction_date: null,
          host_name: 'Admin',
          created_by: 'u-admin',
          room_code: 'SPEC27',
          status: 'live',
          visibility: 'public',
          currency: 'INR',
          max_teams: 15,
          initial_purse: 1200000000,
          minimum_increment: 1000000,
          min_base_price: 2000000,
          max_base_price: null,
          bid_timer_seconds: 30,
          timer_extension_seconds: 10,
          timer_extension_threshold_seconds: 5,
          squad_minimum: 0,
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
          completed_at: null,
        },
        state: {
          auction_id: 'a1',
          current_player_id: 'p1',
          current_auction_player_id: 'ap1',
          highest_bid: 30000000,
          highest_team_id: 't-csk',
          highest_bidder_user_id: 'u-csk',
          bidding_status: 'bidding',
          bid_started_at: new Date().toISOString(),
          bid_ends_at: new Date(Date.now() + 20000).toISOString(),
          state_version: 3,
          updated_at: new Date().toISOString(),
        },
        teams: [cskTeam],
        members: [
          {
            id: 'm-spec',
            auction_id: 'a1',
            user_id: 'u-spec',
            team_id: null,
            role: 'spectator',
            membership_status: 'active',
            is_ready: false,
            joined_at: '',
            last_seen_at: '',
          },
        ],
        auctionPlayers: [
          {
            id: 'ap1',
            auction_id: 'a1',
            player_id: 'p1',
            auction_status: 'bidding',
            final_price: null,
            winning_team_id: null,
            nomination_order: 1,
            nominated_at: null,
            completed_at: null,
            player: {
              id: 'p1',
              external_player_id: 'IPL001',
              player_name: 'Virat Kohli',
              photo_url: null,
              nationality: 'India',
              age: 38,
              player_role: 'batter',
              batting_style: 'Right hand Bat',
              bowling_style: null,
              player_category: 'Marquee',
              base_price: 20000000,
              previous_team: 'Royal Challengers Bengaluru',
              player_statistics: {},
              created_by: null,
              created_at: '',
              updated_at: '',
            },
          },
        ],
        squads: [],
        recentBids: [
          {
            id: 'b1',
            auction_id: 'a1',
            auction_player_id: 'ap1',
            team_id: 't-csk',
            bidder_user_id: 'u-csk',
            bid_amount: 30000000,
            bid_sequence: 1,
            created_at: new Date().toISOString(),
            team: cskTeam,
          },
        ],
        recentEvents: [],
        serverTimeOffsetMs: 0,
      },
      remainingSeconds: 18,
      myRole: 'spectator',
      myTeam: null,
      isAdmin: false,
      resync: mockResync,
    })

    render(
      <MemoryRouter>
        <LoadingProvider>
          <ToastProvider>
            <LiveAuctionPage />
          </ToastProvider>
        </LoadingProvider>
      </MemoryRouter>
    )

    expect(screen.getByText(/SPECTATOR MODE · WATCHING LIVE BID/i)).toBeInTheDocument()
    expect(screen.getByText(/1 watching · Read-Only/i)).toBeInTheDocument()
    expect(screen.getByText(/Latest Bids on Virat Kohli/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Place Bid/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Confirm SOLD/i })).not.toBeInTheDocument()
  })
})
