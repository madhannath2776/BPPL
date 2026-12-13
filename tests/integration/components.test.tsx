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

const samplePlayer = {
  id: 'p1',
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
}

const sampleTeam = {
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
}

describe('UI Components', () => {
  it('renders LandingPage with BPPL intro, logo, and Join Room link', () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider>
            <LandingPage />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    )
    expect(screen.getByText('Welcome to BPPL Cricket Auction')).toBeInTheDocument()
    expect(screen.queryByText('How BPPL Auction Works')).not.toBeInTheDocument()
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

  it('renders bigger cheer dancers on both sides for the winning sold team only', () => {
    render(
      <SoldCelebrationOverlay
        visible={true}
        player={samplePlayer}
        team={sampleTeam}
        finalPrice={2000000}
        currency="INR"
        showCheerDancers={true}
        onDone={vi.fn()}
      />
    )
    expect(screen.getByText('SOLD!')).toBeInTheDocument()
    expect(screen.getByText('Mumbai Indians')).toBeInTheDocument()
    expect(screen.getAllByAltText('Winning team cheerleader')).toHaveLength(2)
  })

  it('hides cheer dancers when showCheerDancers is false (admin or other teams)', () => {
    render(
      <SoldCelebrationOverlay
        visible={true}
        player={samplePlayer}
        team={sampleTeam}
        finalPrice={2000000}
        currency="INR"
        showCheerDancers={false}
        onDone={vi.fn()}
      />
    )
    expect(screen.getByText('SOLD!')).toBeInTheDocument()
    expect(screen.queryAllByAltText('Winning team cheerleader')).toHaveLength(0)
  })
})
