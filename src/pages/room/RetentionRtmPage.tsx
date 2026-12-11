import React, { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { exerciseRtm, retainPlayer } from '@/services/auctionService'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { SelectField } from '@/components/ui/Select'
import { formatCurrency } from '@/utils/currency'

export function RetentionRtmPage() {
  const { snapshot, isAdmin, resync } = useAuctionRoom()
  const { notify } = useToast()
  const { auction, teams, auctionPlayers, squads } = snapshot

  const available = auctionPlayers.filter((ap) => ap.auction_status === 'available')
  const soldAuction = auctionPlayers.filter((ap) => ap.auction_status === 'sold')

  const [retPlayerId, setRetPlayerId] = useState(available[0]?.id ?? '')
  const [retTeamId, setRetTeamId] = useState(teams[0]?.id ?? '')
  const [retPrice, setRetPrice] = useState(auction.min_base_price)

  const [rtmPlayerId, setRtmPlayerId] = useState(soldAuction[0]?.id ?? '')
  const [rtmTeamId, setRtmTeamId] = useState(teams[0]?.id ?? '')
  const [busy, setBusy] = useState(false)

  const handleRetain = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!retPlayerId || !retTeamId) return
    setBusy(true)
    try {
      await retainPlayer(auction.id, retPlayerId, retTeamId, retPrice)
      await resync()
      notify({ title: 'Player retained successfully', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Retention failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleRtm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!rtmPlayerId || !rtmTeamId) return
    setBusy(true)
    try {
      await exerciseRtm(auction.id, rtmPlayerId, rtmTeamId)
      await resync()
      notify({ title: 'RTM exercised successfully', variant: 'success' })
    } catch (err) {
      notify({
        title: 'RTM failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  const retainedEntries = squads.filter((s) => s.purchase_type !== 'auction')

  return (
    <div className="space-y-6">
      {isAdmin && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Player Retention</CardTitle>
                <CardDescription>
                  {auction.retention_enabled
                    ? `Enabled (Max ${auction.max_retained_players} retained per team)`
                    : 'Retention is disabled in Auction Settings.'}
                </CardDescription>
              </div>
              <Sparkles className="h-5 w-5 text-gold-400" />
            </CardHeader>

            <form onSubmit={handleRetain} className="space-y-3">
              <SelectField
                label="Available Player"
                value={retPlayerId}
                onChange={(e) => setRetPlayerId(e.target.value)}
                options={available.map((ap) => ({
                  value: ap.id,
                  label: `${ap.player?.player_name} (${ap.player?.player_role})`,
                }))}
              />
              <SelectField
                label="Retaining Franchise"
                value={retTeamId}
                onChange={(e) => setRetTeamId(e.target.value)}
                options={teams.map((t) => ({ value: t.id, label: t.team_name }))}
              />
              <Input
                label="Retention Price"
                type="number"
                min={0}
                value={retPrice}
                onChange={(e) => setRetPrice(Number(e.target.value))}
              />
              <Button
                type="submit"
                disabled={!auction.retention_enabled || available.length === 0}
                loading={busy}
              >
                Confirm Retention
              </Button>
            </form>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Right to Match (RTM)</CardTitle>
                <CardDescription>
                  {auction.rtm_enabled
                    ? 'Transfer a sold player to an eligible RTM franchise at the hammer price.'
                    : 'RTM is disabled in Auction Settings.'}
                </CardDescription>
              </div>
            </CardHeader>

            <form onSubmit={handleRtm} className="space-y-3">
              <SelectField
                label="Sold Player"
                value={rtmPlayerId}
                onChange={(e) => setRtmPlayerId(e.target.value)}
                options={soldAuction.map((ap) => ({
                  value: ap.id,
                  label: `${ap.player?.player_name} — ${formatCurrency(ap.final_price ?? 0, auction.currency)}`,
                }))}
              />
              <SelectField
                label="RTM Franchise"
                value={rtmTeamId}
                onChange={(e) => setRtmTeamId(e.target.value)}
                options={teams.map((t) => ({ value: t.id, label: t.team_name }))}
              />
              <Button type="submit" disabled={!auction.rtm_enabled || soldAuction.length === 0} loading={busy}>
                Exercise RTM
              </Button>
            </form>
          </Card>
        </div>
      )}

      <Card className="space-y-3">
        <CardTitle>Retained & RTM Acquisitions ({retainedEntries.length})</CardTitle>
        {retainedEntries.length === 0 ? (
          <p className="text-sm text-slate-400">No retentions or RTM transfers recorded yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {retainedEntries.map((r) => (
              <div key={r.id} className="rounded-xl border border-stadium-border bg-stadium-deep p-3 text-xs">
                <p className="font-semibold text-white">{r.player?.player_name}</p>
                <p className="text-slate-400">
                  {r.team?.team_name} · {r.purchase_type.toUpperCase()} ·{' '}
                  {formatCurrency(r.purchase_price, auction.currency)}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
