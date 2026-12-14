import React, { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import {
  Activity,
  BarChart3,
  ClipboardList,
  Eye,
  Gavel,
  History,
  Menu,
  Settings,
  ShieldAlert,
  Sparkles,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import type { ConnectionStatus } from '@/types/auction'
import type { Auction, MemberRole } from '@/types/database'
import { BtplBrand } from '@/components/ui/BtplBrand'
import { ConnectionBadge } from '@/components/ui/ConnectionBadge'
import { SoundControls } from '@/components/ui/SoundControls'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/utils/cn'

export function AuctionRoomLayout({
  auction,
  role,
  connectionStatus,
  onReconnect,
  children,
}: {
  auction: Auction
  role: MemberRole | null
  connectionStatus: ConnectionStatus
  onReconnect: () => void
  children: React.ReactNode
}) {
  const { auctionId } = useParams()
  const location = useLocation()
  const [navOpen, setNavOpen] = useState(false)
  const isAdmin = role === 'admin'

  const base = `/auctions/${auctionId}`
  const links = [
    { label: 'Lobby', to: `${base}/lobby`, icon: Users },
    { label: 'Live Auction', to: `${base}/live`, icon: Gavel },
    { label: 'Team Dashboard', to: `${base}/team`, icon: Trophy },
    { label: 'Squad', to: `${base}/squad`, icon: ClipboardList },
    { label: 'Purse & Budget', to: `${base}/purse`, icon: Wallet },
    { label: 'Sold', to: `${base}/sold`, icon: Sparkles },
    { label: 'Unsold', to: `${base}/unsold`, icon: Activity },
    { label: 'Retention', to: `${base}/retention`, icon: Sparkles },
    { label: 'History', to: `${base}/history`, icon: History },
    { label: 'Reports', to: `${base}/reports`, icon: BarChart3 },
    ...(isAdmin
      ? [
          { label: 'Players & CSV', to: `${base}/players`, icon: ClipboardList },
          { label: 'Teams', to: `${base}/teams`, icon: Users },
          { label: 'Settings', to: `${base}/settings`, icon: Settings },
          { label: 'Audit Logs', to: `${base}/audit`, icon: ShieldAlert },
        ]
      : []),
  ]

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 border-b border-stadium-border/80 bg-stadium-navy/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-4 min-w-0">
            <BtplBrand to="/dashboard" />
            <div className="hidden sm:block h-6 w-px bg-stadium-border" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate font-display text-sm sm:text-base font-bold text-white">
                  {auction.auction_name}
                </span>
                <Badge variant={auction.status === 'live' ? 'pitch' : 'gold'}>
                  {auction.status.toUpperCase()}
                </Badge>
                {role === 'spectator' && (
                  <Badge variant="sky">
                    <Eye className="h-3 w-3" />
                    SPECTATOR
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Room <span className="font-mono font-bold text-gold-300">{auction.room_code}</span> · {auction.season}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ConnectionBadge status={connectionStatus} onReconnect={onReconnect} />
            <SoundControls />
            <button
              type="button"
              onClick={() => setNavOpen((v) => !v)}
              className="rounded-xl border border-stadium-border p-2 text-slate-200 lg:hidden"
              aria-label="Toggle auction menu"
            >
              {navOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Desktop sub-nav */}
        <div className="hidden lg:block border-t border-stadium-border/60 bg-stadium-deep/80">
          <div className="mx-auto flex max-w-[1600px] items-center gap-1 overflow-x-auto px-4 py-1.5">
            {links.map((item) => {
              const Icon = item.icon
              const active = location.pathname === item.to
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                    active
                      ? 'bg-gold-500/20 text-gold-300 border border-gold-400/35'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              )
            })}
          </div>
        </div>

        {/* Mobile sub-nav */}
        {navOpen && (
          <div className="border-t border-stadium-border bg-stadium-deep px-4 py-3 lg:hidden">
            <div className="grid grid-cols-2 gap-1.5">
              {links.map((item) => {
                const Icon = item.icon
                const active = location.pathname === item.to
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setNavOpen(false)}
                    className={cn(
                      'flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold',
                      active ? 'bg-gold-500/20 text-gold-300' : 'text-slate-300 hover:bg-white/5'
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                )
              })}
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-3 py-4 sm:px-5 sm:py-6">{children}</main>
    </div>
  )
}
