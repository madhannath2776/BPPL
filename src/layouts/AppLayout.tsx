import React, { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Gavel,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Settings,
  User,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { BtplBrand } from '@/components/ui/BtplBrand'
import { SoundControls } from '@/components/ui/SoundControls'
import { Button } from '@/components/ui/Button'
import { cn } from '@/utils/cn'

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, profile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)

  const navItems = [
    { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
    { label: 'Create Auction', to: '/auctions/new', icon: PlusCircle },
    { label: 'Join Room', to: '/join', icon: Users },
    { label: 'Profile', to: '/profile', icon: User },
    { label: 'Admin Settings', to: '/admin/settings', icon: Settings },
  ]

  const handleSignOut = async () => {
    await signOut()
    navigate('/auth')
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 border-b border-stadium-border/70 bg-stadium-navy/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <BtplBrand to={user ? '/dashboard' : '/'} />
            {user && (
              <nav className="hidden md:flex items-center gap-1">
                {navItems.map((item) => {
                  const Icon = item.icon
                  const active = location.pathname.startsWith(item.to)
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={cn(
                        'inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                        active
                          ? 'bg-gold-500/15 text-gold-300 border border-gold-400/30'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  )
                })}
              </nav>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <SoundControls />
            {user ? (
              <>
                <Link
                  to="/profile"
                  className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-stadium-border bg-stadium-surface px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-gold-400/50"
                >
                  <Gavel className="h-3.5 w-3.5 text-gold-400" />
                  <span>{profile?.display_name ?? user.email}</span>
                </Link>
                <Button variant="ghost" size="sm" onClick={handleSignOut} className="hidden sm:inline-flex">
                  <LogOut className="h-4 w-4" />
                  Sign out
                </Button>
                <button
                  type="button"
                  onClick={() => setMobileOpen((v) => !v)}
                  className="rounded-xl border border-stadium-border p-2 text-slate-300 md:hidden"
                  aria-label="Toggle navigation"
                >
                  {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link to="/join">
                  <Button variant="secondary" size="sm">
                    Join Room
                  </Button>
                </Link>
                <Link to="/auth">
                  <Button size="sm">Sign In</Button>
                </Link>
              </div>
            )}
          </div>
        </div>

        {user && mobileOpen && (
          <div className="border-t border-stadium-border bg-stadium-deep px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1">
              {navItems.map((item) => {
                const Icon = item.icon
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-200 hover:bg-white/10"
                  >
                    <Icon className="h-4 w-4 text-gold-400" />
                    {item.label}
                  </Link>
                )
              })}
              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-crimson-400 hover:bg-white/5"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>
    </div>
  )
}
