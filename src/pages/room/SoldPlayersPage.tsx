import { useMemo, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Badge } from '@/components/ui/Badge'
import { formatCurrency } from '@/utils/currency'

export function SoldPlayersPage() {
  const { snapshot } = useAuctionRoom()
  const { auction, auctionPlayers, squads } = snapshot
  const [search, setSearch] = useState('')

  const sold = useMemo(() => {
    const q = search.trim().toLowerCase()
    const squadTypeByAp = new Map(squads.map((s) => [s.auction_player_id, s.purchase_type]))

    return auctionPlayers
      .filter((ap) => ap.auction_status === 'sold')
      .filter(
        (ap) =>
          !q ||
          ap.player?.player_name.toLowerCase().includes(q) ||
          ap.winning_team?.team_name.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const aType = squadTypeByAp.get(a.id)
        const bType = squadTypeByAp.get(b.id)
        const aRank = aType === 'retention' ? 0 : 1
        const bRank = bType === 'retention' ? 0 : 1
        if (aRank !== bRank) return aRank - bRank
        return (a.nomination_order ?? Number.MAX_SAFE_INTEGER) - (b.nomination_order ?? Number.MAX_SAFE_INTEGER)
      })
  }, [auctionPlayers, squads, search])

  return (
    <Card className="space-y-4">
      <CardHeader>
        <div>
          <CardTitle>Sold Players ({sold.length})</CardTitle>
          <CardDescription>Confirmed winning teams and final hammer prices.</CardDescription>
        </div>
        <Sparkles className="h-6 w-6 text-pitch-400" />
      </CardHeader>

      <Input
        placeholder="Filter by player or winning team..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="max-w-sm"
      />

      {sold.length === 0 ? (
        <p className="text-sm text-slate-400">No players have been sold yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {sold.map((ap) => {
            const purchaseType = squads.find((s) => s.auction_player_id === ap.id)?.purchase_type
            return (
              <div
                key={ap.id}
                className="flex items-center justify-between rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3.5"
              >
                <div>
                  <p className="font-semibold text-white">{ap.player?.player_name}</p>
                  <p className="text-xs capitalize text-slate-400">
                    {ap.player?.player_role} · {ap.winning_team?.team_name ?? 'Team'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-bold text-pitch-400">
                    {formatCurrency(ap.final_price ?? 0, auction.currency)}
                  </p>
                  {purchaseType === 'retention' ? (
                    <Badge variant="gold">RETAINED</Badge>
                  ) : (
                    <>
                      <Badge variant="pitch">SOLD</Badge>
                      {purchaseType === 'RTM' && (
                        <Badge variant="gold" className="ml-1">RTM</Badge>
                      )}
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}
