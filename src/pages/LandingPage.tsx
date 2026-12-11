import { Link } from 'react-router-dom'
import { ArrowRight, Gavel, ShieldCheck, Sparkles, Timer, Trophy, Users } from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { useAuth } from '@/contexts/AuthContext'

export function LandingPage() {
  const { user } = useAuth()

  const features = [
    {
      icon: Gavel,
      title: 'Server-Authoritative Bidding',
      desc: 'Atomic PostgreSQL row locks serialize simultaneous bids with monotonic sequence numbers and zero race conditions.',
    },
    {
      icon: Timer,
      title: 'Synchronized Countdown',
      desc: 'Server-stamped bid deadlines with optional anti-snipe extensions keep every connected browser aligned.',
    },
    {
      icon: Users,
      title: 'Admin-Controlled Nominations',
      desc: 'Manual player selection, full-screen stadium reveals, SOLD/UNSOLD confirmations, and safe event-preserving Undo.',
    },
    {
      icon: ShieldCheck,
      title: 'Strict RLS Security',
      desc: 'Private room isolation, server-validated team ownership, purse & squad checks, and immutable audit trails.',
    },
  ]

  return (
    <AppLayout>
      <section className="relative overflow-hidden rounded-3xl border border-gold-400/25 bg-gradient-to-br from-stadium-surface via-stadium-navy to-black px-6 py-14 sm:px-12 sm:py-20 shadow-stadium">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-gold-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-pitch-500/15 blur-3xl" />

        <div className="relative max-w-3xl">
          <div className="gold-pill mb-5">
            <Sparkles className="h-3.5 w-3.5" />
            BTPL Multiplayer Cricket Auction Platform
          </div>
          <h1 className="font-display text-4xl font-bold leading-tight tracking-tight text-white sm:text-6xl">
            Run Live Cricket Auctions With <span className="text-gold-400">Broadcast-Grade Precision</span>
          </h1>
          <p className="mt-5 max-w-2xl text-base text-slate-300 sm:text-lg">
            Host synchronized franchise cricket auctions for your league. Configure custom purses, squad rules, CSV
            player catalogues, team logos, retention & RTM, and real-time bidding across every device.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link to={user ? '/auctions/new' : '/auth'}>
              <Button size="lg">
                <Trophy className="h-5 w-5" />
                {user ? 'Create Auction Room' : 'Sign In to Host'}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link to="/join">
              <Button variant="secondary" size="lg">
                Join With Room Code
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <section className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {features.map((f) => {
          const Icon = f.icon
          return (
            <Card key={f.title} className="flex flex-col gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gold-500/15 text-gold-400">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="font-display text-lg font-bold text-white">{f.title}</h2>
              <p className="text-sm text-slate-400">{f.desc}</p>
            </Card>
          )
        })}
      </section>
    </AppLayout>
  )
}
