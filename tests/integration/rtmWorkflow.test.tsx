import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoadingProvider } from '@/contexts/LoadingContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { LiveAuctionPage } from '@/pages/room/LiveAuctionPage'

const mockPlaceBid = vi.fn()
const mockApplyLiveUpdate = vi.fn()
const mockRefreshLiveDelta = vi.fn().mockResolvedValue(undefined)
const mockResync = vi.fn().mockResolvedValue(undefined)
const mockUseAuctionRoom = vi.fn()

vi.mock('@/services/auctionService', () => ({
  placeBid: (...args: unknown[]) => mockPlaceBid(...args),
  completeAuction: vi.fn(),
  confirmSold: vi.fn(),
  confirmUnsold: vi.fn(),
  nominatePlayer: vi.fn(),
  nominateRandomPlayer: vi.fn(),
  pauseAuction: vi.fn(),
  resolveExpiredRound: vi.fn().mockResolvedValue({ resolved: false }),
  resumeAuction: vi.fn(),
  startBidding: vi.fn(),
  undoLastAction: vi.fn(),
}))

vi.mock('@/pages/room/AuctionRoomShell', () => ({
  useAuctionRoom: () => mockUseAuctionRoom(),
}))

const cskTeam = {
  id: 't-csk',
  auction_id: 'a1',
  team_name: 'Chennai Super Kings',
  team_code: 'CSK',
  logo_url: null,
  theme_color: '#F59E0B',
  initial_purse: 1200000000,
  remaining_purse: 1200000000,
  squad_limit: 25,
  created_at: '',
}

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

const basePlayer = {
  id: 'p1',
  external_player_id: 'IPL2027-015',
  player_name: 'Ruturaj Gaikwad',
  photo_url: null,
  nationality: 'India',
  age: 29,
  player_role: 'batter' as const,
  batting_style: 'Right-hand bat',
  bowling_style: null,
  player_category: 'Marquee',
  base_price: 20000000,
  previous_team: 'Chennai Super Kings',
  active_status: 'active' as const,
  player_statistics: {},
  created_by: null,
  created_at: '',
  updated_at: '',
}

describe('LiveAuctionPage Direct Bidding (No Live RTM, Always-Enabled 10L & Fast State Patch)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not render Right To Match UI in live auction, enables +₹10L even if room min is 25L, and applies bid without full resync', async () => {
    const nextState = {
      auction_id: 'a1',
      current_player_id: 'p1',
      current_auction_player_id: 'ap1',
      highest_bid: 101000000,
      highest_team_id: 't-mi',
      highest_bidder_user_id: 'u-mi',
      bidding_status: 'bidding' as const,
      bid_started_at: new Date().toISOString(),
      bid_ends_at: new Date(Date.now() + 25000).toISOString(),
      state_version: 6,
      updated_at: new Date().toISOString(),
    }
    const nextBid = {
      id: 'b-new',
      auction_id: 'a1',
      auction_player_id: 'ap1',
      team_id: 't-mi',
      bidder_user_id: 'u-mi',
      bid_amount: 101000000,
      bid_sequence: 2,
      created_at: new Date().toISOString(),
    }
    mockPlaceBid.mockResolvedValueOnce({ bid: nextBid, state: nextState, timer_extended: false })

    mockUseAuctionRoom.mockReturnValue({
      snapshot: {
        auction: {
          id: 'a1',
          auction_name: 'TATA IPL 2027',
          tournament_name: 'BPPL',
          season: '2027',
          description: null,
          auction_date: null,
          host_name: 'Admin',
          created_by: 'u-admin',
          room_code: 'ROOM27',
          status: 'live',
          visibility: 'private',
          currency: 'INR',
          max_teams: 15,
          initial_purse: 1200000000,
          minimum_increment: 2500000,
          min_base_price: 3000000,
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
          highest_bid: 100000000,
          highest_team_id: 't-csk',
          highest_bidder_user_id: 'u-csk',
          bidding_status: 'bidding',
          bid_started_at: new Date().toISOString(),
          bid_ends_at: new Date(Date.now() + 25000).toISOString(),
          state_version: 5,
          updated_at: new Date().toISOString(),
        },
        teams: [cskTeam, miTeam],
        members: [],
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
            player: basePlayer,
          },
        ],
        recentBids: [],
        recentEvents: [],
        squads: [],
        serverTimeOffsetMs: 0,
      },
      remainingSeconds: 20,
      myRole: 'team_owner',
      myTeam: miTeam,
      isAdmin: false,
      applyLiveUpdate: mockApplyLiveUpdate,
      refreshLiveDelta: mockRefreshLiveDelta,
      resync: mockResync,
      connectionStatus: 'connected',
      presenceUsers: [],
      shuffledAllocations: [],
      shuffledAtVersion: 0,
    })

    render(
      <LoadingProvider>
        <ToastProvider>
          <LiveAuctionPage />
        </ToastProvider>
      </LoadingProvider>
    )

    // No Right To Match option in live auction
    expect(screen.queryByText(/RIGHT TO MATCH \(RTM\)/i)).not.toBeInTheDocument()

    // +₹10 Lakhs is enabled even if minimum_increment is 25L
    const inc10L = screen.getByRole('button', { name: '+₹10 Lakhs' })
    const inc25L = screen.getByRole('button', { name: '+₹25 Lakhs' })
    expect(inc10L).toBeEnabled()
    expect(inc25L).toBeEnabled()

    const bidBtn = screen.getByRole('button', { name: /Place Bid.*₹10\.10 Cr/i })
    expect(bidBtn).toBeEnabled()
    fireEvent.click(bidBtn)

    await waitFor(() => {
      expect(mockPlaceBid).toHaveBeenCalledWith('a1', 'ap1', 101000000)
      expect(mockApplyLiveUpdate).toHaveBeenCalledWith(nextState, nextBid)
      expect(mockResync).not.toHaveBeenCalled()
    })
  })
})
