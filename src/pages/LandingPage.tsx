import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Gavel, ShieldCheck, Sparkles, Timer, Trophy, Users } from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { useAuth } from '@/contexts/AuthContext'

export function LandingPage() {
  const { user } = useAuth()
  const reducedMotion = useReducedMotion()

  const features = [
    {
      icon: Gavel,
      title: 'Server-Authoritative Bidding',
      desc: 'Atomic PostgreSQL row locks serialize simultaneous bids with monotonic sequence numbers and zero race conditions.',
    },
    {
      icon: Timer,
      title: 'Auto-Settle Countdown',
      desc: 'Server-stamped bid deadlines with anti-snipe extensions automatically settle SOLD to the highest bidder on expiry.',
    },
    {
      icon: Users,
      title: 'Random Draw & Live Sync',
      desc: 'Random player draw broadcasts the exact same reveal video, player profile, live bids, and cheer celebration across devices.',
    },
    {
      icon: ShieldCheck,
      title: 'Strict RLS Security',
      desc: 'Private room isolation, server-validated team ownership, purse & squad checks, and immutable audit trails.',
    },
  ]

  const introSteps = [
    {
      step: '01',
      title: 'Create Room & 15 Franchises',
      desc: 'Set purse, squad limits, bid timer, and load all 15 IPL franchises with official transparent logos.',
    },
    {
      step: '02',
      title: 'Import All 300 IPL Players',
      desc: 'Load all 300 IPL stars (194 verified photos + 106 animated cricket avatars for no-image players) or upload your custom CSV catalogue.',
    },
    {
      step: '03',
      title: 'Invite Owners via Room Code',
      desc: 'Participants join your lobby in real time, pick or get assigned franchises, and mark ready.',
    },
    {
      step: '04',
      title: 'Live Auction & Victory Dance',
      desc: 'Randomly draw players with stadium transitions, battle with live bids, and celebrate winning signings!',
    },
  ]

  return (
    <AppLayout>
      {/* Website Intro Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-gold-400/30 bg-gradient-to-br from-stadium-surface via-stadium-navy to-black px-6 py-10 sm:px-12 sm:py-14 shadow-stadium">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-gold-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-pitch-500/15 blur-3xl" />

        <div className="relative grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="mb-4 flex items-center gap-3">
              <img
                src="/assets/media/bppl_logo.jpg"
                alt="BPPL Cricket Logo"
                className="h-14 w-14 rounded-2xl border border-gold-400/50 object-cover shadow-gold-glow"
              />
              <div className="gold-pill">
                <Sparkles className="h-3.5 w-3.5" />
                Welcome to BPPL Cricket Auction
              </div>
            </div>

            <h1 className="font-display text-4xl font-bold leading-tight tracking-tight text-white sm:text-5xl lg:text-6xl">
              Build Your Dream Squad in <span className="text-gold-400">Real-Time Stadium Action</span>
            </h1>
            <p className="mt-4 max-w-2xl text-base text-slate-300 sm:text-lg">
              Host synchronized multiplayer cricket player auctions for up to 15 franchises. Experience random player
              draws, stadium transition reels, live server-locked bidding, automated SOLD settlement, and live purse
              analytics on desktop and mobile.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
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

          <motion.div
            initial={reducedMotion ? false : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6 }}
            className="lg:col-span-5 flex justify-center"
          >
            <div className="relative overflow-hidden rounded-3xl border border-gold-400/40 bg-black/70 p-2 shadow-gold-glow">
              <img
                src="/assets/media/bppl_hero_intro.jpg"
                alt="BPPL Cricket Championship Trophy and Batter"
                className="h-auto max-h-[380px] w-full rounded-2xl object-contain"
              />
            </div>
          </motion.div>
        </div>
      </section>

      {/* Website Intro Walkthrough */}
      <section className="mt-8">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">How BPPL Auction Works</h2>
            <p className="text-xs text-slate-400">From room creation to final squad report in four synchronized stages.</p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {introSteps.map((s) => (
            <Card key={s.step} className="border-stadium-border/90 bg-stadium-deep/80 space-y-2">
              <span className="font-mono text-xs font-bold tracking-widest text-gold-400">STEP {s.step}</span>
              <h3 className="font-display text-base font-bold text-white">{s.title}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{s.desc}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* Core Platform Capabilities */}
      <section className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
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
