import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CheckCircle2,
  Copy,
  Eye,
  Gavel,
  Play,
  Shield,
  UserMinus,
  Users,
} from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import {
  assignMemberTeam,
  openAuctionLobby,
  removeAuctionMember,
  setMemberReady,
  startAuction,
  updateAuctionSettings,
} from '@/services/auctionService'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { formatCurrency } from '@/utils/currency'

export function LobbyPage() {
  const { snapshot, presenceUsers, myMember, isAdmin, resync } = useAuctionRoom()
  const { notify } = useToast()
  const navigate = useNavigate()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  const { auction, teams, members, auctionPlayers } = snapshot
  const onlineIds = useMemo(() => new Set(presenceUsers.map((p) => p.user_id)), [presenceUsers])
  const inviteLink = `${window.location.origin}/join?code=${encodeURIComponent(auction.room_code)}`

  const copyValue = async (val: string, label: string) => {
    await navigator.clipboard.writeText(val)
    notify({ title: `${label} copied`, variant: 'success' })
  }

  const handleToggleReady = async () => {
    if (!myMember) return
    setBusyId('ready')
    try {
      await setMemberReady(auction.id, !myMember.is_ready)
      await resync()
    } catch (err) {
      notify({
        title: 'Could not update ready state',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleAssignTeam = async (memberId: string, teamId: string) => {
    setBusyId(memberId)
    try {
      await assignMemberTeam(auction.id, memberId, teamId || null)
      await resync()
      notify({ title: 'Team assignment updated', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Assignment failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleRemoveMember = async (memberId: string) => {
    setBusyId(memberId)
    try {
      await removeAuctionMember(auction.id, memberId)
      await resync()
      notify({ title: 'Participant removed', variant: 'info' })
    } catch (err) {
      notify({
        title: 'Could not remove participant',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleToggleSpectators = async () => {
    try {
      await updateAuctionSettings(auction.id, { allow_spectators: !auction.allow_spectators })
      await resync()
      notify({
        title: `Spectators ${!auction.allow_spectators ? 'enabled' : 'disabled'}`,
        variant: 'success',
      })
    } catch (err) {
      notify({
        title: 'Failed to update spectator setting',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  const handleStartAuction = async () => {
    setStarting(true)
    try {
      await startAuction(auction.id)
      await resync()
      notify({ title: 'Auction is LIVE!', variant: 'success' })
      navigate(`/auctions/${auction.id}/live`)
    } catch (err) {
      notify({
        title: 'Cannot start auction',
        description: err instanceof Error ? err.message : 'Requirements not met',
        variant: 'error',
      })
    } finally {
      setStarting(false)
    }
  }

  const handleOpenLobby = async () => {
    try {
      await openAuctionLobby(auction.id)
      await resync()
      notify({ title: 'Lobby is now open for participants', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Failed to open lobby',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Room Banner */}
      <Card className="border-gold-400/30 bg-gradient-to-r from-stadium-surface via-stadium-navy to-stadium-surface">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="gold">BTPL MULTIPLAYER LOBBY</Badge>
              <Badge variant={auction.status === 'live' ? 'pitch' : 'sky'}>{auction.status.toUpperCase()}</Badge>
              <Badge variant="slate">
                <Users className="h-3 w-3" /> {members.length} Joined · {onlineIds.size} Online
              </Badge>
            </div>
            <h1 className="mt-2 font-display text-3xl font-bold text-white">{auction.auction_name}</h1>
            <p className="text-sm text-slate-400">
              {teams.length} Teams · {auctionPlayers.length} Players in Catalogue · Purse{' '}
              {formatCurrency(auction.initial_purse, auction.currency)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-xl border border-gold-400/35 bg-stadium-deep px-4 py-2">
              <span className="block text-[10px] uppercase tracking-wider text-slate-400">Room Code</span>
              <span className="font-mono text-xl font-bold tracking-widest text-gold-300">{auction.room_code}</span>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void copyValue(auction.room_code, 'Room code')}>
              <Copy className="h-4 w-4" />
              Code
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void copyValue(inviteLink, 'Invite link')}>
              <Copy className="h-4 w-4" />
              Invite Link
            </Button>
            {myMember && (
              <Button
                variant={myMember.is_ready ? 'pitch' : 'outline'}
                size="sm"
                loading={busyId === 'ready'}
                onClick={() => void handleToggleReady()}
              >
                <CheckCircle2 className="h-4 w-4" />
                {myMember.is_ready ? 'Ready' : 'Mark Ready'}
              </Button>
            )}
            {auction.status === 'live' ? (
              <Button onClick={() => navigate(`/auctions/${auction.id}/live`)}>
                <Gavel className="h-4 w-4" />
                Enter Live Auction
              </Button>
            ) : (
              isAdmin && (
                <>
                  {auction.status === 'draft' && (
                    <Button variant="secondary" onClick={() => void handleOpenLobby()}>
                      Open Lobby
                    </Button>
                  )}
                  <Button variant="pitch" loading={starting} onClick={() => void handleStartAuction()}>
                    <Play className="h-4 w-4" />
                    Start Auction
                  </Button>
                </>
              )
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Participants & Team Assignments */}
        <Card className="lg:col-span-2 space-y-4">
          <CardHeader className="mb-1">
            <div>
              <CardTitle>Participants & Team Assignments</CardTitle>
              <CardDescription>
                {isAdmin
                  ? 'Assign each participant to a franchise or remove unauthorized joiners.'
                  : 'Waiting for the administrator to finalize team assignments and start the auction.'}
              </CardDescription>
            </div>
            {isAdmin && (
              <Button size="sm" variant="secondary" onClick={() => void handleToggleSpectators()}>
                <Eye className="h-4 w-4" />
                Spectators: {auction.allow_spectators ? 'Enabled' : 'Disabled'}
              </Button>
            )}
          </CardHeader>

          <div className="space-y-2.5">
            {members.map((m) => {
              const isOnline = onlineIds.has(m.user_id)
              const assignedTeam = teams.find((t) => t.id === m.team_id)
              return (
                <div
                  key={m.id}
                  className="flex flex-col gap-3 rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        isOnline ? 'bg-pitch-400 shadow-[0_0_8px_#10B981]' : 'bg-slate-600'
                      }`}
                      title={isOnline ? 'Online' : 'Offline'}
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">
                          {m.profile?.display_name ?? m.profile?.email ?? 'Participant'}
                        </span>
                        <Badge variant={m.role === 'admin' ? 'gold' : m.role === 'spectator' ? 'sky' : 'pitch'}>
                          {m.role === 'admin' && <Shield className="h-3 w-3" />}
                          {m.role.replace('_', ' ')}
                        </Badge>
                        {m.is_ready && <Badge variant="pitch">Ready</Badge>}
                      </div>
                      <p className="text-xs text-slate-400">
                        {assignedTeam ? `Assigned: ${assignedTeam.team_name}` : 'No team assigned'}
                      </p>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-2">
                      <select
                        value={m.team_id ?? ''}
                        disabled={busyId === m.id}
                        onChange={(e) => void handleAssignTeam(m.id, e.target.value)}
                        aria-label="Assign team"
                        className="h-9 rounded-xl border border-stadium-border bg-stadium-surface px-2.5 text-xs text-slate-100"
                      >
                        <option value="">— Unassigned —</option>
                        {teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.team_name} ({t.team_code})
                          </option>
                        ))}
                      </select>
                      {m.role !== 'admin' && (
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={busyId === m.id}
                          onClick={() => void handleRemoveMember(m.id)}
                          aria-label="Remove participant"
                          className="h-9 w-9 text-crimson-400 hover:bg-crimson-500/15"
                        >
                          <UserMinus className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </Card>

        {/* Franchises Overview */}
        <Card className="space-y-4">
          <CardHeader className="mb-1">
            <div>
              <CardTitle>Franchises ({teams.length})</CardTitle>
              <CardDescription>Team purses & assigned owners.</CardDescription>
            </div>
          </CardHeader>

          <div className="space-y-2.5">
            {teams.map((t) => {
              const owner = members.find((m) => m.team_id === t.id)
              return (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {t.logo_url ? (
                      <img src={t.logo_url} alt={t.team_name} className="h-9 w-9 rounded-lg object-contain" />
                    ) : (
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-display text-xs font-bold text-white"
                        style={{ backgroundColor: t.theme_color }}
                      >
                        {t.team_code}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{t.team_name}</p>
                      <p className="truncate text-xs text-slate-400">
                        {owner ? owner.profile?.display_name ?? 'Assigned' : 'Open slot'}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-gold-300">
                    {formatCurrency(t.remaining_purse, auction.currency)}
                  </span>
                </div>
              )
            })}
          </div>
        </Card>
      </div>
    </div>
  )
}
