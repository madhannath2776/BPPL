import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoadingProvider } from '@/contexts/LoadingContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { LiveAuctionPage } from '@/pages/room/LiveAuctionPage'

const mockRespondRtmOffer = vi.fn().mockResolvedValue({})
const mockSubmitRtmCounterBid = vi.fn().mockResolvedValue({})
const mockFinalizeRtmMatch = vi.fn().mockResolvedValue({})
const mockResync = vi.fn().mockResolvedValue(undefined)
const mockUseAuctionRoom = vi.fn()

vi.mock('@/services/auctionService', () => ({
  placeBid: vi.fn(),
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
  respondRtmOffer: (...args: unknown[]) => mockRespondRtmOffer(...args),
  submitRtmCounterBid: (...args: unknown[]) => mockSubmitRtmCounterBid(...args),
  finalizeRtmMatch: (...args: unknown[]) => mockFinalizeRtmMatch(...args),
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
  created_at: '',
  updated_at: '',
}

function makeRoomContext(params: {
  biddingStatus: 'rtm_offer' | 'rtm_counter' | 'rtm_match' | 'sold'
  myTeam: typeof cskTeam | typeof miTeam | null
  highestBid?: number
  highestTeamId?: string
  rtmTeamId?: string | null
  rtmInitialBid?: number | null
  cskPurse?: number
}) {
  const csk = { ...cskTeam, remaining_purse: params.cskPurse ?? cskTeam.remaining_purse }
  return {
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
        minimum_increment: 500000,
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
        highest_bid: params.highestBid ?? 100000000,
        highest_team_id: params.highestTeamId ?? 't-mi',
        highest_bidder_user_id: 'u-mi',
        bidding_status: params.biddingStatus,
        bid_started_at: new Date().toISOString(),
        bid_ends_at: new Date().toISOString(),
        rtm_team_id: params.rtmTeamId === undefined ? 't-csk' : params.rtmTeamId,
        rtm_initial_bid: params.rtmInitialBid === undefined ? 100000000 : params.rtmInitialBid,
        state_version: 5,
        updated_at: new Date().toISOString(),
      },
      teams: [csk, miTeam],
      members: [],
      auctionPlayers: [
        {
          id: 'ap1',
          auction_id: 'a1',
          player_id: 'p1',
          auction_status: params.biddingStatus === 'sold' ? 'sold' : 'bidding',
          final_price: params.biddingStatus === 'sold' ? (params.highestBid ?? 100000000) : null,
          winning_team_id: params.biddingStatus === 'sold' ? (params.highestTeamId ?? 't-csk') : null,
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
    remainingSeconds: 0,
    myRole: params.myTeam ? 'team_owner' : 'admin',
    myTeam: params.myTeam,
    isAdmin: params.myTeam === null,
    resync: mockResync,
    connectionStatus: 'connected',
    presenceUsers: [],
    shuffledAllocations: [],
    shuffledAtVersion: 0,
  }
}

function renderLivePage() {
  return render(
    <LoadingProvider>
      <ToastProvider>
        <LiveAuctionPage />
      </ToastProvider>
    </LoadingProvider>
  )
}

describe('LiveAuctionPage Right To Match (RTM) Workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('offers RTM to previous team when another team wins and lets previous team accept or decline', async () => {
    mockUseAuctionRoom.mockReturnValue(
      makeRoomContext({ biddingStatus: 'rtm_offer', myTeam: cskTeam, highestBid: 100000000 })
    )
    renderLivePage()

    expect(screen.getByText(/RIGHT TO MATCH \(RTM\)/i)).toBeInTheDocument()
    const acceptBtn = screen.getByRole('button', { name: /Accept RTM/i })
    const declineBtn = screen.getByRole('button', { name: /Decline RTM/i })

    fireEvent.click(acceptBtn)
    await waitFor(() => {
      expect(mockRespondRtmOffer).toHaveBeenCalledWith('a1', true)
    })

    fireEvent.click(declineBtn)
    await waitFor(() => {
      expect(mockRespondRtmOffer).toHaveBeenCalledWith('a1', false)
    })
  })

  it('allows highest bidder one final bid increase or keep bid when RTM is accepted', async () => {
    mockUseAuctionRoom.mockReturnValue(
      makeRoomContext({ biddingStatus: 'rtm_counter', myTeam: miTeam, highestBid: 100000000 })
    )
    renderLivePage()

    const input = screen.getByLabelText(/Final Revised Bid/i) as HTMLInputElement
    fireEvent.change(input, { target: { value: '110000000' } })

    const raiseBtn = screen.getByRole('button', { name: /Raise to/i })
    fireEvent.click(raiseBtn)

    await waitFor(() => {
      expect(mockSubmitRtmCounterBid).toHaveBeenCalledWith('a1', 110000000)
    })

    const keepBtn = screen.getByRole('button', { name: /Keep/i })
    fireEvent.click(keepBtn)
    await waitFor(() => {
      expect(mockSubmitRtmCounterBid).toHaveBeenCalledWith('a1', null)
    })
  })

  it('allows previous team to match revised bid or decline so highest bidder keeps the player', async () => {
    mockUseAuctionRoom.mockReturnValue(
      makeRoomContext({
        biddingStatus: 'rtm_match',
        myTeam: cskTeam,
        highestBid: 110000000,
        rtmInitialBid: 100000000,
      })
    )
    renderLivePage()

    const matchBtn = screen.getByRole('button', { name: /Match .* \(RTM\)/i })
    const declineBtn = screen.getByRole('button', { name: /Decline/i })

    fireEvent.click(matchBtn)
    await waitFor(() => {
      expect(mockFinalizeRtmMatch).toHaveBeenCalledWith('a1', true)
    })

    fireEvent.click(declineBtn)
    await waitFor(() => {
      expect(mockFinalizeRtmMatch).toHaveBeenCalledWith('a1', false)
    })
  })

  it('disables RTM match when previous team lacks sufficient purse for revised bid while allowing decline', () => {
    mockUseAuctionRoom.mockReturnValue(
      makeRoomContext({
        biddingStatus: 'rtm_match',
        myTeam: cskTeam,
        highestBid: 110000000,
        cskPurse: 50000000,
      })
    )
    renderLivePage()

    const matchBtn = screen.getByRole('button', { name: /Match .* \(RTM\)/i })
    const declineBtn = screen.getByRole('button', { name: /Decline/i })
    expect(matchBtn).toBeDisabled()
    expect(declineBtn).toBeEnabled()
  })
})
