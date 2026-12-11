import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LoadingProvider, useLoading } from '@/contexts/LoadingContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { BtplLoader, GlobalLoadingOverlay } from '@/components/ui/BtplLoader'
import { WebsiteIntroOverlay } from '@/components/ui/WebsiteIntroOverlay'
import { LobbyPage } from '@/pages/room/LobbyPage'
import { introAudio } from '@/utils/audio'

const mockShuffleAssignTeams = vi.fn()
const mockConfirmLockTeamAllocation = vi.fn()
const mockResetAuctionRoom = vi.fn()
const mockBroadcastTeamShuffle = vi.fn().mockResolvedValue(undefined)
const mockResync = vi.fn().mockResolvedValue(undefined)
const mockUseAuctionRoom = vi.fn()

vi.mock('@/services/auctionService', () => ({
  shuffleAssignTeams: (...args: unknown[]) => mockShuffleAssignTeams(...args),
  confirmLockTeamAllocation: (...args: unknown[]) => mockConfirmLockTeamAllocation(...args),
  resetAuctionRoom: (...args: unknown[]) => mockResetAuctionRoom(...args),
  openAuctionLobby: vi.fn(),
  removeAuctionMember: vi.fn(),
  setMemberReady: vi.fn(),
  startAuction: vi.fn(),
  updateAuctionSettings: vi.fn(),
}))

vi.mock('@/pages/room/AuctionRoomShell', () => ({
  useAuctionRoom: () => mockUseAuctionRoom(),
}))

function DualLoaderHarness() {
  const { beginLoading } = useLoading()
  return (
    <div>
      <BtplLoader mode="fullscreen" label="Primary Fullscreen Loader" />
      <GlobalLoadingOverlay />
      <button type="button" onClick={() => beginLoading('Secondary Op')}>
        Trigger Secondary
      </button>
    </div>
  )
}

describe('Intro Overlay, Single GIF Loader & Lobby Shuffle Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    introAudio.resetForTest()
  })

  it('shows centered logo.gif intro and ENTER AUCTION button when autoplay is blocked', async () => {
    vi.spyOn(introAudio, 'tryStartIntro').mockResolvedValueOnce(false)
    const playInteractionSpy = vi.spyOn(introAudio, 'playFromUserInteraction').mockResolvedValueOnce(undefined)
    const onComplete = vi.fn()

    render(<WebsiteIntroOverlay visible={true} onComplete={onComplete} />)

    const logoImg = screen.getByAltText('BPPL Cricket Auction Animated Logo')
    expect(logoImg).toHaveAttribute('src', '/assets/media/logo.gif')

    const enterBtn = await screen.findByRole('button', { name: /ENTER AUCTION/i })
    expect(onComplete).not.toHaveBeenCalled()

    fireEvent.click(enterBtn)
    await waitFor(() => {
      expect(playInteractionSpy).toHaveBeenCalledTimes(1)
    })
  })

  it('renders only one logo.gif loading animation even when multiple loaders trigger', () => {
    render(
      <LoadingProvider>
        <DualLoaderHarness />
      </LoadingProvider>
    )

    fireEvent.click(screen.getByText('Trigger Secondary'))
    expect(screen.getAllByAltText('BPPL Loading')).toHaveLength(1)
  })

  it('lets admin shuffle teams 1-to-1 and lock allocation while disabling manual player picks', async () => {
    const teams = [
      {
        id: 't1',
        auction_id: 'a1',
        team_name: 'Chennai Super Kings',
        team_code: 'CSK',
        logo_url: '/assets/teams/csk.png',
        theme_color: '#F59E0B',
        initial_purse: 100000000,
        remaining_purse: 100000000,
        squad_limit: 25,
        created_at: '',
      },
      {
        id: 't2',
        auction_id: 'a1',
        team_name: 'Mumbai Indians',
        team_code: 'MI',
        logo_url: '/assets/teams/mi.jpg',
        theme_color: '#2563EB',
        initial_purse: 100000000,
        remaining_purse: 100000000,
        squad_limit: 25,
        created_at: '',
      },
    ]

    const allocations = [
      {
        order: 1,
        team_id: 't2',
        team_name: 'Mumbai Indians',
        team_code: 'MI',
        logo_url: '/assets/teams/mi.jpg',
        theme_color: '#2563EB',
        member_id: 'm1',
        user_id: 'u1',
        owner_name: 'Owner One',
      },
      {
        order: 2,
        team_id: 't1',
        team_name: 'Chennai Super Kings',
        team_code: 'CSK',
        logo_url: '/assets/teams/csk.png',
        theme_color: '#F59E0B',
        member_id: 'm2',
        user_id: 'u2',
        owner_name: 'Owner Two',
      },
    ]

    mockShuffleAssignTeams.mockResolvedValueOnce({
      teams_count: 2,
      assigned_count: 2,
      allocations,
    })

    mockUseAuctionRoom.mockReturnValue({
      snapshot: {
        auction: {
          id: 'a1',
          auction_name: 'BTPL Mega',
          tournament_name: 'BPPL',
          season: '2026',
          description: null,
          auction_date: null,
          host_name: 'Admin',
          created_by: 'u-admin',
          room_code: 'ABC123',
          status: 'lobby',
          visibility: 'private',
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
          team_allocation_locked: false,
          created_at: '',
          started_at: null,
          completed_at: null,
        },
        teams,
        members: [
          {
            id: 'm1',
            auction_id: 'a1',
            user_id: 'u1',
            team_id: 't2',
            role: 'team_owner',
            membership_status: 'active',
            is_ready: true,
            joined_at: '',
            last_seen_at: '',
            profile: { id: 'u1', display_name: 'Owner One', email: 'o1@btpl.app', avatar_url: null, created_at: '', updated_at: '' },
          },
          {
            id: 'm2',
            auction_id: 'a1',
            user_id: 'u2',
            team_id: 't1',
            role: 'team_owner',
            membership_status: 'active',
            is_ready: true,
            joined_at: '',
            last_seen_at: '',
            profile: { id: 'u2', display_name: 'Owner Two', email: 'o2@btpl.app', avatar_url: null, created_at: '', updated_at: '' },
          },
        ],
        auctionPlayers: [],
      },
      presenceUsers: [],
      myMember: null,
      isAdmin: true,
      shuffledAllocations: allocations,
      shuffledAtVersion: 1,
      broadcastTeamShuffle: mockBroadcastTeamShuffle,
      resync: mockResync,
    })

    render(
      <MemoryRouter>
        <LoadingProvider>
          <ToastProvider>
            <LobbyPage />
          </ToastProvider>
        </LoadingProvider>
      </MemoryRouter>
    )

    // No manual team selection dropdown exists anywhere
    expect(screen.queryByRole('combobox', { name: /Assign team/i })).not.toBeInTheDocument()

    // Admin Shuffle Teams & Confirm Lock Allocation (2/2) are visible and enabled
    const shuffleBtn = screen.getByRole('button', { name: /Shuffle Teams/i })
    const lockBtn = screen.getByRole('button', { name: /Confirm & Lock Allocation \(2\/2\)/i })
    expect(shuffleBtn).toBeEnabled()
    expect(lockBtn).toBeEnabled()

    fireEvent.click(shuffleBtn)
    await waitFor(() => {
      expect(mockShuffleAssignTeams).toHaveBeenCalledWith('a1')
      expect(mockBroadcastTeamShuffle).toHaveBeenCalledWith(allocations)
    })

    // Displays shuffled teams reveal section
    expect(screen.getByText(/Random Team Draw Reveal/i)).toBeInTheDocument()

    // Admin Reset Auction wipes room history and clears shuffle reveal on confirm
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true)
    mockResetAuctionRoom.mockResolvedValueOnce({ id: 'a1', status: 'lobby' })
    const resetBtn = screen.getByRole('button', { name: /Reset Auction/i })
    fireEvent.click(resetBtn)
    await waitFor(() => {
      expect(mockResetAuctionRoom).toHaveBeenCalledWith('a1')
      expect(mockBroadcastTeamShuffle).toHaveBeenCalledWith([])
    })
  })
})
