import { useEffect } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import type { Player } from '@/types/database'
import { formatCurrency } from '@/utils/currency'
import { getCountryBadge } from '@/utils/auctionRules'
import { soundEngine } from '@/utils/audio'

export function PlayerRevealOverlay({
  visible,
  player,
  currency,
  onComplete,
}: {
  visible: boolean
  player: Player | null
  currency: string
  onComplete: () => void
}) {
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    if (!visible || !player) return
    soundEngine.play('stadium')
    const batTimer = window.setTimeout(() => soundEngine.play('batSwing'), 450)
    const impactTimer = window.setTimeout(() => soundEngine.play('ballImpact'), 720)
    const doneTimer = window.setTimeout(onComplete, reducedMotion ? 900 : 2800)
    return () => {
      window.clearTimeout(batTimer)
      window.clearTimeout(impactTimer)
      window.clearTimeout(doneTimer)
    }
  }, [visible, player, onComplete, reducedMotion])

  return (
    <AnimatePresence>
      {visible && player && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-stadium-navy/92 backdrop-blur-md"
        >
          {/* Stadium floodlights */}
          <motion.div
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5 }}
            className="absolute inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(251,191,36,0.28),transparent_42%),radial-gradient(circle_at_80%_15%,rgba(16,185,129,0.24),transparent_42%)]"
          />

          {/* Cricket ball & motion trail + bat swing */}
          {!reducedMotion && (
            <>
              <motion.div
                initial={{ x: '-55vw', y: 40, scale: 0.6, opacity: 0 }}
                animate={{ x: ['-55vw', '-8vw', '60vw'], y: [40, 0, -35], scale: [0.6, 1.15, 0.9], opacity: [0, 1, 0] }}
                transition={{ duration: 1.1, ease: 'easeInOut' }}
                className="absolute flex items-center"
              >
                <div className="h-2 w-28 rounded-full bg-gradient-to-r from-transparent via-amber-400 to-red-500 blur-[1px]" />
                <div className="h-6 w-6 rounded-full border-2 border-amber-200 bg-gradient-to-br from-red-500 to-red-800 shadow-[0_0_24px_rgba(239,68,68,0.85)]" />
              </motion.div>

              <motion.div
                initial={{ rotate: -65, opacity: 0, scale: 0.8 }}
                animate={{ rotate: [-65, 25, 10], opacity: [0, 1, 0], scale: [0.8, 1.05, 1] }}
                transition={{ delay: 0.38, duration: 0.55 }}
                className="absolute h-44 w-7 rounded-b-xl rounded-t-md border border-amber-200/40 bg-gradient-to-b from-amber-200 via-amber-500 to-amber-800 shadow-gold-glow"
                style={{ transformOrigin: 'top center' }}
              />
            </>
          )}

          {/* Player Card Reveal */}
          <motion.div
            initial={{ opacity: 0, scale: 0.85, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ delay: reducedMotion ? 0 : 0.75, duration: 0.45, type: 'spring' }}
            className="relative mx-4 w-full max-w-lg rounded-3xl border border-gold-400/50 bg-gradient-to-b from-stadium-surface to-stadium-navy p-6 text-center shadow-gold-glow"
          >
            <p className="text-xs font-bold uppercase tracking-[0.3em] text-gold-400">Player Nomination Reveal</p>
            <div className="mx-auto mt-4 h-36 w-36 overflow-hidden rounded-2xl border-2 border-gold-400/60 bg-stadium-charcoal">
              {player.photo_url ? (
                <img src={player.photo_url} alt={player.player_name} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center font-display text-4xl font-bold text-gold-300">
                  {player.player_name.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
            <h2 className="mt-4 font-display text-3xl font-bold text-white">{player.player_name}</h2>
            <p className="mt-1 text-sm text-slate-300">
              {getCountryBadge(player.nationality)} {player.nationality} ·{' '}
              <span className="uppercase text-pitch-400 font-semibold">{player.player_role}</span>
            </p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-gold-400/40 bg-gold-500/15 px-5 py-2">
              <span className="text-xs uppercase tracking-wider text-slate-300">Base Price</span>
              <span className="font-display text-xl font-bold text-gold-300">
                {formatCurrency(player.base_price, currency)}
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
