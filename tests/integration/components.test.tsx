import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AuthProvider } from '@/contexts/AuthContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { LandingPage } from '@/pages/LandingPage'
import { ConnectionBadge } from '@/components/ui/ConnectionBadge'
import { PlayerVisual } from '@/components/auction/PlayerVisual'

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
})
