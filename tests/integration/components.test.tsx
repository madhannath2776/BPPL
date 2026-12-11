import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AuthProvider } from '@/contexts/AuthContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { LandingPage } from '@/pages/LandingPage'
import { ConnectionBadge } from '@/components/ui/ConnectionBadge'
import { PlayerVisual } from '@/components/auction/PlayerVisual'
import { SoldCelebrationOverlay } from '@/animations/SoldCelebrationOverlay'

vi.mock('canvas-confetti', () => ({
  default: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: null,
  getSupabaseClient: () => {
    throw new Error('Mocked unconfigured Supabase')
  },
}))

describe('UI Components', () => {
  it('renders LandingPage with BTPL branding and Join Room link', () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider>
            <LandingPage />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    )
    expect(screen.getByText('BTPL Multiplayer Cricket Auction Platform')).toBeInTheDocument()
    expect(screen.getByText('Join With Room Code')).toBeInTheDocument()
  })

  it('renders connection status badge with sync button when reconnecting', () => {
    const onReconnect = vi.fn()
    render(<ConnectionBadge status="reconnecting" onReconnect={onReconnect} />)
    expect(screen.getByText('reconnecting')).toBeInTheDocument()
    expect(screen.getByText('Sync')).toBeInTheDocument()
  })

  it('renders animated role-specific cricket avatar when photoUrl is null', () => {
    render(
      <PlayerVisual
        photoUrl={null}
        playerName="Aarav Sharma"
        nationality="India"
        role="wicketkeeper"
      />
    )
    expect(screen.getByRole('img', { name: /Aarav Sharma \(Wicketkeeper avatar\)/i })).toBeInTheDocument()
    expect(screen.getByText('Aarav Sharma')).toBeInTheDocument()
  })

  it('renders SoldCelebrationOverlay with team name and side cheer dancers', () => {
    const { container } = render(
      <SoldCelebrationOverlay
        visible={true}
        player={{
          id: 'p1',
          external_player_id: 'BTPL001',
          player_name: 'Rohit Sharma',
          photo_url: null,
          nationality: 'India',
          age: 39,
          player_role: 'batter',
          batting_style: 'Right-hand bat',
          bowling_style: null,
          player_category: 'Marquee',
          base_price: 2000000,
          previous_team: 'Mumbai Indians',
          player_statistics: {},
          created_by: null,
          created_at: '',
          updated_at: '',
        }}
        team={{
          id: 't1',
          auction_id: 'a1',
          team_name: 'Mumbai Indians',
          team_code: 'MI',
          logo_url: '/assets/teams/mi.jpg',
          theme_color: '#2563EB',
          initial_purse: 100000000,
          remaining_purse: 98000000,
          squad_limit: 25,
          created_at: '',
        }}
        finalPrice={2000000}
        currency="INR"
        onDone={vi.fn()}
      />
    )
    expect(screen.getByText('SOLD!')).toBeInTheDocument()
    expect(screen.getByText('Mumbai Indians')).toBeInTheDocument()
    expect(container.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2)
  })
})
