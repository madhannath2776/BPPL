import { useMemo } from 'react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BarChart3, Download } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { formatCurrency } from '@/utils/currency'

export function ReportsPage() {
  const { snapshot } = useAuctionRoom()
  const { auction, teams, auctionPlayers, squads } = snapshot

  const soldPlayers = auctionPlayers.filter((ap) => ap.auction_status === 'sold')
  const unsoldPlayers = auctionPlayers.filter((ap) => ap.auction_status === 'unsold')
  const totalSpend = squads.reduce((sum, s) => sum + s.purchase_price, 0)

  const topBuys = useMemo(
    () =>
      [...soldPlayers]
        .sort((a, b) => (b.final_price ?? 0) - (a.final_price ?? 0))
        .slice(0, 8),
    [soldPlayers]
  )

  const teamSpendChart = teams.map((t) => ({
    code: t.team_code,
    spent: t.initial_purse - t.remaining_purse,
    remaining: t.remaining_purse,
  }))

  const exportReportJson = () => {
    const report = {
      generatedAt: new Date().toISOString(),
      auction,
      summary: {
        totalPlayers: auctionPlayers.length,
        soldCount: soldPlayers.length,
        unsoldCount: unsoldPlayers.length,
        totalSpend,
      },
      teams,
      squads,
    }
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `btpl-report-${auction.room_code}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <BarChart3 className="h-6 w-6 text-gold-400" />
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Auction Reports & Statistics</h1>
            <p className="text-xs text-slate-400">Verified spending metrics, top signings, and exportable reports.</p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={exportReportJson}>
          <Download className="h-4 w-4" />
          Export JSON Report
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <p className="text-xs text-slate-400">Total Players</p>
          <p className="mt-1 font-display text-3xl font-bold text-white">{auctionPlayers.length}</p>
        </Card>
        <Card>
          <p className="text-xs text-slate-400">Sold</p>
          <p className="mt-1 font-display text-3xl font-bold text-pitch-400">{soldPlayers.length}</p>
        </Card>
        <Card>
          <p className="text-xs text-slate-400">Unsold</p>
          <p className="mt-1 font-display text-3xl font-bold text-crimson-400">{unsoldPlayers.length}</p>
        </Card>
        <Card>
          <p className="text-xs text-slate-400">Total Auction Spend</p>
          <p className="mt-1 font-display text-2xl font-bold text-gold-300">
            {formatCurrency(totalSpend, auction.currency)}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Team Spend Comparison</CardTitle>
              <CardDescription>Total spent per franchise</CardDescription>
            </div>
          </CardHeader>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={teamSpendChart}>
                <XAxis dataKey="code" stroke="#94A3B8" fontSize={12} />
                <YAxis stroke="#94A3B8" fontSize={12} />
                <Tooltip formatter={(val) => formatCurrency(Number(val), auction.currency)} />
                <Bar dataKey="spent" fill="#F59E0B" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="space-y-3">
          <CardHeader className="mb-0">
            <div>
              <CardTitle>Top Signings</CardTitle>
              <CardDescription>Highest value acquisitions</CardDescription>
            </div>
          </CardHeader>
          {topBuys.length === 0 ? (
            <p className="text-sm text-slate-400">No sales recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {topBuys.map((ap, i) => (
                <div
                  key={ap.id}
                  className="flex items-center justify-between rounded-xl bg-stadium-deep/80 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-white">
                    #{i + 1} {ap.player?.player_name}{' '}
                    <span className="text-slate-400">({ap.winning_team?.team_code})</span>
                  </span>
                  <span className="font-mono font-bold text-gold-300">
                    {formatCurrency(ap.final_price ?? 0, auction.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
