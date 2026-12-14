import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoadingProvider } from '@/contexts/LoadingContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { LiveAuctionPage } from '@/pages/room/LiveAuctionPage'
import { soundFx } from '@/utils/audio'

const mockPlaceBid = vi.fn().mockResolvedValue({ timer_extended: false })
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
  respondRtmOffer: vi.fn(),
  submitRtmCounterBid: vi.fn(),
  finalizeRtmMatch: vi.fn(),
}))

vi.mock('@/pages/room/AuctionRoomShell', () => ({
  useAuctionRoom: () => mockUseAuctionRoom(),
}))

describe('LiveAuctionPage Custom Minimum Bid Increment & Personal Max Limit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lets a team owner customize their bid increment (>= min) and enforce a personal max bid limit', async () => {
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
          minimum_increment: 1000000,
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
          highest_bid: 20000000,
          highest_team_id: 't-csk',
          highest_bidder_user_id: 'u-csk',
          bidding_status: 'bidding',
          bid_started_at: new Date().toISOString(),
          bid_ends_at: new Date(Date.now() + 25000).toISOString(),
          state_version: 2,
          updated_at: new Date().toISOString(),
        },
        teams: [miTeam, cskTeam],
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
            player: {
              id: 'p1',
              external_player_id: 'TATA2027-008',
              player_name: 'Ben Stokes',
              photo_url: null,
              nationality: 'England',
              age: 35,
              player_role: 'all-rounder',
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
          },
        ],
        squads: [],
        recentBids: [],
        recentEvents: [],
        serverTimeOffsetMs: 0,
      },
      remainingSeconds: 20,
      myRole: 'team_owner',
      myTeam: miTeam,
      isAdmin: false,
      resync: mockResync,
    })

    render(
      <LoadingProvider>
        <ToastProvider>
          <LiveAuctionPage />
        </ToastProvider>
      </LoadingProvider>
    )

    // Only ₹10 L and ₹25 L increment options exist (no free number input)
    expect(screen.queryByLabelText(/My Bid Increment/i)).not.toBeInTheDocument()
    const inc10L = screen.getByRole('button', { name: '+₹10 Lakhs' })
    const inc25L = screen.getByRole('button', { name: '+₹25 Lakhs' })
    expect(inc10L).toBeInTheDocument()
    expect(inc25L).toBeInTheDocument()

    const limitInput = screen.getByLabelText(/My Max Bid Limit/i) as HTMLInputElement

    // Default ₹10 L increment -> ₹2.10 Cr
    expect(screen.getByRole('button', { name: /Place Bid.*₹2\.10 Cr/i })).toBeEnabled()

    // Player selects +₹25 Lakhs -> next bid becomes ₹2 Cr + ₹25 L = ₹2.25 Cr
    fireEvent.click(inc25L)
    expect(screen.getByRole('button', { name: /Place Bid.*₹2\.25 Cr/i })).toBeEnabled()

    // Setting a personal max limit below ₹2.25 Cr (e.g. ₹2.20 Cr) blocks the bid
    fireEvent.change(limitInput, { target: { value: '22000000' } })
    expect(screen.getByRole('button', { name: /Place Bid.*₹2\.25 Cr/i })).toBeDisabled()
    expect(screen.getByText(/exceeds your personal limit/i)).toBeInTheDocument()

    // Raising personal max limit to ₹3 Cr unlocks it and submits ₹2.25 Cr
    fireEvent.change(limitInput, { target: { value: '30000000' } })
    const bidBtn = screen.getByRole('button', { name: /Place Bid.*₹2\.25 Cr/i })
    expect(bidBtn).toBeEnabled()
    fireEvent.click(bidBtn)

    await waitFor(() => {
      expect(mockPlaceBid).toHaveBeenCalledWith('a1', 'ap1', 22500000)
    })
  })

  it('plays 3-2-1 countdown SFX and renders Going Once / Twice / Final Call banner for remainingSeconds 3..1', () => {
    const playSpy = vi.spyOn(soundFx, 'play').mockReturnValue(true)

    const makeCtxWithSeconds = (sec: number) => ({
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
          minimum_increment: 1000000,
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
          highest_bid: 20000000,
          highest_team_id: 't-csk',
          highest_bidder_user_id: 'u-csk',
          bidding_status: 'bidding',
          bid_started_at: new Date().toISOString(),
          bid_ends_at: new Date(Date.now() + sec * 1000).toISOString(),
          state_version: 2,
          updated_at: new Date().toISOString(),
        },
        teams: [],
        members: [],
        auctionPlayers: [],
        squads: [],
        recentBids: [],
        recentEvents: [],
        serverTimeOffsetMs: 0,
      },
      remainingSeconds: sec,
      myRole: 'team_owner',
      myTeam: null,
      isAdmin: false,
      resync: mockResync,
    })

    mockUseAuctionRoom.mockReturnValue(makeCtxWithSeconds(3))
    const { rerender } = render(
      <LoadingProvider>
        <ToastProvider>
          <LiveAuctionPage />
        </ToastProvider>
      </LoadingProvider>
    )
    expect(screen.getByText(/Going Once · 3/i)).toBeInTheDocument()
    expect(playSpy).toHaveBeenCalledWith('countdown_tick')

    mockUseAuctionRoom.mockReturnValue(makeCtxWithSeconds(2))
    rerender(
      <LoadingProvider>
        <ToastProvider>
          <LiveAuctionPage />
        </ToastProvider>
      </LoadingProvider>
    )
    expect(screen.getByText(/Going Twice · 2/i)).toBeInTheDocument()
    expect(playSpy).toHaveBeenCalledWith('countdown_tick')

    mockUseAuctionRoom.mockReturnValue(makeCtxWithSeconds(1))
    rerender(
      <LoadingProvider>
        <ToastProvider>
          <LiveAuctionPage />
        </ToastProvider>
      </LoadingProvider>
    )
    expect(screen.getByText(/Final Call · 1/i)).toBeInTheDocument()
    expect(playSpy).toHaveBeenCalledWith('countdown_final')

    playSpy.mockRestore()
  })
})
