import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Clock, Lock, Search, ShieldCheck, Sparkles, XCircle } from 'lucide-react'
import { useSafeNavigate } from '@/hooks/useSafeNavigate'
import { useAuctionRoom } from './AuctionRoomShell'
import { confirmTeamRetention, retainPlayer, unretainPlayer } from '@/services/auctionService'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Input } from '@/components/ui/Input'
import { SelectField } from '@/components/ui/Select'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { PlayerVisual } from '@/components/auction/PlayerVisual'
import { formatCurrency } from '@/utils/currency'
import { getRetentionProgress } from '@/utils/auctionRules'

export function RetentionRtmPage() {
  const { snapshot, myRole, myTeam, isAdmin, resync } = useAuctionRoom()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const navigate = useSafeNavigate()
  const { auction, teams = [], members = [], auctionPlayers = [], squads = [] } = snapshot

  const [busyPlayerId, setBusyPlayerId] = useState<string | null>(null)
  const [confirmingTeam, setConfirmingTeam] = useState(false)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [customPrices, setCustomPrices] = useState<Record<string, number>>({})
  const prevAuctionStatusRef = useRef(auction.status)

  const isTeamOwner = myRole === 'team_owner' && Boolean(myTeam)
  const isPreAuction = ['draft', 'lobby'].includes(auction.status)
  const canEditRetention = isTeamOwner && auction.retention_enabled && isPreAuction

  const retentionProgress = useMemo(
    () => getRetentionProgress(auction, teams, members, squads),
    [auction, teams, members, squads]
  )

  useEffect(() => {
    const prev = prevAuctionStatusRef.current
    prevAuctionStatusRef.current = auction.status
    if ((prev === 'draft' || prev === 'lobby') && auction.status === 'live') {
      notify({
        title: 'All Teams Finished Retention — Auction Started!',
        description: 'Moving to Stage 2: Remaining Player Pool.',
        variant: 'success',
      })
      navigate(`/auctions/${auction.id}/live`)
    }
  }, [auction.status, auction.id, navigate, notify])

  const mySquad = useMemo(
    () => (myTeam ? squads.filter((s) => s.team_id === myTeam.id) : []),
    [squads, myTeam]
  )

  const myRetainedSquad = useMemo(
    () => mySquad.filter((s) => s.purchase_type === 'retention'),
    [mySquad]
  )

  const retainedEntries = useMemo(
    () => squads.filter((s) => s.purchase_type === 'retention'),
    [squads]
  )

  const availablePool = useMemo(() => {
    const q = search.trim().toLowerCase()
    const myTeamName = myTeam?.team_name.trim().toLowerCase() ?? ''
    const myTeamCode = myTeam?.team_code.trim().toLowerCase() ?? ''

    const filtered = auctionPlayers.filter((ap) => {
      if (ap.auction_status !== 'available' || !ap.player) return false
      if (roleFilter !== 'all' && ap.player.player_role !== roleFilter) return false
      if (!q) return true
      return (
        ap.player.player_name.toLowerCase().includes(q) ||
        ap.player.nationality.toLowerCase().includes(q) ||
        (ap.player.previous_team ?? '').toLowerCase().includes(q)
      )
    })

    if (!myTeamName) return filtered
    return [...filtered].sort((a, b) => {
      const aPrev = (a.player?.previous_team ?? '').trim().toLowerCase()
      const bPrev = (b.player?.previous_team ?? '').trim().toLowerCase()
      const aMatch = aPrev === myTeamName || aPrev === myTeamCode ? 0 : 1
      const bMatch = bPrev === myTeamName || bPrev === myTeamCode ? 0 : 1
      return aMatch - bMatch
    })
  }, [auctionPlayers, search, roleFilter, myTeam])

  const handleRetain = async (auctionPlayerId: string, playerName: string, defaultBasePrice: number) => {
    const chosenPrice = customPrices[auctionPlayerId] ?? defaultBasePrice
    if (!Number.isFinite(chosenPrice) || chosenPrice <= 0) {
      notify({ title: 'Enter a valid retention price (> 0)', variant: 'error' })
      return
    }
    setBusyPlayerId(auctionPlayerId)
    try {
      await runWithLoading(`Retaining ${playerName}...`, async () => {
        await retainPlayer(auction.id, auctionPlayerId, chosenPrice)
        await resync()
      })
      notify({
        title: `${playerName} retained for ${formatCurrency(chosenPrice, auction.currency)}`,
        variant: 'success',
      })
    } catch (err) {
      notify({
        title: 'Retention failed',
        description: err instanceof Error ? err.message : 'Unable to retain player',
        variant: 'error',
      })
    } finally {
      setBusyPlayerId(null)
    }
  }

  const handleUnretain = async (auctionPlayerId: string, playerName: string) => {
    setBusyPlayerId(auctionPlayerId)
    try {
      await runWithLoading(`Removing retention for ${playerName}...`, async () => {
        await unretainPlayer(auction.id, auctionPlayerId)
        await resync()
      })
      notify({ title: `Removed retention for ${playerName} & restored purse`, variant: 'info' })
    } catch (err) {
      notify({
        title: 'Could not remove retention',
        description: err instanceof Error ? err.message : 'Unable to update retention',
        variant: 'error',
      })
    } finally {
      setBusyPlayerId(null)
    }
  }

  const handleConfirmRetention = async () => {
    if (!myTeam) return
    setConfirmingTeam(true)
    try {
      const result = await runWithLoading(`Confirming retention for ${myTeam.team_name}...`, async () => {
        const out = await confirmTeamRetention(auction.id)
        await resync()
        return out
      })
      if (result.auction_started) {
        notify({
          title: 'All teams finished retention — Auction started!',
          variant: 'success',
        })
        navigate(`/auctions/${auction.id}/live`)
      } else {
        notify({
          title: `Retention confirmed for ${myTeam.team_name}`,
          description: `${result.completed_teams}/${result.required_teams} teams completed.`,
          variant: 'success',
        })
      }
    } catch (err) {
      notify({
        title: 'Could not confirm retention',
        description: err instanceof Error ? err.message : 'Unable to confirm retention',
        variant: 'error',
      })
    } finally {
      setConfirmingTeam(false)
    }
  }

  return (
    <div className="space-y-6">
      {isTeamOwner && myTeam ? (
        <Card className="space-y-5 border-gold-400/30">
          <CardHeader>
            <div className="flex items-center gap-3.5">
              {myTeam.logo_url ? (
                <img
                  src={myTeam.logo_url}
                  alt={myTeam.team_name}
                  className="h-12 w-12 rounded-2xl object-contain"
                />
              ) : (
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-2xl font-display text-sm font-bold text-white"
                  style={{ backgroundColor: myTeam.theme_color }}
                >
                  {myTeam.team_code}
                </div>
              )}
              <div>
                <CardTitle>{myTeam.team_name} · Pre-Auction Direct Retention</CardTitle>
                <CardDescription>
                  Retain players at the start of the auction (base price or custom amount) before live bidding begins.
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="pitch">
                Purse: {formatCurrency(myTeam.remaining_purse, auction.currency)}
              </Badge>
              <Badge variant={auction.retention_enabled ? 'gold' : 'slate'}>
                Slots: {myRetainedSquad.length} / {auction.max_retained_players}
              </Badge>
              <Badge variant={isPreAuction ? 'pitch' : 'crimson'}>
                {isPreAuction ? 'PRE-AUCTION OPEN' : `LOCKED (${auction.status.toUpperCase()})`}
              </Badge>
            </div>
          </CardHeader>

          {!auction.retention_enabled ? (
            <div className="flex items-center gap-3 rounded-2xl border border-stadium-border bg-stadium-deep/80 p-4 text-sm text-slate-300">
              <Lock className="h-5 w-5 shrink-0 text-slate-400" />
              <p>Player retention is disabled in Auction Settings.</p>
            </div>
          ) : !isPreAuction ? (
            <div className="flex items-center gap-3 rounded-2xl border border-crimson-500/30 bg-crimson-500/10 p-4 text-sm text-crimson-200">
              <Lock className="h-5 w-5 shrink-0 text-crimson-400" />
              <p>
                Pre-auction retention is closed now that the auction is <strong>{auction.status}</strong>. Retained
                players remain locked in their franchise squads.
              </p>
            </div>
          ) : null}

          {/* Team's Retained Players + Confirmation Gate */}
          <div className="space-y-3">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="font-display text-base font-bold text-gold-300">
                Your Retained Players ({myRetainedSquad.length} / {auction.max_retained_players})
              </h3>
              {canEditRetention && (
                <div className="flex flex-wrap items-center gap-2">
                  {myTeam.retention_completed && myRetainedSquad.length > 0 ? (
                    <Badge variant="pitch" className="px-3 py-1.5 text-xs">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Retention Confirmed ({retentionProgress.completedTeams.length}/
                      {retentionProgress.requiredTeams.length} Teams Done)
                    </Badge>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="pitch"
                      soundEffect="confirm"
                      loading={confirmingTeam}
                      disabled={myRetainedSquad.length < 1 || confirmingTeam || busyPlayerId !== null}
                      onClick={() => void handleConfirmRetention()}
                      title={
                        myRetainedSquad.length < 1
                          ? 'Select at least 1 retention player first'
                          : 'Lock your team retention selection so the auction can begin once all teams finish'
                      }
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Confirm &amp; Finish Retention
                    </Button>
                  )}
                </div>
              )}
            </div>
            {myRetainedSquad.length === 0 ? (
              <p className="text-xs text-amber-300">
                Required before auction start: select at least 1 retention player below, then click Confirm &amp; Finish Retention.
              </p>
            ) : !myTeam.retention_completed && canEditRetention ? (
              <p className="text-xs text-slate-300">
                You may retain up to {auction.max_retained_players} player(s), or click{' '}
                <strong className="text-pitch-400">Confirm &amp; Finish Retention</strong> when done.
              </p>
            ) : null}
            {myRetainedSquad.length > 0 && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {myRetainedSquad.map((entry) => {
                  const playerName = entry.player?.player_name ?? 'Player'
                  const priceLabel = formatCurrency(entry.purchase_price, auction.currency)
                  return (
                    <div
                      key={entry.id}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-gold-400/60 bg-gold-500/10 p-4"
                    >
                      <div className="flex items-start gap-3">
                        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-stadium-border bg-stadium-charcoal">
                          {entry.player && (
                            <PlayerVisual
                              photoUrl={entry.player.photo_url}
                              playerName={playerName}
                              nationality={entry.player.nationality}
                              role={entry.player.player_role}
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate font-semibold text-white">{playerName}</p>
                            <Badge variant="gold">RETAINED</Badge>
                          </div>
                          <p className="mt-0.5 text-xs capitalize text-slate-400">
                            {entry.player?.player_role} · {entry.player?.nationality}
                          </p>
                          <p className="mt-1.5 font-mono text-sm font-bold text-gold-300">{priceLabel}</p>
                        </div>
                      </div>

                      {canEditRetention && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          soundEffect="confirm"
                          loading={busyPlayerId === entry.auction_player_id}
                          disabled={busyPlayerId !== null}
                          onClick={() => void handleUnretain(entry.auction_player_id, playerName)}
                          className="w-full"
                        >
                          <XCircle className="h-4 w-4" />
                          Remove Retention
                        </Button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Available Players Pool for Pre-Auction Retention */}
          {canEditRetention && (
            <div className="space-y-4 border-t border-stadium-border/70 pt-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Retain from Available Pool ({availablePool.length} available)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Retain any available player at base price or set a custom retention price (deducted from team purse).
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <div className="relative w-56">
                    <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      placeholder="Search player or team..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                  <SelectField
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    options={[
                      { value: 'all', label: 'All Roles' },
                      { value: 'batter', label: 'Batters' },
                      { value: 'bowler', label: 'Bowlers' },
                      { value: 'all-rounder', label: 'All-Rounders' },
                      { value: 'wicketkeeper', label: 'Wicketkeepers' },
                    ]}
                  />
                </div>
              </div>

              {availablePool.length === 0 ? (
                <p className="text-sm text-slate-400">No matching available players found.</p>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {availablePool.slice(0, 60).map((ap) => {
                    const p = ap.player!
                    const customVal = customPrices[ap.id] ?? p.base_price
                    const limitReached = myRetainedSquad.length >= auction.max_retained_players
                    const insufficientPurse = myTeam.remaining_purse < customVal

                    return (
                      <div
                        key={ap.id}
                        className="flex flex-col justify-between gap-3 rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3.5"
                      >
                        <div className="flex items-start gap-3">
                          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-stadium-border bg-stadium-charcoal">
                            <PlayerVisual
                              photoUrl={p.photo_url}
                              playerName={p.player_name}
                              nationality={p.nationality}
                              role={p.player_role}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-white">{p.player_name}</p>
                            <p className="text-xs capitalize text-slate-400">
                              {p.player_role} · {p.nationality}
                            </p>
                            <p className="mt-1 text-[11px] text-slate-400">
                              Base: <span className="font-mono text-gold-300">{formatCurrency(p.base_price, auction.currency)}</span>
                              {p.previous_team ? ` · ${p.previous_team}` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Input
                            label="Retention Price"
                            type="number"
                            min={1}
                            value={customVal}
                            onChange={(e) =>
                              setCustomPrices((prev) => ({
                                ...prev,
                                [ap.id]: Number(e.target.value),
                              }))
                            }
                            hint={formatCurrency(customVal, auction.currency)}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            soundEffect="select_player"
                            loading={busyPlayerId === ap.id}
                            disabled={limitReached || insufficientPurse || busyPlayerId !== null}
                            onClick={() => void handleRetain(ap.id, p.player_name, p.base_price)}
                            className="w-full"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            Retain for {formatCurrency(customVal, auction.currency)}
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
              {availablePool.length > 60 && (
                <p className="text-xs text-slate-400">
                  Showing first 60 matching players. Use the search box to find a specific player quickly.
                </p>
              )}
            </div>
          )}
        </Card>
      ) : (
        <Card className="border-stadium-border bg-stadium-surface/90">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">Pre-Auction Direct Team Retention</h2>
              <p className="mt-1 text-sm text-slate-300">
                {isAdmin
                  ? 'Retention happens at the start of the auction (in Lobby / Draft) and is controlled directly by each Team Owner, not by the Admin. Each franchise may retain up to '
                  : 'Assigned Team Owners can retain up to '}
                <strong>{auction.max_retained_players}</strong> player(s) from the available pool before live bidding
                starts, with retention price deducted upfront from their franchise purse.
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Franchise Retention Quota Summary */}
      <Card className="space-y-4">
        <CardHeader>
          <div>
            <CardTitle>
              Stage 1 · Franchise Retention Checklist ({retentionProgress.completedTeams.length}/
              {retentionProgress.requiredTeams.length} Ready)
            </CardTitle>
            <CardDescription>
              {auction.retention_enabled
                ? `Every participating team must select at least 1 retention player (up to ${auction.max_retained_players}) before the remaining player pool auction begins.`
                : 'Retention is disabled in Auction Settings.'}
            </CardDescription>
          </div>
          <Sparkles className="h-5 w-5 text-gold-400" />
        </CardHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {teams.map((team) => {
            const teamRetained = retainedEntries.filter((r) => r.team_id === team.id)
            const isRequired = retentionProgress.requiredTeams.some((t) => t.id === team.id)
            const isDone = Boolean(team.retention_completed) && teamRetained.length > 0
            return (
              <div
                key={team.id}
                className={`rounded-2xl border p-3.5 space-y-2.5 ${
                  isDone
                    ? 'border-pitch-500/40 bg-pitch-500/5'
                    : isRequired
                    ? 'border-amber-400/40 bg-stadium-deep/80'
                    : 'border-stadium-border bg-stadium-deep/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {team.logo_url ? (
                      <img src={team.logo_url} alt={team.team_name} className="h-8 w-8 rounded object-contain" />
                    ) : (
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded font-display text-xs font-bold text-white"
                        style={{ backgroundColor: team.theme_color }}
                      >
                        {team.team_code}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{team.team_name}</p>
                      <p className="text-[11px] text-slate-400">
                        Purse Left: {formatCurrency(team.remaining_purse, auction.currency)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {auction.retention_enabled && isRequired && (
                      <Badge variant={isDone ? 'pitch' : 'gold'}>
                        {isDone ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" /> Done
                          </>
                        ) : (
                          <>
                            <Clock className="h-3 w-3" /> Pending
                          </>
                        )}
                      </Badge>
                    )}
                    <Badge variant={teamRetained.length > 0 ? 'gold' : 'slate'}>
                      {teamRetained.length} / {auction.max_retained_players}
                    </Badge>
                  </div>
                </div>

                {teamRetained.length > 0 ? (
                  <div className="space-y-1.5 border-t border-stadium-border/60 pt-2">
                    {teamRetained.map((r) => (
                      <div key={r.id} className="flex items-center justify-between text-xs">
                        <span className="truncate font-medium text-slate-200">{r.player?.player_name}</span>
                        <span className="font-mono font-semibold text-gold-300">
                          {formatCurrency(r.purchase_price, auction.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">No players retained yet</p>
                )}
              </div>
            )
          })}
        </div>
      </Card>
    </div>
  )
}
