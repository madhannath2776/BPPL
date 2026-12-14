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
  const [asSpectator, setAsSpectator] = useState(false)
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) {
      navigate(`/auth?redirect=${encodeURIComponent(`/join?code=${roomCode}`)}`)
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
      navigate(`/auctions/${res.auction_id}/lobby`)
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
              <Link to={`/auth?redirect=${encodeURIComponent(`/join?code=${roomCode}`)}`}>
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

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-stadium-border bg-stadium-deep/80 p-3.5">
                <div className="flex items-center gap-3">
                  {asSpectator ? (
                    <Eye className="h-5 w-5 text-sky-400" />
                  ) : (
                    <Users className="h-5 w-5 text-pitch-400" />
                  )}
                  <div>
                    <p className="text-sm font-semibold text-white">Join as Spectator</p>
                    <p className="text-xs text-slate-400">
                      Watch live bidding without placing bids (only if enabled by host).
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={asSpectator}
                  onChange={(e) => setAsSpectator(e.target.checked)}
                  className="h-4 w-4 accent-amber-400"
                />
              </label>

              {error && <p className="rounded-xl bg-crimson-500/15 p-3 text-xs text-crimson-400">{error}</p>}

              <Button type="submit" soundEffect="confirm" className="w-full" loading={joining}>
                Join Auction Lobby
              </Button>
            </form>
          )}
        </Card>
      </div>
    </AppLayout>
  )
}
