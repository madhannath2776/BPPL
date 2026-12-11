import { useEffect } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import confetti from 'canvas-confetti'
import type { Player, Team } from '@/types/database'
import { formatCurrency } from '@/utils/currency'
import { soundEngine } from '@/utils/audio'
import { PlayerVisual } from '@/components/auction/PlayerVisual'

function CheerGirlDancer({
  side,
  reducedMotion,
}: {
  side: 'left' | 'right'
  reducedMotion: boolean | null
}) {
  const flip = side === 'right' ? -1 : 1
  return (
    <motion.div
      animate={
        reducedMotion
          ? undefined
          : {
              y: [0, -16, 0, -12, 0],
              rotate: [0, 5 * flip, -4 * flip, 6 * flip, 0],
              scale: [1, 1.07, 0.98, 1.06, 1],
            }
      }
      transition={{
        duration: 1.05,
        repeat: Infinity,
        ease: 'easeInOut',
        delay: side === 'right' ? 0.18 : 0,
      }}
      className="flex shrink-0 flex-col items-center select-none"
      aria-label={`Cheer dancer ${side}`}
    >
      <img
        src="/assets/media/cheer_girl.png"
        alt="Winning team cheerleader"
        className={`h-40 w-32 sm:h-52 sm:w-40 object-contain drop-shadow-[0_10px_24px_rgba(245,158,11,0.45)] ${
          side === 'right' ? '-scale-x-100' : ''
        }`}
      />
    </motion.div>
  )
}

export function SoldCelebrationOverlay({
  visible,
  player,
  team,
  finalPrice,
  currency,
  showCheerDancers = false,
  onDone,
}: {
  visible: boolean
  player: Player | null
  team: Team | null
  finalPrice: number | null
  currency: string
  showCheerDancers?: boolean
  onDone: () => void
}) {
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    if (!visible || !player || !team) return
    soundEngine.play('sold')
    const cheerTimer = window.setTimeout(() => soundEngine.play('cheer'), 280)
    const danceCheerTimer = showCheerDancers
      ? window.setTimeout(() => soundEngine.play('cheer'), 1250)
      : null
    if (!reducedMotion) {
      void confetti({
        particleCount: 110,
        spread: 85,
        origin: { y: 0.58 },
        colors: ['#F59E0B', '#FDE68A', '#10B981', team.theme_color || '#FFFFFF'],
      })
    }
    const timer = window.setTimeout(onDone, reducedMotion ? 1800 : 3800)
    return () => {
      window.clearTimeout(cheerTimer)
      if (danceCheerTimer !== null) window.clearTimeout(danceCheerTimer)
      window.clearTimeout(timer)
    }
  }, [visible, player, team, showCheerDancers, onDone, reducedMotion])

  const teamColor = team?.theme_color || '#F59E0B'

  return (
    <AnimatePresence>
      {visible && player && team && finalPrice !== null && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/82 backdrop-blur-md"
        >
          <motion.div
            initial={{ scale: 0.78, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 220, damping: 18 }}
            className="mx-4 w-full max-w-3xl rounded-3xl border-2 border-gold-400 bg-gradient-to-b from-stadium-surface via-stadium-navy to-black p-6 sm:p-8 text-center shadow-gold-glow"
          >
            <motion.div
              initial={{ scale: 1.8, rotate: -14, opacity: 0 }}
              animate={{ scale: 1, rotate: -4, opacity: 1 }}
              transition={{ delay: 0.15, type: 'spring' }}
              className="mx-auto inline-block rounded-xl border-2 border-pitch-400 bg-pitch-500/20 px-6 py-1.5 font-display text-3xl font-bold tracking-[0.25em] text-pitch-400"
            >
              SOLD!
            </motion.div>

            <div className="mt-5 flex items-center justify-center gap-4">
              <div className="h-24 w-24 overflow-hidden rounded-2xl border-2 border-gold-400/60 bg-stadium-charcoal">
                <PlayerVisual
                  photoUrl={player.photo_url}
                  playerName={player.player_name}
                  nationality={player.nationality}
                  role={player.player_role}
                  compact
                />
              </div>
              <div className="text-left">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">{player.player_name}</h2>
                <p className="text-xs uppercase tracking-wider text-slate-400">{player.player_role}</p>
                <p className="mt-2 font-display text-3xl font-bold text-gold-400">
                  {formatCurrency(finalPrice, currency)}
                </p>
              </div>
            </div>

            {/* Cheer Girls Dance on Both Sides ONLY for the Winning Sold Team (never Admin) */}
            <div className="mt-5 flex items-center justify-center gap-2 sm:gap-5">
              {showCheerDancers && <CheerGirlDancer side="left" reducedMotion={reducedMotion} />}

              <motion.div
                animate={reducedMotion ? undefined : { scale: [1, 1.03, 1] }}
                transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
                className="flex flex-1 max-w-xs items-center justify-center gap-3 rounded-2xl border-2 px-4 py-3.5 shadow-lg"
                style={{ borderColor: teamColor, backgroundColor: `${teamColor}26` }}
              >
                {team.logo_url ? (
                  <img src={team.logo_url} alt={team.team_name} className="h-12 w-12 rounded-lg object-contain" />
                ) : (
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg font-display text-sm font-bold text-white"
                    style={{ backgroundColor: teamColor }}
                  >
                    {team.team_code}
                  </span>
                )}
                <div className="min-w-0 text-left">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-gold-300">
                    Winning Franchise
                  </p>
                  <p className="truncate font-display text-lg sm:text-xl font-bold text-white">
                    {team.team_name}
                  </p>
                </div>
              </motion.div>

              {showCheerDancers && <CheerGirlDancer side="right" reducedMotion={reducedMotion} />}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
