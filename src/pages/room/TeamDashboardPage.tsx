import { useMemo, useState } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis } from 'recharts'
import { Trophy, Users, Wallet } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { SelectField } from '@/components/ui/Select'
import { formatCurrency } from '@/utils/currency'

const ROLE_COLORS = ['#F59E0B', '#10B981', '#38BDF8', '#A78BFA']

export function TeamDashboardPage() {
  const { snapshot, myTeam } = useAuctionRoom()
  const { auction, teams, squads } = snapshot

  const [selectedTeamId, setSelectedTeamId] = useState(myTeam?.id ?? teams[0]?.id ?? '')
  const activeTeam = teams.find((t) => t.id === selectedTeamId) ?? teams[0] ?? null

  const teamSquad = useMemo(
    () => (activeTeam ? squads.filter((s) => s.team_id === activeTeam.id) : []),
    [squads, activeTeam]
  )

  const spent = activeTeam ? activeTeam.initial_purse - activeTeam.remaining_purse : 0
  const maxSlots = activeTeam ? Math.min(activeTeam.squad_limit, auction.squad_maximum) : auction.squad_maximum
  const remainingSlots = Math.max(0, maxSlots - teamSquad.length)

  const roleChartData = useMemo(() => {
    const counts = { batter: 0, bowler: 0, 'all-rounder': 0, wicketkeeper: 0 }
    for (const s of teamSquad) {
      const r = s.player?.player_role
      if (r && r in counts) counts[r]++
    }
    return Object.entries(counts).map(([name, value]) => ({ name, value }))
  }, [teamSquad])

  const purseData = activeTeam
    ? [
        { name: 'Spent', value: spent },
        { name: 'Remaining', value: activeTeam.remaining_purse },
      ]
    : []

  if (!activeTeam) {
    return (
      <Card>
        <p className="text-sm text-slate-400">No teams configured for this auction yet.</p>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          {activeTeam.logo_url ? (
            <img src={activeTeam.logo_url} alt={activeTeam.team_name} className="h-14 w-14 rounded-2xl object-contain" />
          ) : (
            <div
              className="flex h-14 w-14 items-center justify-center rounded-2xl font-display text-lg font-bold text-white"
              style={{ backgroundColor: activeTeam.theme_color }}
            >
              {activeTeam.team_code}
            </div>
          )}
          <div>
            <h1 className="font-display text-2xl font-bold text-white">{activeTeam.team_name}</h1>
            <p className="text-xs text-slate-400">Franchise Purse, Squad Slots & Composition Analytics</p>
          </div>
        </div>

        <div className="w-full sm:w-64">
          <SelectField
            label="Inspect Team"
            value={activeTeam.id}
            onChange={(e) => setSelectedTeamId(e.target.value)}
            options={teams.map((t) => ({ value: t.id, label: `${t.team_name} (${t.team_code})` }))}
          />
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <Wallet className="h-3.5 w-3.5 text-gold-400" /> Initial Purse
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-white">
            {formatCurrency(activeTeam.initial_purse, auction.currency)}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-400">Remaining Purse</p>
          <p className="mt-2 font-display text-2xl font-bold text-pitch-400">
            {formatCurrency(activeTeam.remaining_purse, auction.currency)}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-400">Amount Spent</p>
          <p className="mt-2 font-display text-2xl font-bold text-gold-300">
            {formatCurrency(spent, auction.currency)}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-sky-400" /> Squad Slots
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-white">
            {teamSquad.length} / {maxSlots}{' '}
            <span className="text-xs font-normal text-slate-400">({remainingSlots} open)</span>
          </p>
        </Card>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Purse Utilization</CardTitle>
              <CardDescription>Spent vs remaining franchise budget</CardDescription>
            </div>
          </CardHeader>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={purseData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={4}>
                  <Cell fill="#F59E0B" />
                  <Cell fill="#10B981" />
                </Pie>
                <Tooltip formatter={(val) => formatCurrency(Number(val), auction.currency)} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Squad Role Distribution</CardTitle>
              <CardDescription>Players purchased by playing role</CardDescription>
            </div>
          </CardHeader>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={roleChartData}>
                <XAxis dataKey="name" stroke="#94A3B8" fontSize={12} />
                <YAxis stroke="#94A3B8" fontSize={12} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                  {roleChartData.map((entry, idx) => (
                    <Cell key={entry.name} fill={ROLE_COLORS[idx % ROLE_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Purchased Players Table */}
      <Card className="space-y-3">
        <CardHeader className="mb-0">
          <div>
            <CardTitle>Purchased Squad ({teamSquad.length})</CardTitle>
            <CardDescription>Verified roster recorded in PostgreSQL `team_squad`</CardDescription>
          </div>
          <Trophy className="h-5 w-5 text-gold-400" />
        </CardHeader>
        {teamSquad.length === 0 ? (
          <p className="text-sm text-slate-400">No players acquired yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {teamSquad.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3"
              >
                <div>
                  <p className="font-semibold text-white">{entry.player?.player_name}</p>
                  <p className="text-xs capitalize text-slate-400">
                    {entry.player?.player_role} · {entry.player?.nationality}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-sm font-bold text-gold-300">
                    {formatCurrency(entry.purchase_price, auction.currency)}
                  </p>
                  <Badge variant="pitch">{entry.purchase_type}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
