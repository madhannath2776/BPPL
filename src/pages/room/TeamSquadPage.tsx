import { useState } from 'react'
import { useAuctionRoom } from './AuctionRoomShell'
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card'
import { SelectField } from '@/components/ui/Select'
import { Badge } from '@/components/ui/Badge'
import { formatCurrency } from '@/utils/currency'

export function TeamSquadPage() {
  const { snapshot, myTeam } = useAuctionRoom()
  const { auction, teams, squads } = snapshot
  const [teamId, setTeamId] = useState(myTeam?.id ?? teams[0]?.id ?? '')

  const activeTeam = teams.find((t) => t.id === teamId) ?? teams[0]
  const roster = squads.filter((s) => s.team_id === activeTeam?.id)

  return (
    <Card className="space-y-4">
      <CardHeader>
        <div>
          <CardTitle>Team Squad Roster</CardTitle>
          <CardDescription>Full player list, role breakdown, and acquisition method.</CardDescription>
        </div>
        <div className="w-60">
          <SelectField
            value={activeTeam?.id ?? ''}
            onChange={(e) => setTeamId(e.target.value)}
            options={teams.map((t) => ({ value: t.id, label: t.team_name }))}
          />
        </div>
      </CardHeader>

      {roster.length === 0 ? (
        <p className="text-sm text-slate-400">This team has not acquired any players yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-stadium-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-stadium-charcoal text-slate-300">
              <tr>
                <th className="px-4 py-3">Player</th>
                <th className="px-4 py-3">Nationality</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stadium-border/60">
              {roster.map((item) => (
                <tr key={item.id} className="bg-stadium-deep/60">
                  <td className="px-4 py-3 font-semibold text-white">{item.player?.player_name}</td>
                  <td className="px-4 py-3 text-slate-300">{item.player?.nationality}</td>
                  <td className="px-4 py-3 capitalize text-slate-300">{item.player?.player_role}</td>
                  <td className="px-4 py-3">
                    <Badge variant="gold">{item.purchase_type}</Badge>
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-pitch-400">
                    {formatCurrency(item.purchase_price, auction.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
