import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSafeNavigate } from '@/hooks/useSafeNavigate'
import {
  CheckCircle2,
  Clock,
  Dices,
  Eye,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
  UserPlus,
  XCircle,
} from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import {
  completeAuction,
  confirmSold,
  confirmUnsold,
  finalizeRtmMatch,
  nominatePlayer,
  nominateRandomPlayer,
  pauseAuction,
  placeBid,
  resolveExpiredRound,
  respondRtmOffer,
  resumeAuction,
  startBidding,
  submitRtmCounterBid,
  undoLastAction,
} from '@/services/auctionService'
import { RtmPanel } from '@/components/auction/RtmPanel'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { SelectField } from '@/components/ui/Select'
import { formatCurrency } from '@/utils/currency'
import {
  ALLOWED_BID_INCREMENTS,
  getCountryBadge,
  getRetentionProgress,
  normalizeAllowedIncrement,
  validateClientBidEligibility,
  type AllowedBidIncrement,
} from '@/utils/auctionRules'
import { PlayerRevealOverlay } from '@/animations/PlayerRevealOverlay'
import { SoldCelebrationOverlay } from '@/animations/SoldCelebrationOverlay'
import { UnsoldResultOverlay } from '@/animations/UnsoldResultOverlay'
import { PlayerVisual } from '@/components/auction/PlayerVisual'

export function LiveAuctionPage() {
  const { snapshot, remainingSeconds, myRole, myTeam, isAdmin, resync } =
    useAuctionRoom()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const navigate = useSafeNavigate()

  const { auction, state, teams = [], members = [], auctionPlayers = [], squads = [], recentBids = [] } = snapshot

  const [nominationModalOpen, setNominationModalOpen] = useState(false)
  const [autoRoundFlow, setAutoRoundFlow] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('available')
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [selectedIncrement, setSelectedIncrement] = useState<AllowedBidIncrement>(
    normalizeAllowedIncrement(auction.minimum_increment)
  )
  const [personalMaxLimit, setPersonalMaxLimit] = useState<string>('')
  const expiredVersionRef = useRef<number>(0)

  const retentionProgress = useMemo(
    () => getRetentionProgress(auction, teams, members, squads),
    [auction, teams, members, squads]
  )
  const retainedSquadCount = useMemo(
    () => squads.filter((s) => s.purchase_type === 'retention').length,
    [squads]
  )
  const availableRemainingCount = useMemo(
    () => auctionPlayers.filter((ap) => ap.auction_status === 'available').length,
    [auctionPlayers]
  )

  // Keep player increment locked to allowed options (>= room minimum increment)
  useEffect(() => {
    const roomMin = normalizeAllowedIncrement(auction.minimum_increment)
    setSelectedIncrement((prev) => (prev < roomMin ? roomMin : prev))
  }, [auction.minimum_increment])

  // Reset per-player personal bid limit when a new player is nominated
  useEffect(() => {
    setPersonalMaxLimit('')
  }, [state.current_auction_player_id])

  // Animation overlay state tracked by state_version transitions
  const [showReveal, setShowReveal] = useState(false)
  const [showSold, setShowSold] = useState(false)
  const [showUnsold, setShowUnsold] = useState(false)
  const prevStatusRef = useRef<string>(state.bidding_status)
  const prevNomPlayerRef = useRef<string | null>(state.current_auction_player_id)

  const currentAp = useMemo(
    () => auctionPlayers.find((ap) => ap.id === state.current_auction_player_id) ?? null,
    [auctionPlayers, state.current_auction_player_id]
  )
  const currentPlayer = currentAp?.player ?? null
  const highestTeam = useMemo(
    () => teams.find((t) => t.id === state.highest_team_id) ?? null,
    [teams, state.highest_team_id]
  )
  const spectatorCount = useMemo(
    () => members.filter((m) => m.membership_status === 'active' && m.role === 'spectator').length,
    [members]
  )
  const currentPlayerBids = useMemo(
    () =>
      state.current_auction_player_id
        ? recentBids.filter((b) => b.auction_player_id === state.current_auction_player_id).slice(0, 5)
        : [],
    [recentBids, state.current_auction_player_id]
  )
  const rtmTeam = useMemo(
    () => teams.find((t) => t.id === state.rtm_team_id) ?? null,
    [teams, state.rtm_team_id]
  )
  const isRtmStage = ['rtm_offer', 'rtm_counter', 'rtm_match'].includes(state.bidding_status)

  useEffect(() => {
    if (
      state.bidding_status === 'nominated' &&
      state.current_auction_player_id &&
      (prevStatusRef.current !== 'nominated' ||
        prevNomPlayerRef.current !== state.current_auction_player_id)
    ) {
      setShowReveal(true)
    }
    if (state.bidding_status === 'sold' && prevStatusRef.current !== 'sold') {
      setShowSold(true)
    }
    if (state.bidding_status === 'unsold' && prevStatusRef.current !== 'unsold') {
      setShowUnsold(true)
    }
    prevStatusRef.current = state.bidding_status
    prevNomPlayerRef.current = state.current_auction_player_id
  }, [state.bidding_status, state.current_auction_player_id])

  // Automatically settle SOLD/UNSOLD on server when countdown reaches 0
  useEffect(() => {
    if (auction.status !== 'live' || state.bidding_status !== 'bidding' || !state.bid_ends_at) {
      return
    }
    const serverNow = Date.now() + snapshot.serverTimeOffsetMs
    const endMs = new Date(state.bid_ends_at).getTime()
    const delayMs = Math.max(0, endMs - serverNow + 300)

    const timer = window.setTimeout(async () => {
      if (expiredVersionRef.current === state.state_version) return
      expiredVersionRef.current = state.state_version
      try {
        const res = await resolveExpiredRound(auction.id)
        if (res.resolved) {
          await resync()
        }
      } catch {
        // Another connected client or admin may have settled this round concurrently
      }
    }, delayMs)

    return () => window.clearTimeout(timer)
  }, [
    auction.id,
    auction.status,
    state.bidding_status,
    state.bid_ends_at,
    state.state_version,
    snapshot.serverTimeOffsetMs,
    resync,
  ])

  const hideReveal = useCallback(() => {
    setShowReveal(false)
    if (isAdmin && autoRoundFlow && auction.status === 'live' && state.bidding_status === 'nominated') {
      void startBidding(auction.id).then(() => resync()).catch(() => {})
    }
  }, [isAdmin, autoRoundFlow, auction.id, auction.status, state.bidding_status, resync])

  const hideSold = useCallback(() => {
    setShowSold(false)
    const hasAvailable = auctionPlayers.some((ap) => ap.auction_status === 'available')
    if (isAdmin && autoRoundFlow && auction.status === 'live' && hasAvailable) {
      void nominateRandomPlayer(auction.id).then(() => resync()).catch(() => {})
    }
  }, [isAdmin, autoRoundFlow, auction.id, auction.status, auctionPlayers, resync])

  const hideUnsold = useCallback(() => {
    setShowUnsold(false)
    const hasAvailable = auctionPlayers.some((ap) => ap.auction_status === 'available')
    if (isAdmin && autoRoundFlow && auction.status === 'live' && hasAvailable) {
      void nominateRandomPlayer(auction.id).then(() => resync()).catch(() => {})
    }
  }, [isAdmin, autoRoundFlow, auction.id, auction.status, auctionPlayers, resync])

  const filteredCatalogue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return auctionPlayers.filter((ap) => {
      if (statusFilter !== 'all' && ap.auction_status !== statusFilter) return false
      if (roleFilter !== 'all' && ap.player?.player_role !== roleFilter) return false
      if (!q) return true
      return (
        ap.player?.player_name.toLowerCase().includes(q) ||
        ap.player?.external_player_id.toLowerCase().includes(q) ||
        (ap.player?.player_category ?? '').toLowerCase().includes(q)
      )
    })
  }, [auctionPlayers, searchQuery, roleFilter, statusFilter])

  const runAdminAction = async (key: string, fn: () => Promise<unknown>, successMsg: string) => {
    setBusyAction(key)
    try {
      await runWithLoading('Processing auction action...', async () => {
        await fn()
        await resync()
      })
      notify({ title: successMsg, variant: 'success' })
    } catch (err) {
      notify({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Server rejected operation',
        variant: 'error',
      })
    } finally {
      setBusyAction(null)
    }
  }

  const handlePlaceBid = async (amount: number) => {
    if (!currentAp) return
    setBusyAction(`bid-${amount}`)
    try {
      const res = await placeBid(auction.id, currentAp.id, amount)
      if (res.timer_extended) {
        notify({ title: 'Bid accepted · Timer extended!', variant: 'info' })
      }
      await resync()
    } catch (err) {
      notify({
        title: 'Bid rejected',
        description: err instanceof Error ? err.message : 'Unable to place bid',
        variant: 'error',
      })
      await resync()
    } finally {
      setBusyAction(null)
    }
  }

  const handleRespondRtmOffer = async (accept: boolean) => {
    setBusyAction(accept ? 'rtm-accept' : 'rtm-decline')
    try {
      await respondRtmOffer(auction.id, accept)
      await resync()
      notify({
        title: accept ? 'RTM Accepted — Highest bidder gets one final raise' : 'RTM Declined — Sold to highest bidder',
        variant: accept ? 'info' : 'success',
      })
    } catch (err) {
      notify({
        title: 'RTM response failed',
        description: err instanceof Error ? err.message : 'Unable to process RTM decision',
        variant: 'error',
      })
      await resync()
    } finally {
      setBusyAction(null)
    }
  }

  const handleSubmitRtmCounter = async (newBid: number | null) => {
    setBusyAction(newBid === null ? 'rtm-pass' : 'rtm-counter')
    try {
      await submitRtmCounterBid(auction.id, newBid)
      await resync()
      notify({
        title: newBid === null ? 'Bid kept — Previous team can now match' : 'Final bid increase submitted',
        variant: 'info',
      })
    } catch (err) {
      notify({
        title: 'Counter-bid failed',
        description: err instanceof Error ? err.message : 'Unable to submit counter-bid',
        variant: 'error',
      })
      await resync()
    } finally {
      setBusyAction(null)
    }
  }

  const handleFinalizeRtmMatch = async (match: boolean) => {
    setBusyAction(match ? 'rtm-match-yes' : 'rtm-match-no')
    try {
      await finalizeRtmMatch(auction.id, match)
      await resync()
      notify({
        title: match ? 'RTM Matched — Player returns to previous team!' : 'RTM Declined — Sold to highest bidder',
        variant: 'success',
      })
    } catch (err) {
      notify({
        title: 'RTM decision failed',
        description: err instanceof Error ? err.message : 'Unable to finalize RTM match',
        variant: 'error',
      })
      await resync()
    } finally {
      setBusyAction(null)
    }
  }

  const timerPercent =
    auction.bid_timer_seconds > 0
      ? Math.min(100, Math.round((remainingSeconds / auction.bid_timer_seconds) * 100))
      : 0

  const isWinningSoldTeam = Boolean(!isAdmin && myTeam?.id && highestTeam?.id && myTeam.id === highestTeam.id)

  return (
    <>
      <PlayerRevealOverlay
        visible={showReveal}
        player={currentPlayer}
        currency={auction.currency}
        onComplete={hideReveal}
      />
      <SoldCelebrationOverlay
        visible={showSold}
        player={currentPlayer}
        team={highestTeam}
        finalPrice={state.highest_bid}
        currency={auction.currency}
        showCheerDancers={isWinningSoldTeam}
        isRtm={Boolean(state.rtm_team_id && state.highest_team_id && state.rtm_team_id === state.highest_team_id)}
        onDone={hideSold}
      />
      <UnsoldResultOverlay
        visible={showUnsold}
        player={currentPlayer}
        currency={auction.currency}
        onDone={hideUnsold}
      />

      <div className="space-y-4">
        {/* Auction Order Progress Banner: Retention Stage First -> Remaining Pool */}
        <Card className="border-stadium-border bg-stadium-surface/90 p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={retentionProgress.allDone ? 'pitch' : 'gold'}>
                1. Retention Players: {retainedSquadCount} Retained (
                {retentionProgress.completedTeams.length}/{retentionProgress.requiredTeams.length} Teams)
              </Badge>
              <span className="text-slate-500">→</span>
              <Badge variant={auction.status === 'live' ? 'pitch' : 'slate'}>
                2. Remaining Pool: {availableRemainingCount} Available
              </Badge>
            </div>
            {auction.retention_enabled && !retentionProgress.allDone && ['draft', 'lobby'].includes(auction.status) && (
              <Button
                type="button"
                size="sm"
                variant="primary"
                soundEffect="nav"
                onClick={() => navigate(`/auctions/${auction.id}/retention`)}
              >
                Go to Stage 1: Retention Selection
              </Button>
            )}
          </div>
        </Card>

        {/* Admin Control Strip */}
        {isAdmin && (
          <Card className="border-gold-400/35 bg-stadium-surface/95 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  soundEffect="select_player"
                  loading={busyAction === 'random-nom'}
                  onClick={() =>
                    void runAdminAction('random-nom', () => nominateRandomPlayer(auction.id), 'Random player drawn')
                  }
                  disabled={
                    auction.status !== 'live' ||
                    ['nominated', 'bidding', 'paused', 'rtm_offer', 'rtm_counter', 'rtm_match'].includes(state.bidding_status)
                  }
                >
                  <Dices className="h-4 w-4" />
                  Draw Random Player
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  soundEffect="select_player"
                  onClick={() => setNominationModalOpen(true)}
                  disabled={
                    auction.status !== 'live' ||
                    ['nominated', 'bidding', 'paused', 'rtm_offer', 'rtm_counter', 'rtm_match'].includes(state.bidding_status)
                  }
                >
                  <UserPlus className="h-4 w-4" />
                  Pick Manually
                </Button>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stadium-border bg-stadium-deep px-3 py-1.5 text-xs font-semibold text-slate-200">
                  <input
                    type="checkbox"
                    checked={autoRoundFlow}
                    onChange={(e) => setAutoRoundFlow(e.target.checked)}
                    className="h-3.5 w-3.5 accent-amber-400"
                  />
                  <span>Auto Random Flow</span>
                </label>

                {state.bidding_status === 'nominated' && (
                  <Button
                    size="sm"
                    variant="pitch"
                    soundEffect="admin"
                    loading={busyAction === 'start-bid'}
                    onClick={() =>
                      void runAdminAction('start-bid', () => startBidding(auction.id), 'Bidding opened')
                    }
                  >
                    <Play className="h-4 w-4" />
                    Open Bidding
                  </Button>
                )}

                {state.bidding_status === 'bidding' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    soundEffect="admin"
                    loading={busyAction === 'pause'}
                    onClick={() =>
                      void runAdminAction('pause', () => pauseAuction(auction.id), 'Auction paused')
                    }
                  >
                    <Pause className="h-4 w-4" />
                    Pause
                  </Button>
                )}

                {auction.status === 'paused' && (
                  <Button
                    size="sm"
                    variant="pitch"
                    soundEffect="admin"
                    loading={busyAction === 'resume'}
                    onClick={() =>
                      void runAdminAction('resume', () => resumeAuction(auction.id), 'Auction resumed')
                    }
                  >
                    <Play className="h-4 w-4" />
                    Resume
                  </Button>
                )}

                {['bidding', 'paused'].includes(state.bidding_status) && state.highest_team_id && (
                  <Button
                    size="sm"
                    variant="pitch"
                    soundEffect="admin"
                    loading={busyAction === 'sold'}
                    onClick={() =>
                      void runAdminAction('sold', () => confirmSold(auction.id), 'Player marked SOLD')
                    }
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Confirm SOLD
                  </Button>
                )}

                {['nominated', 'bidding', 'paused'].includes(state.bidding_status) && (
                  <Button
                    size="sm"
                    variant="danger"
                    soundEffect="admin"
                    loading={busyAction === 'unsold'}
                    onClick={() =>
                      void runAdminAction('unsold', () => confirmUnsold(auction.id), 'Player marked UNSOLD')
                    }
                  >
                    <XCircle className="h-4 w-4" />
                    Confirm UNSOLD
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  soundEffect="admin"
                  loading={busyAction === 'undo'}
                  onClick={() =>
                    void runAdminAction('undo', () => undoLastAction(auction.id), 'Last action undone')
                  }
                >
                  <RotateCcw className="h-4 w-4" />
                  Undo Last
                </Button>
                {auction.status !== 'completed' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    soundEffect="admin"
                    loading={busyAction === 'complete'}
                    onClick={() =>
                      void runAdminAction('complete', () => completeAuction(auction.id), 'Auction completed')
                    }
                  >
                    End Auction
                  </Button>
                )}
              </div>
            </div>
          </Card>
        )}

        {/* Main 3-Column Stadium Stage */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* LEFT: Player Spotlight Card */}
          <Card className="lg:col-span-4 flex flex-col justify-between gap-4">
            {currentPlayer ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Badge variant="gold">{currentPlayer.player_category || 'Auction Pool'}</Badge>
                  <Badge variant="slate" className="font-mono">
                    {currentPlayer.external_player_id}
                  </Badge>
                </div>

                <div className="flex flex-col items-center text-center sm:flex-row sm:items-start sm:text-left gap-4">
                  <div className="h-32 w-32 shrink-0 overflow-hidden rounded-2xl border-2 border-gold-400/50 bg-stadium-deep">
                    <PlayerVisual
                      photoUrl={currentPlayer.photo_url}
                      playerName={currentPlayer.player_name}
                      nationality={currentPlayer.nationality}
                      role={currentPlayer.player_role}
                    />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-2xl font-bold text-white">{currentPlayer.player_name}</h2>
                    <p className="mt-1 text-sm text-slate-300">
                      {getCountryBadge(currentPlayer.nationality)} {currentPlayer.nationality}
                    </p>
                    <div className="mt-2 flex flex-wrap justify-center sm:justify-start gap-1.5">
                      <Badge variant="pitch" className="uppercase">
                        {currentPlayer.player_role}
                      </Badge>
                      {currentPlayer.age !== null && <Badge variant="slate">Age {currentPlayer.age}</Badge>}
                      {currentPlayer.active_status && (
                        <Badge variant={currentPlayer.active_status === 'active' ? 'sky' : 'crimson'}>
                          {currentPlayer.active_status.toUpperCase()}
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3.5 text-xs">
                  <div>
                    <span className="text-slate-400">Base Price</span>
                    <p className="font-display text-base font-bold text-gold-300">
                      {formatCurrency(currentPlayer.base_price, auction.currency)}
                    </p>
                  </div>
                  {currentPlayer.previous_team && (
                    <div>
                      <span className="text-slate-400">Previous Team</span>
                      <p className="font-semibold text-white">{currentPlayer.previous_team}</p>
                    </div>
                  )}
                  {currentPlayer.batting_style && (
                    <div>
                      <span className="text-slate-400">Batting</span>
                      <p className="font-semibold text-slate-200">{currentPlayer.batting_style}</p>
                    </div>
                  )}
                  {currentPlayer.bowling_style && (
                    <div>
                      <span className="text-slate-400">Bowling</span>
                      <p className="font-semibold text-slate-200">{currentPlayer.bowling_style}</p>
                    </div>
                  )}
                </div>

                {/* Hide unavailable stats */}
                {Object.entries(currentPlayer.player_statistics ?? {}).filter(
                  ([, v]) => v !== null && v !== undefined && v !== ''
                ).length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {Object.entries(currentPlayer.player_statistics)
                      .filter(([, v]) => v !== null && v !== undefined && v !== '')
                      .map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-xl border border-stadium-border/70 bg-stadium-deep/70 px-2.5 py-2 text-center"
                        >
                          <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                            {k.replace(/_/g, ' ')}
                          </span>
                          <span className="font-mono text-sm font-bold text-white">{String(v)}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
                <Sparkles className="h-10 w-10 text-gold-400/70" />
                <h3 className="mt-3 font-display text-xl font-bold text-white">Ready for Random Player Draw</h3>
                <p className="mt-1 max-w-xs text-xs text-slate-400">
                  {isAdmin
                    ? 'Click "Draw Random Player" above to randomly reveal the next player.'
                    : 'The next random player will appear on your screen momentarily.'}
                </p>
              </div>
            )}
          </Card>

          {/* CENTER: Live Bid, Highest Bidder, Countdown & Bid Controls */}
          <Card className="lg:col-span-5 flex flex-col justify-between gap-5 border-gold-400/25">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Badge variant={state.bidding_status === 'bidding' ? 'pitch' : 'gold'}>
                  STATUS: {state.bidding_status.replace(/_/g, ' ').toUpperCase()}
                </Badge>
                <div className="flex items-center gap-2 font-mono text-sm font-bold">
                  <Clock className={`h-4 w-4 ${remainingSeconds <= 5 ? 'text-crimson-400' : 'text-gold-400'}`} />
                  <span className={remainingSeconds <= 5 ? 'text-crimson-400' : 'text-white'}>
                    {state.bidding_status === 'bidding' ? `${remainingSeconds}s` : '--'}
                  </span>
                </div>
              </div>

              {/* Countdown progress bar */}
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-stadium-deep">
                <div
                  className={`h-full transition-all duration-200 ${
                    remainingSeconds <= 5 ? 'bg-crimson-500' : 'bg-gradient-to-r from-pitch-500 to-gold-400'
                  }`}
                  style={{ width: `${state.bidding_status === 'bidding' ? timerPercent : 0}%` }}
                />
              </div>

              {/* Highest Bid Display */}
              <div className="rounded-3xl border border-gold-400/30 bg-gradient-to-b from-stadium-deep to-black/70 p-6 text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-400">
                  {state.highest_bid ? 'Current Highest Bid' : 'Opening Base Price'}
                </p>
                <p className="mt-2 font-display text-4xl sm:text-5xl font-bold text-gold-400">
                  {currentPlayer
                    ? formatCurrency(state.highest_bid ?? currentPlayer.base_price, auction.currency)
                    : '—'}
                </p>

                {highestTeam ? (
                  <div
                    className="mx-auto mt-4 inline-flex items-center gap-2.5 rounded-2xl border px-4 py-2"
                    style={{
                      borderColor: highestTeam.theme_color,
                      backgroundColor: `${highestTeam.theme_color}20`,
                    }}
                  >
                    {highestTeam.logo_url ? (
                      <img src={highestTeam.logo_url} alt={highestTeam.team_name} className="h-7 w-7 rounded object-contain" />
                    ) : (
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded font-display text-xs font-bold text-white"
                        style={{ backgroundColor: highestTeam.theme_color }}
                      >
                        {highestTeam.team_code}
                      </span>
                    )}
                    <span className="font-display text-base font-bold text-white">{highestTeam.team_name}</span>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-400">No bids placed yet</p>
                )}
              </div>
            </div>

            {/* Participant Bid Console OR Live RTM Console */}
            <div className="space-y-3">
              {isRtmStage ? (
                <RtmPanel
                  auction={auction}
                  state={state}
                  currentPlayer={currentPlayer}
                  highestTeam={highestTeam}
                  rtmTeam={rtmTeam}
                  myTeam={myTeam}
                  isAdmin={isAdmin}
                  squads={squads}
                  busyAction={busyAction}
                  onRespondOffer={handleRespondRtmOffer}
                  onSubmitCounterBid={handleSubmitRtmCounter}
                  onFinalizeMatch={handleFinalizeRtmMatch}
                />
              ) : myTeam ? (
                <>
                  <div className="flex items-center justify-between rounded-xl border border-stadium-border bg-stadium-deep/80 px-3.5 py-2 text-xs">
                    <span className="text-slate-300">
                      Your Franchise: <strong className="text-white">{myTeam.team_name}</strong>
                    </span>
                    <span className="font-semibold text-pitch-400">
                      Purse: {formatCurrency(myTeam.remaining_purse, auction.currency)}
                    </span>
                  </div>

                  {(() => {
                    const minAllowed = normalizeAllowedIncrement(auction.minimum_increment)
                    const effectiveIncrement =
                      selectedIncrement < minAllowed ? minAllowed : selectedIncrement
                    const extraAboveMin = Math.max(0, effectiveIncrement - minAllowed)
                    const nextAmount = currentPlayer
                      ? state.highest_bid === null || state.highest_team_id === null
                        ? currentPlayer.base_price + extraAboveMin
                        : state.highest_bid + effectiveIncrement
                      : 0

                    const parsedMaxLimit =
                      personalMaxLimit.trim() !== '' && Number.isFinite(Number(personalMaxLimit))
                        ? Number(personalMaxLimit)
                        : null

                    const check = nextAmount
                      ? validateClientBidEligibility({
                          auction,
                          state,
                          currentPlayer: currentAp,
                          team: myTeam,
                          squads,
                          bidAmount: nextAmount,
                          nowMs: Date.now() + snapshot.serverTimeOffsetMs,
                        })
                      : { allowed: false, reason: 'Waiting for player nomination' }

                    const exceedsPersonalLimit =
                      parsedMaxLimit !== null && parsedMaxLimit > 0 && nextAmount > parsedMaxLimit

                    const blockedReason = exceedsPersonalLimit
                      ? `Next bid (${formatCurrency(nextAmount, auction.currency)}) exceeds your personal limit (${formatCurrency(parsedMaxLimit, auction.currency)})`
                      : check.reason

                    return (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3">
                          <div className="space-y-1.5">
                            <span className="block text-xs font-medium text-slate-300">
                              Bid Increment (₹10 L / ₹25 L Only)
                            </span>
                            <div className="grid grid-cols-2 gap-2">
                              {ALLOWED_BID_INCREMENTS.map((incVal) => {
                                const disabledOption = incVal < minAllowed
                                const isSelected = effectiveIncrement === incVal
                                const label = incVal === 1_000_000 ? '+₹10 Lakhs' : '+₹25 Lakhs'
                                return (
                                  <button
                                    key={incVal}
                                    type="button"
                                    disabled={disabledOption}
                                    onClick={() => setSelectedIncrement(incVal)}
                                    title={
                                      disabledOption
                                        ? `Auction minimum increment is ₹25 Lakhs`
                                        : `Bid using ${label} increment`
                                    }
                                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                                      disabledOption
                                        ? 'cursor-not-allowed border-stadium-border/50 bg-stadium-charcoal/40 text-slate-500'
                                        : isSelected
                                        ? 'border-gold-400 bg-gold-500/20 text-gold-300'
                                        : 'border-stadium-border bg-stadium-charcoal/70 text-slate-200 hover:border-gold-400/50'
                                    }`}
                                  >
                                    {label}
                                  </button>
                                )
                              })}
                            </div>
                            <p className="text-[11px] text-slate-400">
                              Active step: {formatCurrency(effectiveIncrement, auction.currency)}
                            </p>
                          </div>

                          <div>
                            <Input
                              label="My Max Bid Limit (Optional)"
                              type="number"
                              min={0}
                              placeholder="No cap (use purse)"
                              value={personalMaxLimit}
                              onChange={(e) => setPersonalMaxLimit(e.target.value)}
                              hint={
                                parsedMaxLimit && parsedMaxLimit > 0
                                  ? `Limit: ${formatCurrency(parsedMaxLimit, auction.currency)}`
                                  : 'Unlimited up to team purse'
                              }
                            />
                          </div>
                        </div>

                        <Button
                          variant="primary"
                          size="lg"
                          soundEffect="bid"
                          disabled={
                            !check.allowed ||
                            exceedsPersonalLimit ||
                            busyAction !== null ||
                            !nextAmount
                          }
                          loading={busyAction === `bid-${nextAmount}`}
                          onClick={() => void handlePlaceBid(nextAmount)}
                          title={blockedReason}
                          className="w-full h-auto py-3 flex-col"
                        >
                          <span className="text-[11px] font-bold uppercase tracking-widest opacity-90">Place Bid</span>
                          <span className="font-display text-xl font-bold">
                            {nextAmount ? formatCurrency(nextAmount, auction.currency) : '—'}
                          </span>
                        </Button>

                        {exceedsPersonalLimit && (
                          <p className="text-center text-xs font-medium text-crimson-400">{blockedReason}</p>
                        )}
                      </div>
                    )
                  })()}
                </>
              ) : myRole === 'spectator' ? (
                <div className="space-y-3 rounded-2xl border border-sky-400/35 bg-sky-500/5 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="sky">
                      <Eye className="h-3 w-3" />
                      SPECTATOR MODE · WATCHING LIVE BID
                    </Badge>
                    <span className="font-mono text-[11px] text-slate-300">
                      {spectatorCount} watching · Read-Only
                    </span>
                  </div>

                  {currentPlayerBids.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Latest Bids on {currentPlayer?.player_name ?? 'Current Player'}
                      </p>
                      <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                        {currentPlayerBids.map((b, idx) => {
                          const bidTeam = b.team ?? teams.find((t) => t.id === b.team_id)
                          return (
                            <div
                              key={b.id}
                              className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                                idx === 0
                                  ? 'border-gold-400/50 bg-gold-500/10 text-white'
                                  : 'border-stadium-border/70 bg-stadium-deep/80 text-slate-300'
                              }`}
                            >
                              <span className="font-semibold">
                                {bidTeam?.team_name ?? bidTeam?.team_code ?? 'Franchise'}
                              </span>
                              <span className="font-mono font-bold text-gold-300">
                                {formatCurrency(b.bid_amount, auction.currency)}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-300">
                      Live synchronized view active — bids, countdowns, and results update automatically in real time.
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      soundEffect="nav"
                      onClick={() => navigate(`/auctions/${auction.id}/squad`)}
                    >
                      View Squads
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      soundEffect="nav"
                      onClick={() => navigate(`/auctions/${auction.id}/purse`)}
                    >
                      Team Purses
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      soundEffect="nav"
                      onClick={() => navigate(`/auctions/${auction.id}/sold`)}
                    >
                      Sold List
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-stadium-border bg-stadium-deep/70 p-3 text-center text-xs text-slate-400">
                  {isAdmin
                    ? 'Administrator Mode — Use the control bar above to manage nominations & results.'
                    : 'No team assigned to your account in this auction.'}
                </div>
              )}
            </div>
          </Card>

          {/* RIGHT: All Participating Teams Purse & Squad Count */}
          <Card className="lg:col-span-3 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Trophy className="h-4 w-4 text-gold-400" />
                Teams ({teams.length})
              </h3>
              <span className="text-[11px] text-slate-400">Purse / Squad</span>
            </div>

            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {teams.map((t) => {
                const count = squads.filter((s) => s.team_id === t.id).length
                const isHighest = t.id === state.highest_team_id
                return (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between rounded-xl border p-2.5 transition-colors ${
                      isHighest
                        ? 'border-gold-400 bg-gold-500/15 shadow-gold-glow'
                        : 'border-stadium-border bg-stadium-deep/75'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {t.logo_url ? (
                        <img src={t.logo_url} alt={t.team_name} className="h-8 w-8 rounded-lg object-contain" />
                      ) : (
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-display text-xs font-bold text-white"
                          style={{ backgroundColor: t.theme_color }}
                        >
                          {t.team_code}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">{t.team_name}</p>
                        <p className="text-[11px] text-slate-400">
                          Squad {count}/{Math.min(t.squad_limit, auction.squad_maximum)}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs font-bold text-gold-300">
                      {formatCurrency(t.remaining_purse, auction.currency)}
                    </span>
                  </div>
                )
              })}
            </div>
          </Card>
        </div>
      </div>

      {/* Admin Manual Nomination Catalogue Modal */}
      <Modal
        open={nominationModalOpen}
        onOpenChange={setNominationModalOpen}
        title="Manual Player Nomination"
        description="Search and select the next player to nominate. The system never auto-nominates."
        className="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="relative sm:col-span-1">
              <Input
                placeholder="Search name, ID, category..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <SelectField
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              options={[
                { value: 'all', label: 'All Roles' },
                { value: 'batter', label: 'Batter' },
                { value: 'bowler', label: 'Bowler' },
                { value: 'all-rounder', label: 'All-Rounder' },
                { value: 'wicketkeeper', label: 'Wicketkeeper' },
              ]}
            />
            <SelectField
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: 'available', label: 'Available Only' },
                { value: 'unsold', label: 'Unsold' },
                { value: 'sold', label: 'Sold' },
                { value: 'all', label: 'All Statuses' },
              ]}
            />
          </div>

          <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
            {filteredCatalogue.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-400">
                <Search className="mx-auto mb-2 h-6 w-6 opacity-60" />
                No matching players found.
              </div>
            ) : (
              filteredCatalogue.map((ap) => (
                <div
                  key={ap.id}
                  className="flex flex-col gap-3 rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-stadium-charcoal">
                      <PlayerVisual
                        photoUrl={ap.player?.photo_url}
                        playerName={ap.player?.player_name ?? 'Player'}
                        nationality={ap.player?.nationality ?? 'India'}
                        role={ap.player?.player_role ?? 'batter'}
                        compact
                      />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-white">{ap.player?.player_name}</span>
                        <Badge variant="slate">{ap.player?.player_role}</Badge>
                        {ap.player?.player_category && <Badge variant="gold">{ap.player.player_category}</Badge>}
                      </div>
                      <p className="text-xs text-slate-400">
                        {ap.player?.nationality} · Base:{' '}
                        {formatCurrency(ap.player?.base_price ?? 0, auction.currency)} · Status:{' '}
                        <span className="uppercase text-slate-200">{ap.auction_status}</span>
                      </p>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    soundEffect="select_player"
                    disabled={ap.auction_status !== 'available' || busyAction !== null}
                    loading={busyAction === `nom-${ap.id}`}
                    onClick={async () => {
                      await runAdminAction(
                        `nom-${ap.id}`,
                        () => nominatePlayer(auction.id, ap.id),
                        `Nominated ${ap.player?.player_name}`
                      )
                      setNominationModalOpen(false)
                    }}
                  >
                    NOMINATE PLAYER
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>
    </>
  )
}
