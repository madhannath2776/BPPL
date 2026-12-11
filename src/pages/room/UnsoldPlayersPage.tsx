import { useState } from 'react'
import { RotateCw, Ban } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { reauctionUnsoldPlayer, withdrawPlayer } from '@/services/auctionService'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { formatCurrency } from '@/utils/currency'

export function UnsoldPlayersPage() {
  const { snapshot, isAdmin, resync } = useAuctionRoom()
  const { notify } = useToast()
  const { auction, auctionPlayers } = snapshot
  const [busyId, setBusyId] = useState<string | null>(null)

  const unsold = auctionPlayers.filter((ap) => ap.auction_status === 'unsold')

  const handleReauction = async (apId: string) => {
    setBusyId(apId)
    try {
      await reauctionUnsoldPlayer(auction.id, apId)
      await resync()
      notify({ title: 'Player returned to available pool for re-auction', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Re-auction failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleWithdraw = async (apId: string) => {
    setBusyId(apId)
    try {
      await withdrawPlayer(auction.id, apId)
      await resync()
      notify({ title: 'Player withdrawn from auction', variant: 'info' })
    } catch (err) {
      notify({
        title: 'Withdraw failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card className="space-y-4">
      <CardHeader>
        <div>
          <CardTitle>Unsold Players ({unsold.length})</CardTitle>
          <CardDescription>
            Unsold players remain preserved. Admins may manually return them to the available pool for re-auction.
          </CardDescription>
        </div>
      </CardHeader>

      {unsold.length === 0 ? (
        <p className="text-sm text-slate-400">No unsold players.</p>
      ) : (
        <div className="space-y-2.5">
          {unsold.map((ap) => (
            <div
              key={ap.id}
              className="flex flex-col gap-3 rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white">{ap.player?.player_name}</span>
                  <Badge variant="crimson">UNSOLD</Badge>
                </div>
                <p className="text-xs text-slate-400">
                  {ap.player?.player_role} · Base: {formatCurrency(ap.player?.base_price ?? 0, auction.currency)}
                </p>
              </div>
              {isAdmin && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyId === ap.id}
                    onClick={() => void handleReauction(ap.id)}
                  >
                    <RotateCw className="h-4 w-4" />
                    Re-Auction
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busyId === ap.id}
                    onClick={() => void handleWithdraw(ap.id)}
                  >
                    <Ban className="h-4 w-4" />
                    Withdraw
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
