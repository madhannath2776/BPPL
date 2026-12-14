import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useSafeNavigate } from '@/hooks/useSafeNavigate'
import {
  CheckCircle2,
  Copy,
  Eye,
  Gavel,
  Lock,
  Play,
  RotateCcw,
  Shield,
  Shuffle,
  Sparkles,
  UserMinus,
  Users,
} from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import {
  confirmLockTeamAllocation,
  openAuctionLobby,
  removeAuctionMember,
  resetAuctionRoom,
  setMemberReady,
  shuffleAssignTeams,
  startAuction,
  updateAuctionSettings,
} from '@/services/auctionService'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { formatCurrency } from '@/utils/currency'
import { getRetentionProgress } from '@/utils/auctionRules'

export function LobbyPage() {
  const {
    snapshot,
    presenceUsers,
    myMember,
    myTeam,
    isAdmin,
    shuffledAllocations,
    shuffledAtVersion,
    broadcastTeamShuffle,
    resync,
  } = useAuctionRoom()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const navigate = useSafeNavigate()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [revealedCount, setRevealedCount] = useState(0)

  const { auction, teams = [], members = [], auctionPlayers = [], squads = [] } = snapshot
  const onlineIds = useMemo(() => new Set(presenceUsers.map((p) => p.user_id)), [presenceUsers])
  const inviteLink = `${window.location.origin}/join?code=${encodeURIComponent(auction.room_code)}`
  const spectatorLink = `${window.location.origin}/join?code=${encodeURIComponent(auction.room_code)}&spectator=1`
  const spectatorCount = useMemo(
    () => members.filter((m) => m.membership_status === 'active' && m.role === 'spectator').length,
    [members]
  )
  const isLocked = Boolean(auction.team_allocation_locked)
  const prevStatusRef = useRef(auction.status)

  const retentionProgress = useMemo(
    () => getRetentionProgress(auction, teams, members, squads),
    [auction, teams, members, squads]
  )
  const myTeamRetentionDone = myTeam
    ? retentionProgress.completedTeams.some((t) => t.id === myTeam.id)
    : false

  // Move participants into live auction automatically as soon as status transitions from draft/lobby to live
  useEffect(() => {
    const prev = prevStatusRef.current
    prevStatusRef.current = auction.status
    if ((prev === 'draft' || prev === 'lobby') && auction.status === 'live') {
      notify({
        title: 'Auction Started!',
        description: auction.retention_enabled
          ? 'All teams finished retention — entering Stage 2: Remaining Player Pool.'
          : 'Entering the live auction arena.',
        variant: 'success',
      })
      navigate(`/auctions/${auction.id}/live`)
    }
  }, [auction.status, auction.id, auction.retention_enabled, navigate, notify])

  // Step through shuffled teams one by one when a shuffle event occurs
  useEffect(() => {
    if (shuffledAllocations.length === 0 || shuffledAtVersion === 0) {
      setRevealedCount(0)
      return
    }
    setRevealedCount(1)
    const interval = window.setInterval(() => {
      setRevealedCount((prev) => {
        if (prev >= shuffledAllocations.length) {
          window.clearInterval(interval)
          return prev
        }
        return prev + 1
      })
    }, 550)
    return () => window.clearInterval(interval)
  }, [shuffledAllocations, shuffledAtVersion])

  // Check 1-to-1 team ownership coverage (each team must have exactly 1 active team_owner)
  const oneToOneAssignedCount = useMemo(() => {
    return teams.filter((team) => {
      const owners = members.filter(
        (m) => m.team_id === team.id && m.membership_status === 'active' && m.role === 'team_owner'
      )
      return owners.length === 1
    }).length
  }, [teams, members])

  const allTeamsOneOwnerReady = teams.length > 0 && oneToOneAssignedCount === teams.length
  const eligibleParticipantsCount = useMemo(
    () => members.filter((m) => m.membership_status === 'active' && m.role !== 'spectator' && m.role !== 'admin').length,
    [members]
  )

  const copyValue = async (val: string, label: string) => {
    await navigator.clipboard.writeText(val)
    notify({ title: `${label} copied`, variant: 'success' })
  }

  const handleToggleReady = async () => {
    if (!myMember) return
    setBusyId('ready')
    try {
      await runWithLoading('Updating ready status...', async () => {
        await setMemberReady(auction.id, !myMember.is_ready)
        await resync()
      })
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

  const handleShuffleTeams = async () => {
    setBusyId('shuffle')
    try {
      await runWithLoading('Shuffling all IPL teams randomly...', async () => {
        const result = await shuffleAssignTeams(auction.id)
        await broadcastTeamShuffle(result.allocations)
        await resync()
        notify({
          title: `Shuffled ${result.teams_count} IPL Teams`,
          description: `Assigned ${result.assigned_count} participant(s) 1-to-1. Revealing teams one by one.`,
          variant: 'success',
        })
      })
    } catch (err) {
      notify({
        title: 'Shuffle failed',
        description: err instanceof Error ? err.message : 'Unable to shuffle teams',
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleConfirmLockAllocation = async () => {
    setBusyId('lock')
    try {
      await runWithLoading('Confirming & locking team-owner list...', async () => {
        await confirmLockTeamAllocation(auction.id)
        await resync()
      })
      notify({
        title: 'Team-Owner List Locked',
        description: 'All franchises have exactly one assigned owner for this auction.',
        variant: 'success',
      })
    } catch (err) {
      notify({
        title: 'Cannot lock allocation',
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
      await runWithLoading('Removing participant...', async () => {
        await removeAuctionMember(auction.id, memberId)
        await resync()
      })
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
      await runWithLoading('Updating spectator settings...', async () => {
        await updateAuctionSettings(auction.id, { allow_spectators: !auction.allow_spectators })
        await resync()
      })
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
      await runWithLoading('Starting live auction...', async () => {
        await startAuction(auction.id)
        await resync()
      })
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
      await runWithLoading('Opening auction lobby...', async () => {
        await openAuctionLobby(auction.id)
        await resync()
      })
      notify({ title: 'Lobby is now open for participants', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Failed to open lobby',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  const handleResetAuction = async () => {
    if (!window.confirm('Reset this auction room completely? Old bids, squads, retention marks, events, and team-owner allocations will be cleared, and all teams & players restored to fresh lobby state.')) {
      return
    }
    setBusyId('reset')
    try {
      await runWithLoading('Resetting auction room...', async () => {
        await resetAuctionRoom(auction.id)
        await broadcastTeamShuffle([])
        await resync()
      })
      notify({ title: 'Auction reset cleanly to fresh state', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Reset failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  const visibleRevealedTeams = shuffledAllocations.slice(0, revealedCount)
  const latestRevealed = visibleRevealedTeams[visibleRevealedTeams.length - 1] ?? null

  return (
    <div className="space-y-6">
      {/* Top Room Banner */}
      <Card className="border-gold-400/30 bg-gradient-to-r from-stadium-surface via-stadium-navy to-stadium-surface">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="gold">BTPL MULTIPLAYER LOBBY</Badge>
              <Badge variant={auction.status === 'live' ? 'pitch' : 'sky'}>{auction.status.toUpperCase()}</Badge>
              {isLocked && (
                <Badge variant="pitch">
                  <Lock className="h-3 w-3" /> TEAM LIST LOCKED
                </Badge>
              )}
              <Badge variant="slate">
                <Users className="h-3 w-3" /> {members.length} Joined · {onlineIds.size} Online
              </Badge>
              <Badge variant={auction.allow_spectators ? 'sky' : 'slate'}>
                <Eye className="h-3 w-3" />
                {auction.allow_spectators ? `Spectators On (${spectatorCount})` : 'Spectators Off'}
              </Badge>
            </div>
            <h1 className="mt-2 font-display text-3xl font-bold text-white">{auction.auction_name}</h1>
            <p className="text-sm text-slate-400">
              {teams.length} Teams ({oneToOneAssignedCount}/{teams.length} 1-to-1 owners) · {auctionPlayers.length}{' '}
              Players · Purse {formatCurrency(auction.initial_purse, auction.currency)}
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
            {auction.allow_spectators && (
              <Button variant="outline" size="sm" onClick={() => void copyValue(spectatorLink, 'Spectator link')}>
                <Eye className="h-4 w-4 text-sky-400" />
                Spectator Link
              </Button>
            )}
            {myMember && (
              <Button
                variant={myMember.is_ready ? 'pitch' : 'outline'}
                size="sm"
                soundEffect="confirm"
                loading={busyId === 'ready'}
                onClick={() => void handleToggleReady()}
              >
                <CheckCircle2 className="h-4 w-4" />
                {myMember.is_ready ? 'Ready' : 'Mark Ready'}
              </Button>
            )}
            {auction.status === 'live' ? (
              <Button soundEffect="nav" onClick={() => navigate(`/auctions/${auction.id}/live`)}>
                <Gavel className="h-4 w-4" />
                Enter Live Auction
              </Button>
            ) : (
              isAdmin && (
                <>
                  {auction.status === 'draft' && (
                    <Button variant="secondary" soundEffect="admin" onClick={() => void handleOpenLobby()}>
                      Open Lobby
                    </Button>
                  )}
                  <Button
                    variant="pitch"
                    soundEffect="admin"
                    loading={starting}
                    disabled={auction.retention_enabled && !retentionProgress.allDone}
                    title={
                      auction.retention_enabled && !retentionProgress.allDone
                        ? `Waiting for ${retentionProgress.pendingTeams.length} team(s) to finish retention selection first`
                        : 'Start live remaining player pool auction'
                    }
                    onClick={() => void handleStartAuction()}
                  >
                    <Play className="h-4 w-4" />
                    Start Auction
                  </Button>
                </>
              )
            )}
            {isAdmin && (
              <Button
                variant="outline"
                size="sm"
                soundEffect="admin"
                loading={busyId === 'reset'}
                onClick={() => void handleResetAuction()}
                title="Clear all previous bids, squads, events & team allocations back to fresh state"
              >
                <RotateCcw className="h-4 w-4" />
                Reset Auction
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Stage 1 Pre-Auction Retention Gate */}
      {auction.retention_enabled && ['draft', 'lobby'].includes(auction.status) && (
        <Card className="border-gold-400/35 bg-stadium-surface/95 space-y-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-gold-400" />
                <h2 className="font-display text-lg font-bold text-white">
                  Stage 1 · Pre-Auction Team Retention ({retentionProgress.completedTeams.length}/
                  {retentionProgress.requiredTeams.length} Done)
                </h2>
                <Badge variant={retentionProgress.allDone ? 'pitch' : 'gold'}>
                  {retentionProgress.allDone ? 'ALL TEAMS READY' : 'SELECTION REQUIRED'}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-slate-300">
                At the beginning, every assigned team must select at least 1 retention player and confirm. Once all
                teams finish selecting, the remaining player pool auction begins.
              </p>
            </div>

            {myTeam && myMember?.role === 'team_owner' && (
              <Button
                type="button"
                variant={myTeamRetentionDone ? 'secondary' : 'primary'}
                soundEffect="nav"
                onClick={() => navigate(`/auctions/${auction.id}/retention`)}
              >
                <Sparkles className="h-4 w-4" />
                {myTeamRetentionDone ? 'View My Retention' : 'Select Retention Player'}
              </Button>
            )}
          </div>

          {retentionProgress.pendingTeams.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-400">Pending teams:</span>
              {retentionProgress.pendingTeams.map((t) => (
                <Badge key={t.id} variant="slate">
                  {t.team_code} · Waiting
                </Badge>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Admin Random Shuffle & Lock Controls */}
      {isAdmin && ['draft', 'lobby'].includes(auction.status) && (
        <Card className="border-gold-400/35 bg-stadium-surface/95">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-gold-400" />
                <h2 className="font-display text-lg font-bold text-white">Random Team Shuffle & Lock</h2>
              </div>
              <p className="mt-1 text-xs text-slate-300">
                Players cannot choose teams manually. Click <strong>Shuffle Teams</strong> to randomly assign each
                participant 1-to-1 across all {teams.length} franchises, then confirm to lock the team-owner list.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="primary"
                soundEffect="admin"
                disabled={isLocked || eligibleParticipantsCount === 0 || busyId !== null}
                loading={busyId === 'shuffle'}
                onClick={() => void handleShuffleTeams()}
              >
                <Shuffle className="h-4 w-4" />
                Shuffle Teams
              </Button>

              {!isLocked ? (
                <Button
                  type="button"
                  variant="pitch"
                  soundEffect="confirm"
                  disabled={!allTeamsOneOwnerReady || busyId !== null}
                  loading={busyId === 'lock'}
                  onClick={() => void handleConfirmLockAllocation()}
                  title={
                    allTeamsOneOwnerReady
                      ? 'Confirm & lock 1-to-1 team ownership'
                      : `Requires all ${teams.length} teams to have 1 owner (${oneToOneAssignedCount}/${teams.length} ready)`
                  }
                >
                  <Lock className="h-4 w-4" />
                  Confirm &amp; Lock Allocation ({oneToOneAssignedCount}/{teams.length})
                </Button>
              ) : (
                <Badge variant="pitch" className="px-3 py-2 text-xs">
                  <Lock className="h-3.5 w-3.5" /> Allocation Confirmed &amp; Locked
                </Badge>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* One-by-One Shuffled Team Reveal Showcase */}
      {shuffledAllocations.length > 0 && (
        <Card className="border-gold-400/40 bg-gradient-to-b from-stadium-deep to-black/80 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-gold-300">
                Random Team Draw Reveal ({revealedCount} / {shuffledAllocations.length})
              </h2>
              <p className="text-xs text-slate-400">
                Shuffled franchises revealed one by one with their assigned owner.
              </p>
            </div>
            {revealedCount < shuffledAllocations.length && (
              <Button size="sm" variant="secondary" onClick={() => setRevealedCount(shuffledAllocations.length)}>
                Reveal All
              </Button>
            )}
          </div>

          {latestRevealed && (
            <AnimatePresence mode="wait">
              <motion.div
                key={latestRevealed.team_id}
                initial={{ opacity: 0, scale: 0.94, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.28 }}
                className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-gold-400/50 bg-stadium-surface/90 p-4 sm:flex-row"
              >
                <div className="flex items-center gap-3.5">
                  {latestRevealed.logo_url ? (
                    <img
                      src={latestRevealed.logo_url}
                      alt={latestRevealed.team_name}
                      className="h-14 w-14 rounded-xl object-contain bg-black/50 p-1"
                    />
                  ) : (
                    <div
                      className="flex h-14 w-14 items-center justify-center rounded-xl font-display text-sm font-bold text-white"
                      style={{ backgroundColor: latestRevealed.theme_color }}
                    >
                      {latestRevealed.team_code}
                    </div>
                  )}
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-widest text-gold-400">
                      Pick #{latestRevealed.order} · {latestRevealed.team_code}
                    </span>
                    <h3 className="font-display text-xl font-bold text-white">{latestRevealed.team_name}</h3>
                  </div>
                </div>
                <div className="text-center sm:text-right">
                  <span className="block text-[11px] uppercase tracking-wider text-slate-400">Assigned Owner</span>
                  <span className="font-display text-lg font-bold text-pitch-400">
                    {latestRevealed.owner_name ?? 'Waiting for owner'}
                  </span>
                </div>
              </motion.div>
            </AnimatePresence>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {visibleRevealedTeams.map((item) => (
              <div
                key={item.team_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-stadium-border bg-stadium-deep/80 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[10px] text-gold-400">#{item.order}</span>
                  {item.logo_url && (
                    <img src={item.logo_url} alt={item.team_code} className="h-6 w-6 rounded object-contain" />
                  )}
                  <span className="truncate font-semibold text-white">{item.team_name}</span>
                </div>
                <span className="truncate font-medium text-pitch-300">
                  {item.owner_name ?? 'Unassigned'}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Participants & Random Team Assignments (No manual team picking by players) */}
        <Card className="lg:col-span-2 space-y-4">
          <CardHeader className="mb-1">
            <div>
              <CardTitle>Participants &amp; Team Owners</CardTitle>
              <CardDescription>
                {isLocked
                  ? 'Team-owner list is confirmed and locked (1 owner per team).'
                  : 'Teams are randomly assigned by the administrator using Shuffle Teams. Manual player selection is disabled.'}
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
                        {m.role === 'spectator'
                          ? 'Spectator · Watching live'
                          : assignedTeam
                          ? `Assigned: ${assignedTeam.team_name}`
                          : 'Awaiting random team draw'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {assignedTeam && (
                      <Badge variant="gold" className="gap-1.5">
                        {assignedTeam.logo_url && (
                          <img
                            src={assignedTeam.logo_url}
                            alt={assignedTeam.team_code}
                            className="h-4 w-4 rounded object-contain"
                          />
                        )}
                        {assignedTeam.team_code}
                      </Badge>
                    )}
                    {isAdmin && m.role !== 'admin' && !isLocked && (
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
              <CardDescription>Exactly 1 owner per franchise.</CardDescription>
            </div>
          </CardHeader>

          <div className="space-y-2.5">
            {teams.map((t) => {
              const owner = members.find((m) => m.team_id === t.id && m.membership_status === 'active')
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
                        {owner ? owner.profile?.display_name ?? 'Assigned' : 'Pending shuffle'}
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
