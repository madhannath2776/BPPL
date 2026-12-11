import { useMemo, useState } from 'react'
import { CheckCircle2, Lock, ShieldCheck, Sparkles, XCircle } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { retainPlayer, unretainPlayer } from '@/services/auctionService'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { PlayerVisual } from '@/components/auction/PlayerVisual'
import { formatCurrency } from '@/utils/currency'

export function RetentionRtmPage() {
  const { snapshot, myRole, myTeam, isAdmin, resync } = useAuctionRoom()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const { auction, teams, squads } = snapshot

  const [busyPlayerId, setBusyPlayerId] = useState<string | null>(null)

  const isTeamOwner = myRole === 'team_owner' && Boolean(myTeam)
  const isAuctionEnded = auction.status === 'completed'
  const canEditRetention = isTeamOwner && auction.retention_enabled && isAuctionEnded

  const mySquad = useMemo(
    () => (myTeam ? squads.filter((s) => s.team_id === myTeam.id) : []),
    [squads, myTeam]
  )

  const myRetainedCount = useMemo(
    () => mySquad.filter((s) => s.purchase_type === 'retention').length,
    [mySquad]
  )

  const retainedEntries = useMemo(
    () => squads.filter((s) => s.purchase_type === 'retention'),
    [squads]
  )

  const handleToggleRetain = async (auctionPlayerId: string, currentlyRetained: boolean, playerName: string) => {
    setBusyPlayerId(auctionPlayerId)
    try {
      await runWithLoading('Updating team retention...', async () => {
        if (currentlyRetained) {
          await unretainPlayer(auction.id, auctionPlayerId)
          notify({ title: `Removed retention for ${playerName}`, variant: 'info' })
        } else {
          await retainPlayer(auction.id, auctionPlayerId)
          notify({ title: `${playerName} retained at sold price`, variant: 'success' })
        }
        await resync()
      })
    } catch (err) {
      notify({
        title: 'Retention update failed',
        description: err instanceof Error ? err.message : 'Unable to update retention',
        variant: 'error',
      })
    } finally {
      setBusyPlayerId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Direct Team Owner Retention Section */}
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
                <CardTitle>{myTeam.team_name} · Direct Team Retention</CardTitle>
                <CardDescription>
                  Select players sold to your team in this auction for retention at the same purchase price.
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={auction.retention_enabled ? 'gold' : 'slate'}>
                Slots: {myRetainedCount} / {auction.max_retained_players}
              </Badge>
              <Badge variant={isAuctionEnded ? 'pitch' : 'sky'}>
                {isAuctionEnded ? 'RETENTION OPEN' : `AUCTION ${auction.status.toUpperCase()}`}
              </Badge>
            </div>
          </CardHeader>

          {!auction.retention_enabled ? (
            <div className="flex items-center gap-3 rounded-2xl border border-stadium-border bg-stadium-deep/80 p-4 text-sm text-slate-300">
              <Lock className="h-5 w-5 shrink-0 text-slate-400" />
              <p>Player retention is currently disabled in Auction Settings.</p>
            </div>
          ) : !isAuctionEnded ? (
            <div className="flex items-center gap-3 rounded-2xl border border-gold-400/30 bg-gold-500/10 p-4 text-sm text-gold-200">
              <Lock className="h-5 w-5 shrink-0 text-gold-400" />
              <p>
                Direct team retention opens after the auction ends. Once completed, you can retain up to{' '}
                <strong>{auction.max_retained_players}</strong> player(s) sold to <strong>{myTeam.team_name}</strong>{' '}
                at their exact sold price.
              </p>
            </div>
          ) : null}

          {mySquad.length === 0 ? (
            <p className="text-sm text-slate-400">
              No players have been sold to {myTeam.team_name} in this auction yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {mySquad.map((entry) => {
                const isRetained = entry.purchase_type === 'retention'
                const limitReached = myRetainedCount >= auction.max_retained_players
                const playerName = entry.player?.player_name ?? 'Player'
                const priceLabel = formatCurrency(entry.purchase_price, auction.currency)

                return (
                  <div
                    key={entry.id}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition-colors ${
                      isRetained
                        ? 'border-gold-400/60 bg-gold-500/10'
                        : 'border-stadium-border bg-stadium-deep/80'
                    }`}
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
                          <Badge variant={isRetained ? 'gold' : 'pitch'}>
                            {isRetained ? 'RETAINED' : 'SOLD'}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-xs capitalize text-slate-400">
                          {entry.player?.player_role} · {entry.player?.nationality}
                        </p>
                        <p className="mt-1.5 font-mono text-sm font-bold text-gold-300">
                          {priceLabel}{' '}
                          <span className="font-sans text-[11px] font-normal text-slate-400">
                            (same sold price)
                          </span>
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant={isRetained ? 'outline' : 'primary'}
                      loading={busyPlayerId === entry.auction_player_id}
                      disabled={
                        !canEditRetention ||
                        busyPlayerId !== null ||
                        (!isRetained && limitReached)
                      }
                      onClick={() =>
                        void handleToggleRetain(entry.auction_player_id, isRetained, playerName)
                      }
                      className="w-full"
                    >
                      {isRetained ? (
                        <>
                          <XCircle className="h-4 w-4" />
                          Remove Retention
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          Retain at {priceLabel}
                        </>
                      )}
                    </Button>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      ) : (
        <Card className="border-stadium-border bg-stadium-surface/90">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">Direct Team Retention</h2>
              <p className="mt-1 text-sm text-slate-300">
                {isAdmin
                  ? 'Retention is controlled directly by each Team Owner, not by the Admin. Once you end the auction, each franchise owner can select up to '
                  : 'Retention is controlled directly by assigned Team Owners once the auction ends. Each franchise can retain up to '}
                <strong>{auction.max_retained_players}</strong> player(s) sold to their own squad at their exact sold
                price. No team can claim another franchise&apos;s players.
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Team Retention Quota Summary */}
      <Card className="space-y-4">
        <CardHeader>
          <div>
            <CardTitle>Franchise Retention Summary</CardTitle>
            <CardDescription>
              {auction.retention_enabled
                ? `Each team may retain up to ${auction.max_retained_players} player(s) from their own sold squad after the auction ends.`
                : 'Retention is disabled in Auction Settings.'}
            </CardDescription>
          </div>
          <Sparkles className="h-5 w-5 text-gold-400" />
        </CardHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {teams.map((team) => {
            const teamRetained = retainedEntries.filter((r) => r.team_id === team.id)
            const teamTotalSquad = squads.filter((s) => s.team_id === team.id).length
            return (
              <div
                key={team.id}
                className="rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3.5 space-y-2.5"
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
                      <p className="text-[11px] text-slate-400">Sold Squad: {teamTotalSquad}</p>
                    </div>
                  </div>
                  <Badge variant={teamRetained.length > 0 ? 'gold' : 'slate'}>
                    {teamRetained.length} / {auction.max_retained_players}
                  </Badge>
                </div>

                {teamRetained.length > 0 ? (
                  <div className="space-y-1.5 border-t border-stadium-border/60 pt-2">
                    {teamRetained.map((r) => (
                      <div key={r.id} className="flex items-center justify-between text-xs">
                        <span className="truncate font-medium text-slate-200">
                          {r.player?.player_name}
                        </span>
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
