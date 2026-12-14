import React, { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, KeyRound, Users } from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { useAuth } from '@/contexts/AuthContext'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import { joinAuctionByCode } from '@/services/auctionService'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'

export function JoinAuctionPage() {
  const { user } = useAuth()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [roomCode, setRoomCode] = useState((searchParams.get('code') ?? '').toUpperCase())
  const [asSpectator, setAsSpectator] = useState(
    searchParams.get('spectator') === '1' || searchParams.get('mode') === 'spectator'
  )
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const redirectTarget = `/join${roomCode || asSpectator ? `?code=${encodeURIComponent(roomCode)}${asSpectator ? '&spectator=1' : ''}` : ''}`

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) {
      navigate(`/auth?redirect=${encodeURIComponent(redirectTarget)}`)
      return
    }
    setError(null)
    setJoining(true)
    try {
      const res = await runWithLoading('Joining auction room...', () =>
        joinAuctionByCode(roomCode.trim(), asSpectator)
      )
      notify({
        title: `Entered room ${res.room_code}`,
        description: `Role: ${res.role.replace('_', ' ')}`,
        variant: 'success',
      })
      const goLive = res.role === 'spectator' && res.status === 'live'
      navigate(goLive ? `/auctions/${res.auction_id}/live` : `/auctions/${res.auction_id}/lobby`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join auction room')
    } finally {
      setJoining(false)
    }
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-lg py-8">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Join Auction Room</CardTitle>
              <CardDescription>
                Enter the 6-character room code shared by your BTPL Auction Administrator.
              </CardDescription>
            </div>
            <KeyRound className="h-6 w-6 text-gold-400" />
          </CardHeader>

          {!user ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                Authentication is required before joining an auction room so your team ownership and bids remain
                verified.
              </p>
              <Link to={`/auth?redirect=${encodeURIComponent(redirectTarget)}`}>
                <Button className="w-full">Sign In or Register to Join</Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleJoin} className="space-y-4">
              <Input
                label="Room Code"
                placeholder="e.g. A4F9B2"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                className="font-mono text-lg tracking-[0.2em] uppercase"
                maxLength={12}
                required
              />

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setAsSpectator(false)}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                    !asSpectator
                      ? 'border-pitch-400 bg-pitch-500/15 text-white'
                      : 'border-stadium-border bg-stadium-deep/80 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <Users className="mt-0.5 h-5 w-5 shrink-0 text-pitch-400" />
                  <div>
                    <p className="text-sm font-semibold text-white">Team Owner</p>
                    <p className="text-xs text-slate-400">Join the lobby for franchise draw & live bidding.</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setAsSpectator(true)}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                    asSpectator
                      ? 'border-sky-400 bg-sky-500/15 text-white'
                      : 'border-stadium-border bg-stadium-deep/80 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <Eye className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
                  <div>
                    <p className="text-sm font-semibold text-white">Spectator (Watch Live)</p>
                    <p className="text-xs text-slate-400">Watch live player reveals & bids read-only.</p>
                  </div>
                </button>
              </div>

              {error && <p className="rounded-xl bg-crimson-500/15 p-3 text-xs text-crimson-400">{error}</p>}

              <Button type="submit" soundEffect="confirm" className="w-full" loading={joining}>
                {asSpectator ? 'Watch Auction as Spectator' : 'Join Auction Lobby'}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </AppLayout>
  )
}
