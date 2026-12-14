import { useEffect, useState } from 'react'
import { CheckCircle2, ShieldAlert, TrendingUp, XCircle } from 'lucide-react'
import type { Auction, AuctionState, Player, Team, TeamSquadEntry } from '@/types/database'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { formatCurrency } from '@/utils/currency'
import {
  ALLOWED_BID_INCREMENTS,
  normalizeAllowedIncrement,
  type AllowedBidIncrement,
} from '@/utils/auctionRules'

interface RtmPanelProps {
  auction: Auction
  state: AuctionState
  currentPlayer: Player | null
  highestTeam: Team | null
  rtmTeam: Team | null
  myTeam: Team | null
  isAdmin: boolean
  squads: TeamSquadEntry[]
  busyAction: string | null
  onRespondOffer: (accept: boolean) => Promise<void>
  onSubmitCounterBid: (newBid: number | null) => Promise<void>
  onFinalizeMatch: (match: boolean) => Promise<void>
}

function getTeamPurseCheck(
  auction: Auction,
  team: Team | null,
  player: Player | null,
  squads: TeamSquadEntry[],
  amount: number
): { allowed: boolean; reason?: string } {
  if (!team || !player) return { allowed: false, reason: 'Team or player missing' }
  const teamSquad = squads.filter((s) => s.team_id === team.id)
  const squadLimit = Math.min(team.squad_limit, auction.squad_maximum)
  if (teamSquad.length >= squadLimit) {
    return { allowed: false, reason: 'Squad limit reached' }
  }
  const homeCountry = (auction.home_country || 'India').trim().toLowerCase()
  const isOverseas = player.nationality.trim().toLowerCase() !== homeCountry
  if (isOverseas && auction.overseas_limit !== null) {
    const overseasCount = teamSquad.filter(
      (s) => s.player && s.player.nationality.trim().toLowerCase() !== homeCountry
    ).length
    if (overseasCount >= auction.overseas_limit) {
      return { allowed: false, reason: `Overseas limit (${auction.overseas_limit}) reached` }
    }
  }
  if (amount > team.remaining_purse) {
    return { allowed: false, reason: 'Insufficient remaining purse' }
  }
  const remainingMandatory = Math.max(0, auction.squad_minimum - (teamSquad.length + 1))
  const reserve = remainingMandatory * Math.max(0, auction.min_base_price)
  if (team.remaining_purse - amount < reserve) {
    return {
      allowed: false,
      reason: `Must keep ${formatCurrency(reserve, auction.currency)} reserved for ${remainingMandatory} mandatory slot(s)`,
    }
  }
  return { allowed: true }
}

export function RtmPanel({
  auction,
  state,
  currentPlayer,
  highestTeam,
  rtmTeam,
  myTeam,
  isAdmin,
  squads,
  busyAction,
  onRespondOffer,
  onSubmitCounterBid,
  onFinalizeMatch,
}: RtmPanelProps) {
  const currentBid = state.highest_bid ?? 0
  const minAllowedInc = normalizeAllowedIncrement(auction.minimum_increment)
  const [selectedRtmIncrement, setSelectedRtmIncrement] = useState<AllowedBidIncrement>(minAllowedInc)

  useEffect(() => {
    setSelectedRtmIncrement((prev) => (prev < minAllowedInc ? minAllowedInc : prev))
  }, [minAllowedInc, state.bidding_status, state.current_auction_player_id])

  const effectiveRtmInc = selectedRtmIncrement < minAllowedInc ? minAllowedInc : selectedRtmIncrement
  const counterBid = currentBid + effectiveRtmInc

  const isRtmOwner = Boolean(!isAdmin && myTeam?.id && rtmTeam?.id && myTeam.id === rtmTeam.id)
  const isHighestOwner = Boolean(!isAdmin && myTeam?.id && highestTeam?.id && myTeam.id === highestTeam.id)

  const stepIndex =
    state.bidding_status === 'rtm_offer'
      ? 1
      : state.bidding_status === 'rtm_counter'
      ? 2
      : 3

  const counterCheck = getTeamPurseCheck(auction, highestTeam, currentPlayer, squads, counterBid)

  const rtmMatchCheck = getTeamPurseCheck(auction, rtmTeam, currentPlayer, squads, currentBid)

  return (
    <div className="space-y-4 rounded-2xl border-2 border-gold-400/50 bg-gradient-to-b from-gold-500/10 to-stadium-deep/95 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="gold">RIGHT TO MATCH (RTM)</Badge>
          {rtmTeam && (
            <span className="text-xs font-semibold text-white">
              Previous Team: <span className="text-gold-300">{rtmTeam.team_name}</span>
            </span>
          )}
        </div>
        <span className="text-[11px] font-mono text-slate-300">Step {stepIndex} of 3</span>
      </div>

      {/* 3-step RTM progress pills */}
      <div className="grid grid-cols-3 gap-1.5 text-[10px] font-semibold uppercase tracking-wider">
        <div
          className={`rounded-lg border px-2 py-1.5 text-center ${
            stepIndex === 1
              ? 'border-gold-400 bg-gold-500/20 text-gold-300'
              : 'border-stadium-border bg-stadium-charcoal/60 text-slate-400'
          }`}
        >
          1. Offer RTM
        </div>
        <div
          className={`rounded-lg border px-2 py-1.5 text-center ${
            stepIndex === 2
              ? 'border-gold-400 bg-gold-500/20 text-gold-300'
              : 'border-stadium-border bg-stadium-charcoal/60 text-slate-400'
          }`}
        >
          2. Final Raise
        </div>
        <div
          className={`rounded-lg border px-2 py-1.5 text-center ${
            stepIndex === 3
              ? 'border-gold-400 bg-gold-500/20 text-gold-300'
              : 'border-stadium-border bg-stadium-charcoal/60 text-slate-400'
          }`}
        >
          3. Match Bid
        </div>
      </div>

      {/* STEP 1: OFFER RTM TO PREVIOUS TEAM */}
      {state.bidding_status === 'rtm_offer' && (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-slate-200">
            <strong>{highestTeam?.team_name}</strong> won the bidding at{' '}
            <strong className="text-gold-300">{formatCurrency(currentBid, auction.currency)}</strong>.{' '}
            As <strong>{currentPlayer?.player_name}</strong>&apos;s previous franchise,{' '}
            <strong className="text-gold-300">{rtmTeam?.team_name}</strong> can exercise Right to Match.
          </p>

          {isRtmOwner ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="pitch"
                soundEffect="rtm_accept"
                loading={busyAction === 'rtm-accept'}
                disabled={busyAction !== null || !rtmMatchCheck.allowed}
                onClick={() => void onRespondOffer(true)}
                title={rtmMatchCheck.reason}
              >
                <CheckCircle2 className="h-4 w-4" />
                Accept RTM
              </Button>
              <Button
                variant="danger"
                soundEffect="rtm_reject"
                loading={busyAction === 'rtm-decline'}
                disabled={busyAction !== null}
                onClick={() => void onRespondOffer(false)}
              >
                <XCircle className="h-4 w-4" />
                Decline RTM
              </Button>
            </div>
          ) : (
            <div className="rounded-xl border border-stadium-border bg-stadium-charcoal/70 px-3 py-2.5 text-center text-xs text-slate-300">
              Waiting for <strong>{rtmTeam?.team_name}</strong> to accept or decline RTM...
              {isAdmin && (
                <div className="mt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    soundEffect="rtm_reject"
                    loading={busyAction === 'rtm-decline'}
                    disabled={busyAction !== null}
                    onClick={() => void onRespondOffer(false)}
                  >
                    Admin: Decline / Skip RTM
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 2: HIGHEST BIDDER ONE FINAL INCREASE */}
      {state.bidding_status === 'rtm_counter' && (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-slate-200">
            <strong className="text-gold-300">{rtmTeam?.team_name}</strong> accepted RTM!{' '}
            <strong>{highestTeam?.team_name}</strong> now gets <strong>one final bid increase</strong> before{' '}
            {rtmTeam?.team_name} decides whether to match.
          </p>

          {isHighestOwner ? (
            <div className="space-y-2.5">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-300">
                  Final Bid Increment (₹10 L / ₹25 L Only)
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {ALLOWED_BID_INCREMENTS.map((incVal) => {
                    const disabledOption = incVal < minAllowedInc
                    const isSelected = effectiveRtmInc === incVal
                    const label = incVal === 1_000_000 ? '+₹10 Lakhs' : '+₹25 Lakhs'
                    return (
                      <button
                        key={incVal}
                        type="button"
                        disabled={disabledOption}
                        onClick={() => setSelectedRtmIncrement(incVal)}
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
              </div>

              {!counterCheck.allowed && (
                <p className="text-xs font-medium text-crimson-400">{counterCheck.reason}</p>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  variant="primary"
                  soundEffect="bid"
                  loading={busyAction === 'rtm-counter'}
                  disabled={busyAction !== null || !counterCheck.allowed}
                  onClick={() => void onSubmitCounterBid(counterBid)}
                >
                  <TrendingUp className="h-4 w-4" />
                  Raise to {formatCurrency(counterBid || 0, auction.currency)}
                </Button>
                <Button
                  variant="secondary"
                  soundEffect="rtm_reject"
                  loading={busyAction === 'rtm-pass'}
                  disabled={busyAction !== null}
                  onClick={() => void onSubmitCounterBid(null)}
                >
                  Keep {formatCurrency(currentBid, auction.currency)}
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-stadium-border bg-stadium-charcoal/70 px-3 py-2.5 text-center text-xs text-slate-300">
              Waiting for <strong>{highestTeam?.team_name}</strong> to submit one final bid increase or keep{' '}
              {formatCurrency(currentBid, auction.currency)}...
              {isAdmin && (
                <div className="mt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    soundEffect="rtm_reject"
                    loading={busyAction === 'rtm-pass'}
                    disabled={busyAction !== null}
                    onClick={() => void onSubmitCounterBid(null)}
                  >
                    Admin: Skip Final Increase
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 3: PREVIOUS TEAM MATCH OR DECLINE */}
      {state.bidding_status === 'rtm_match' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stadium-border bg-stadium-charcoal/60 px-3 py-2 text-xs">
            <span className="text-slate-300">
              Original Bid:{' '}
              <strong className="text-white">
                {formatCurrency(state.rtm_initial_bid ?? currentBid, auction.currency)}
              </strong>
            </span>
            <span className="text-gold-300 font-semibold">
              Final Price to Match: {formatCurrency(currentBid, auction.currency)}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-slate-200">
            <strong className="text-gold-300">{rtmTeam?.team_name}</strong> can match{' '}
            <strong className="text-gold-300">{formatCurrency(currentBid, auction.currency)}</strong> to sign{' '}
            <strong>{currentPlayer?.player_name}</strong> via RTM, or decline so{' '}
            <strong>{highestTeam?.team_name}</strong> keeps the player.
          </p>

          {isRtmOwner ? (
            <div className="space-y-2">
              {!rtmMatchCheck.allowed && (
                <div className="flex items-center gap-2 rounded-xl border border-crimson-500/40 bg-crimson-500/10 px-3 py-2 text-xs text-crimson-300">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>Cannot match {formatCurrency(currentBid, auction.currency)}: {rtmMatchCheck.reason}</span>
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  variant="pitch"
                  soundEffect="rtm_accept"
                  loading={busyAction === 'rtm-match-yes'}
                  disabled={busyAction !== null || !rtmMatchCheck.allowed}
                  onClick={() => void onFinalizeMatch(true)}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Match {formatCurrency(currentBid, auction.currency)} (RTM)
                </Button>
                <Button
                  variant="danger"
                  soundEffect="rtm_reject"
                  loading={busyAction === 'rtm-match-no'}
                  disabled={busyAction !== null}
                  onClick={() => void onFinalizeMatch(false)}
                >
                  <XCircle className="h-4 w-4" />
                  Decline (To {highestTeam?.team_code || highestTeam?.team_name})
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-stadium-border bg-stadium-charcoal/70 px-3 py-2.5 text-center text-xs text-slate-300">
              Waiting for <strong>{rtmTeam?.team_name}</strong> to match{' '}
              {formatCurrency(currentBid, auction.currency)} or decline...
              {isAdmin && (
                <div className="mt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    soundEffect="rtm_reject"
                    loading={busyAction === 'rtm-match-no'}
                    disabled={busyAction !== null}
                    onClick={() => void onFinalizeMatch(false)}
                  >
                    Admin: Decline Match
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
