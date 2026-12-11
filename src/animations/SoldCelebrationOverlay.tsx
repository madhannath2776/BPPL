import { useEffect } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import confetti from 'canvas-confetti'
import type { Player, Team } from '@/types/database'
import { formatCurrency } from '@/utils/currency'
import { soundEngine } from '@/utils/audio'

export function SoldCelebrationOverlay({
  visible,
  player,
  team,
  finalPrice,
  currency,
  onDone,
}: {
  visible: boolean
  player: Player | null
  team: Team | null
  finalPrice: number | null
  currency: string
  onDone: () => void
}) {
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    if (!visible || !player || !team) return
    soundEngine.play('sold')
    if (!reducedMotion) {
      void confetti({
        particleCount: 90,
        spread: 75,
        origin: { y: 0.6 },
        colors: ['#F59E0B', '#FDE68A', '#10B981', team.theme_color || '#FFFFFF'],
      })
    }
    const timer = window.setTimeout(onDone, reducedMotion ? 1600 : 3200)
    return () => window.clearTimeout(timer)
  }, [visible, player, team, onDone, reducedMotion])

  return (
    <AnimatePresence>
      {visible && player && team && finalPrice !== null && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md"
        >
          <motion.div
            initial={{ scale: 0.78, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 220, damping: 18 }}
            className="mx-4 w-full max-w-lg rounded-3xl border-2 border-gold-400 bg-gradient-to-b from-stadium-surface via-stadium-navy to-black p-7 text-center shadow-gold-glow"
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
                {player.photo_url ? (
                  <img src={player.photo_url} alt={player.player_name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-display text-2xl font-bold text-gold-300">
                    {player.player_name.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>
              <div className="text-left">
                <h2 className="font-display text-2xl font-bold text-white">{player.player_name}</h2>
                <p className="text-xs uppercase tracking-wider text-slate-400">{player.player_role}</p>
                <p className="mt-2 font-display text-3xl font-bold text-gold-400">
                  {formatCurrency(finalPrice, currency)}
                </p>
              </div>
            </div>

            <div
              className="mt-6 flex items-center justify-center gap-3 rounded-2xl border p-3.5"
              style={{ borderColor: team.theme_color, backgroundColor: `${team.theme_color}1A` }}
            >
              {team.logo_url ? (
                <img src={team.logo_url} alt={team.team_name} className="h-10 w-10 rounded-lg object-contain" />
              ) : (
                <span
                  className="flex h-10 w-10 items-center justify-center rounded-lg font-display text-sm font-bold text-white"
                  style={{ backgroundColor: team.theme_color }}
                >
                  {team.team_code}
                </span>
              )}
              <div className="text-left">
                <p className="text-[11px] uppercase tracking-wider text-slate-300">Winning Franchise</p>
                <p className="font-display text-lg font-bold text-white">{team.team_name}</p>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
