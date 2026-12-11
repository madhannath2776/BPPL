import { useAuctionRoom } from './AuctionRoomShell'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { formatCurrency } from '@/utils/currency'

export function TeamPursePage() {
  const { snapshot } = useAuctionRoom()
  const { auction, teams, squads } = snapshot

  return (
    <Card className="space-y-4">
      <CardHeader>
        <div>
          <CardTitle>Team Purse & Budget Tracker</CardTitle>
          <CardDescription>Live remaining purses, spent totals, and mandatory slot reserves across all teams.</CardDescription>
        </div>
      </CardHeader>

      <div className="space-y-3">
        {teams.map((t) => {
          const count = squads.filter((s) => s.team_id === t.id).length
          const spent = t.initial_purse - t.remaining_purse
          const pct = t.initial_purse > 0 ? Math.round((t.remaining_purse / t.initial_purse) * 100) : 0
          const mandatoryLeft = Math.max(0, auction.squad_minimum - count)
          const reserve = mandatoryLeft * auction.min_base_price
          const maxBid = Math.max(0, t.remaining_purse - Math.max(0, mandatoryLeft - 1) * auction.min_base_price)

          return (
            <div key={t.id} className="rounded-2xl border border-stadium-border bg-stadium-deep/80 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-9 w-9 items-center justify-center rounded-lg font-display text-xs font-bold text-white"
                    style={{ backgroundColor: t.theme_color }}
                  >
                    {t.team_code}
                  </span>
                  <div>
                    <p className="font-semibold text-white">{t.team_name}</p>
                    <p className="text-xs text-slate-400">
                      Squad {count}/{Math.min(t.squad_limit, auction.squad_maximum)} · Mandatory reserve:{' '}
                      {formatCurrency(reserve, auction.currency)}
                    </p>
                  </div>
                </div>
                <div className="text-right text-xs">
                  <p className="font-mono text-base font-bold text-pitch-400">
                    {formatCurrency(t.remaining_purse, auction.currency)} left
                  </p>
                  <p className="text-slate-400">
                    Spent {formatCurrency(spent, auction.currency)} · Max Next Bid:{' '}
                    {formatCurrency(maxBid, auction.currency)}
                  </p>
                </div>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-stadium-surface">
                <div className="h-full bg-gradient-to-r from-pitch-500 to-gold-400" style={{ width: `${pct}%` }} />
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
