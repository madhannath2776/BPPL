import { History } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'

export function AuctionHistoryPage() {
  const { snapshot } = useAuctionRoom()
  const { recentEvents, teams, auctionPlayers } = snapshot

  const getTeamName = (id: string | null) => teams.find((t) => t.id === id)?.team_name
  const getPlayerName = (id: string | null) =>
    auctionPlayers.find((ap) => ap.player_id === id)?.player?.player_name

  return (
    <Card className="space-y-4">
      <CardHeader>
        <div>
          <CardTitle>Auction Event History</CardTitle>
          <CardDescription>Immutable chronological ledger of nominations, bids, sales, and reversals.</CardDescription>
        </div>
        <History className="h-6 w-6 text-gold-400" />
      </CardHeader>

      {recentEvents.length === 0 ? (
        <p className="text-sm text-slate-400">No events recorded yet.</p>
      ) : (
        <div className="space-y-2">
          {recentEvents.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-col gap-2 rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <Badge variant="slate" className="font-mono">
                  #{ev.sequence_number}
                </Badge>
                <Badge
                  variant={
                    ev.event_type === 'PLAYER_SOLD'
                      ? 'pitch'
                      : ev.event_type === 'PLAYER_UNSOLD'
                      ? 'crimson'
                      : 'gold'
                  }
                >
                  {ev.event_type}
                </Badge>
                {getPlayerName(ev.player_id) && (
                  <span className="font-semibold text-white">{getPlayerName(ev.player_id)}</span>
                )}
                {getTeamName(ev.team_id) && (
                  <span className="text-xs text-gold-300">· {getTeamName(ev.team_id)}</span>
                )}
              </div>
              <span className="text-xs text-slate-400">{new Date(ev.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
