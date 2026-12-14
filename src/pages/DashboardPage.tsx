import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, Gavel, Globe, PlusCircle, RotateCcw, Shield, Trash2, Users } from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { useAuth } from '@/contexts/AuthContext'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import { deleteAuctionRoom, fetchDashboardAuctions, joinAuctionByCode, resetAuctionRoom } from '@/services/auctionService'
import type { Auction } from '@/types/database'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Input } from '@/components/ui/Input'
import { BtplLoader } from '@/components/ui/BtplLoader'
import { formatCurrency } from '@/utils/currency'

export function DashboardPage() {
  const { user, profile } = useAuth()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const navigate = useNavigate()

  const [myAuctions, setMyAuctions] = useState<Auction[]>([])
  const [joinedAuctions, setJoinedAuctions] = useState<Auction[]>([])
  const [publicAuctions, setPublicAuctions] = useState<Auction[]>([])
  const [loading, setLoading] = useState(true)
  const [quickCode, setQuickCode] = useState('')
  const [joining, setJoining] = useState(false)

  useEffect(() => {
    if (!user) return
    let active = true
    fetchDashboardAuctions(user.id)
      .then((res) => {
        if (!active) return
        setMyAuctions(res.myAuctions)
        setJoinedAuctions(res.joinedAuctions)
        setPublicAuctions(res.publicAuctions)
      })
      .catch((err) => {
        notify({
          title: 'Could not load auctions',
          description: err instanceof Error ? err.message : 'Database error',
          variant: 'error',
        })
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [user, notify])

  const handleQuickJoin = async (e: React.FormEvent, asSpectator = false) => {
    e.preventDefault()
    if (!quickCode.trim()) return
    setJoining(true)
    try {
      const res = await joinAuctionByCode(quickCode.trim(), asSpectator)
      notify({
        title: `Joined room ${res.room_code}`,
        description: `Role: ${res.role.replace('_', ' ')}`,
        variant: 'success',
      })
      const goLive = res.role === 'spectator' && res.status === 'live'
      navigate(goLive ? `/auctions/${res.auction_id}/live` : `/auctions/${res.auction_id}/lobby`)
    } catch (err) {
      notify({
        title: 'Failed to join room',
        description: err instanceof Error ? err.message : 'Invalid room code',
        variant: 'error',
      })
    } finally {
      setJoining(false)
    }
  }

  const refreshAuctions = async () => {
    if (!user) return
    const res = await fetchDashboardAuctions(user.id)
    setMyAuctions(res.myAuctions)
    setJoinedAuctions(res.joinedAuctions)
    setPublicAuctions(res.publicAuctions)
  }

  const handleResetAuction = async (a: Auction) => {
    if (!window.confirm(`Reset "${a.auction_name}" (${a.room_code}) completely? All bids, squads, retention marks, purses, and history for this room will be wiped back to a fresh lobby.`)) {
      return
    }
    try {
      await runWithLoading('Resetting auction to fresh state...', async () => {
        await resetAuctionRoom(a.id)
        await refreshAuctions()
      })
      notify({ title: 'Auction reset to fresh lobby', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Reset failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  const handleDeleteAuction = async (a: Auction) => {
    if (!window.confirm(`Delete "${a.auction_name}" (${a.room_code}) permanently? Master players and user accounts will remain intact.`)) {
      return
    }
    try {
      await runWithLoading('Removing old auction room...', async () => {
        await deleteAuctionRoom(a.id)
        await refreshAuctions()
      })
      notify({ title: `Deleted auction ${a.room_code}`, variant: 'info' })
    } catch (err) {
      notify({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  const renderAuctionCard = (a: Auction, isHost: boolean) => (
    <Card key={a.id} className="flex flex-col justify-between gap-4">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold text-white">{a.auction_name}</h3>
            <p className="text-xs text-slate-400">
              {a.tournament_name ? `${a.tournament_name} · ` : ''}Season {a.season}
            </p>
          </div>
          <Badge variant={a.status === 'live' ? 'pitch' : a.status === 'completed' ? 'slate' : 'gold'}>
            {a.status.toUpperCase()}
          </Badge>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-stadium-deep/80 p-3 text-xs">
          <div>
            <span className="text-slate-400">Room Code</span>
            <p className="font-mono font-bold text-gold-300">{a.room_code}</p>
          </div>
          <div>
            <span className="text-slate-400">Initial Purse</span>
            <p className="font-semibold text-white">{formatCurrency(a.initial_purse, a.currency)}</p>
          </div>
          <div>
            <span className="text-slate-400">Visibility</span>
            <p className="capitalize text-slate-200">{a.visibility}</p>
          </div>
          <div>
            <span className="text-slate-400">Role</span>
            <p className="text-pitch-400 font-semibold">{isHost ? 'Admin / Host' : 'Participant'}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link to={`/auctions/${a.id}/${a.status === 'live' ? 'live' : 'lobby'}`} className="flex-1">
          <Button className="w-full" size="sm">
            {a.status === 'live' ? 'Enter Live Arena' : 'Open Lobby'}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
        {isHost && (
          <>
            <Link to={`/auctions/${a.id}/players`}>
              <Button variant="secondary" size="sm">
                Catalogue
              </Button>
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Reset auction history & restore fresh purses/players"
              onClick={() => void handleResetAuction(a)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title="Delete auction room"
              onClick={() => void handleDeleteAuction(a)}
              className="text-crimson-400 hover:bg-crimson-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </>
        )}
      </div>
    </Card>
  )

  return (
    <AppLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">
              Welcome, {profile?.display_name ?? 'Auctioneer'}
            </h1>
            <p className="text-sm text-slate-400">
              Create a new cricket auction room, manage franchises, or join an active room by code.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <form onSubmit={(e) => void handleQuickJoin(e, false)} className="flex flex-wrap items-center gap-2">
              <Input
                placeholder="Room code (e.g. A4F9B2)"
                value={quickCode}
                onChange={(e) => setQuickCode(e.target.value.toUpperCase())}
                className="w-44 font-mono uppercase"
              />
              <Button type="submit" variant="secondary" loading={joining}>
                Join
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!quickCode.trim() || joining}
                onClick={(e) => void handleQuickJoin(e, true)}
                title="Watch live bidding as a read-only spectator"
              >
                <Eye className="h-4 w-4 text-sky-400" />
                Spectate
              </Button>
            </form>
            <Link to="/auctions/new">
              <Button>
                <PlusCircle className="h-4 w-4" />
                Start New Auction
              </Button>
            </Link>
          </div>
        </div>

        {/* Hosted Auctions */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-gold-400" />
            <h2 className="font-display text-xl font-bold text-white">Hosted by You (Admin)</h2>
          </div>
          {loading ? (
            <BtplLoader mode="inline" label="Loading your auction rooms..." />
          ) : myAuctions.length === 0 ? (
            <Card>
              <CardHeader className="mb-0">
                <div>
                  <CardTitle>No hosted auctions yet</CardTitle>
                  <CardDescription>Launch the 5-step wizard to configure teams, rules, and player CSV.</CardDescription>
                </div>
                <Link to="/auctions/new">
                  <Button size="sm">Start New Auction</Button>
                </Link>
              </CardHeader>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {myAuctions.map((a) => renderAuctionCard(a, true))}
            </div>
          )}
        </section>

        {/* Joined Auctions */}
        {joinedAuctions.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-pitch-400" />
              <h2 className="font-display text-xl font-bold text-white">Joined Auction Rooms</h2>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {joinedAuctions.map((a) => renderAuctionCard(a, false))}
            </div>
          </section>
        )}

        {/* Public Rooms */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-sky-400" />
            <h2 className="font-display text-xl font-bold text-white">Public Auction Rooms</h2>
          </div>
          {publicAuctions.length === 0 ? (
            <p className="text-sm text-slate-400">No public auction rooms are currently open.</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {publicAuctions.map((a) => (
                <Card key={a.id} className="flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-bold text-white">{a.auction_name}</h3>
                      <Badge variant="sky">{a.status.toUpperCase()}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Season {a.season} · Code <span className="font-mono text-gold-300">{a.room_code}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      onClick={() => navigate(`/join?code=${encodeURIComponent(a.room_code)}`)}
                    >
                      <Gavel className="h-4 w-4" />
                      Join Room
                    </Button>
                    {a.allow_spectators && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/join?code=${encodeURIComponent(a.room_code)}&spectator=1`)}
                      >
                        <Eye className="h-4 w-4 text-sky-400" />
                        Watch
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppLayout>
  )
}
