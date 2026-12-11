import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LoadingProvider } from '@/contexts/LoadingContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { CreateAuctionWizardPage } from '@/pages/CreateAuctionWizardPage'
import { AuctionSettingsPage } from '@/pages/room/AuctionSettingsPage'

const mockCreateAuctionRoom = vi.fn()
const mockCreateTeamsBatch = vi.fn()
const mockUpdateFinancialRules = vi.fn()
const mockResync = vi.fn().mockResolvedValue(undefined)
const mockUseAuctionRoom = vi.fn()

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-admin', email: 'admin@btpl.app' },
    profile: { id: 'u-admin', display_name: 'Admin' },
  }),
}))

vi.mock('@/services/auctionService', () => ({
  createAuctionRoom: (...args: unknown[]) => mockCreateAuctionRoom(...args),
  createTeamsBatch: (...args: unknown[]) => mockCreateTeamsBatch(...args),
  updateFinancialRules: (...args: unknown[]) => mockUpdateFinancialRules(...args),
  cancelAuction: vi.fn(),
  deleteAuctionRoom: vi.fn(),
  resetAuctionRoom: vi.fn(),
}))

vi.mock('@/services/playerService', () => ({
  importPlayerRecordsIntoAuction: vi.fn().mockResolvedValue({ importedCount: 0 }),
  importPlayersIntoAuction: vi.fn().mockResolvedValue({ importedCount: 0 }),
}))

vi.mock('@/services/storageService', () => ({
  backupOriginalCsv: vi.fn(),
  uploadMediaFile: vi.fn(),
}))

vi.mock('@/pages/room/AuctionRoomShell', () => ({
  useAuctionRoom: () => mockUseAuctionRoom(),
}))

describe('Financial Rules Propagation (Create Wizard & Room Settings)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
  })

  it('syncs Step 2 initial purse (120 Cr) to all 15 draft teams before room creation', async () => {
    mockCreateAuctionRoom.mockResolvedValueOnce({ id: 'a-new', room_code: 'NEW120' })
    mockCreateTeamsBatch.mockResolvedValueOnce([])

    render(
      <MemoryRouter>
        <LoadingProvider>
          <ToastProvider>
            <CreateAuctionWizardPage />
          </ToastProvider>
        </LoadingProvider>
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /Financial & Rules/i }))
    fireEvent.click(screen.getByRole('button', { name: '₹120 Cr' }))

    fireEvent.click(screen.getByRole('button', { name: /Team Configuration/i }))
    expect(screen.getAllByText(/Purse: ₹120 Cr/i).length).toBe(15)

    fireEvent.click(screen.getByRole('button', { name: /Final Review/i }))
    fireEvent.click(screen.getByRole('button', { name: /Create Room & Open Lobby/i }))

    await waitFor(() => {
      expect(mockCreateAuctionRoom).toHaveBeenCalledWith(
        expect.objectContaining({ initial_purse: 1200000000 })
      )
      expect(mockCreateTeamsBatch).toHaveBeenCalled()
      const createdTeams = mockCreateTeamsBatch.mock.calls[0][0] as Array<{ initial_purse: number }>
      expect(createdTeams).toHaveLength(15)
      expect(createdTeams.every((t) => t.initial_purse === 1200000000)).toBe(true)
    })
  })

  it('updates financial rules and syncs team purses from AuctionSettingsPage', async () => {
    mockUpdateFinancialRules.mockResolvedValueOnce({
      id: 'a1',
      initial_purse: 1200000000,
    })

    mockUseAuctionRoom.mockReturnValue({
      snapshot: {
        auction: {
          id: 'a1',
          auction_name: 'BTPL Mega',
          tournament_name: 'BPPL',
          season: '2026',
          description: 'Desc',
          auction_date: null,
          host_name: 'Admin',
          created_by: 'u-admin',
          room_code: 'ABC123',
          status: 'live',
          visibility: 'private',
          currency: 'INR',
          max_teams: 15,
          initial_purse: 100000000,
          minimum_increment: 500000,
          min_base_price: 200000,
          max_base_price: 20000000,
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
          started_at: null,
          completed_at: null,
        },
        teams: [],
        members: [],
        auctionPlayers: [],
        squads: [],
      },
      isAdmin: true,
      resync: mockResync,
    })

    render(
      <MemoryRouter>
        <LoadingProvider>
          <ToastProvider>
            <AuctionSettingsPage />
          </ToastProvider>
        </LoadingProvider>
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: '₹120 Cr' }))
    fireEvent.click(screen.getByRole('button', { name: /Save Financial & Room Settings/i }))

    await waitFor(() => {
      expect(mockUpdateFinancialRules).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({
          initial_purse: 1200000000,
        })
      )
      expect(mockResync).toHaveBeenCalled()
    })
  })
})
