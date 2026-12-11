import React, { useState } from 'react'
import { Plus, Trash2, Upload, Users } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { createTeam, deleteTeam } from '@/services/auctionService'
import { uploadMediaFile } from '@/services/storageService'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { formatCurrency } from '@/utils/currency'
import { DEFAULT_IPL_TEAMS } from '@/constants/defaultTeams'

export function TeamManagementPage() {
  const { snapshot, isAdmin, resync } = useAuctionRoom()
  const { user } = useAuth()
  const { notify } = useToast()
  const { auction, teams, members } = snapshot

  const [teamName, setTeamName] = useState('')
  const [teamCode, setTeamCode] = useState('')
  const [themeColor, setThemeColor] = useState('#F59E0B')
  const [purse, setPurse] = useState(auction.initial_purse)
  const [squadLimit, setSquadLimit] = useState(auction.squad_maximum)
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [creating, setCreating] = useState(false)

  const canEdit = isAdmin && ['draft', 'lobby'].includes(auction.status)

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !teamName.trim() || !teamCode.trim()) return
    if (teams.length >= auction.max_teams) {
      notify({ title: `Max ${auction.max_teams} teams allowed`, variant: 'error' })
      return
    }
    setCreating(true)
    try {
      let logoUrl: string | null = null
      if (logoFile) {
        logoUrl = await uploadMediaFile({
          bucket: 'team-logos',
          userId: user.id,
          file: logoFile,
          slug: teamCode.trim(),
        })
      }
      await createTeam({
        auction_id: auction.id,
        team_name: teamName.trim(),
        team_code: teamCode.trim().toUpperCase(),
        theme_color: themeColor,
        logo_url: logoUrl,
        initial_purse: purse,
        squad_limit: squadLimit,
      })
      setTeamName('')
      setTeamCode('')
      setLogoFile(null)
      await resync()
      notify({ title: 'Team created', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Could not create team',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async (teamId: string) => {
    try {
      await deleteTeam(teamId)
      await resync()
      notify({ title: 'Team deleted', variant: 'info' })
    } catch (err) {
      notify({
        title: 'Failed to delete team',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  const handleLoadDefaultTeams = async () => {
    setCreating(true)
    try {
      const existingCodes = new Set(teams.map((t) => t.team_code.toUpperCase()))
      const toCreate = DEFAULT_IPL_TEAMS.filter((t) => !existingCodes.has(t.team_code.toUpperCase()))
      for (const t of toCreate) {
        await createTeam({
          auction_id: auction.id,
          team_name: t.team_name,
          team_code: t.team_code,
          theme_color: t.theme_color,
          logo_url: t.logo_url,
          initial_purse: auction.initial_purse,
          squad_limit: auction.squad_maximum,
        })
      }
      await resync()
      notify({
        title: `Loaded ${toCreate.length} Default IPL Team(s)`,
        variant: 'success',
      })
    } catch (err) {
      notify({
        title: 'Could not load default teams',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-6">
      {canEdit && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Add Franchise Team</CardTitle>
              <CardDescription>
                Teams can be added or removed before the auction goes live ({teams.length}/{auction.max_teams}).
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" loading={creating} onClick={() => void handleLoadDefaultTeams()}>
                Load 15 Default IPL Teams
              </Button>
              <Users className="h-6 w-6 text-gold-400" />
            </div>
          </CardHeader>
          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <div className="sm:col-span-2">
              <Input
                label="Team Name"
                placeholder="e.g. Bengaluru Titans"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                required
              />
            </div>
            <Input
              label="Code"
              placeholder="BT"
              maxLength={6}
              value={teamCode}
              onChange={(e) => setTeamCode(e.target.value.toUpperCase())}
              required
            />
            <Input
              label="Initial Purse"
              type="number"
              value={purse}
              onChange={(e) => setPurse(Number(e.target.value))}
              required
            />
            <Input
              label="Squad Limit"
              type="number"
              value={squadLimit}
              onChange={(e) => setSquadLimit(Number(e.target.value))}
              required
            />
            <div className="flex flex-col justify-end gap-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">Theme & Logo</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={themeColor}
                  onChange={(e) => setThemeColor(e.target.value)}
                  className="h-10 w-11 rounded-lg border border-stadium-border bg-transparent"
                />
                <label className="flex h-10 flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl border border-stadium-border bg-stadium-deep px-2 text-xs text-slate-200">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{logoFile ? 'Selected' : 'Logo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </div>
            <div className="sm:col-span-3 lg:col-span-6 flex justify-end">
              <Button type="submit" loading={creating}>
                <Plus className="h-4 w-4" />
                Create Team
              </Button>
            </div>
          </form>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {teams.map((t) => {
          const owners = members.filter((m) => m.team_id === t.id)
          return (
            <Card key={t.id} className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  {t.logo_url ? (
                    <img src={t.logo_url} alt={t.team_name} className="h-12 w-12 rounded-xl object-contain" />
                  ) : (
                    <div
                      className="flex h-12 w-12 items-center justify-center rounded-xl font-display text-sm font-bold text-white"
                      style={{ backgroundColor: t.theme_color }}
                    >
                      {t.team_code}
                    </div>
                  )}
                  <div>
                    <h3 className="font-display text-lg font-bold text-white">{t.team_name}</h3>
                    <p className="text-xs text-slate-400">
                      Owners: {owners.map((o) => o.profile?.display_name ?? 'Owner').join(', ') || 'Unassigned'}
                    </p>
                  </div>
                </div>
                {canEdit && (
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => void handleDelete(t.id)}
                    className="h-8 w-8 text-crimson-400"
                    aria-label={`Delete ${t.team_name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-xl bg-stadium-deep/80 p-3 text-xs">
                <div>
                  <span className="text-slate-400">Remaining Purse</span>
                  <p className="font-semibold text-gold-300">{formatCurrency(t.remaining_purse, auction.currency)}</p>
                </div>
                <div>
                  <span className="text-slate-400">Squad Limit</span>
                  <p className="font-semibold text-white">{t.squad_limit}</p>
                </div>
              </div>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
