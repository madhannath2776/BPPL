import { useEffect } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import type { Player } from '@/types/database'
import { formatCurrency } from '@/utils/currency'
import { soundEngine } from '@/utils/audio'

export function UnsoldResultOverlay({
  visible,
  player,
  currency,
  onDone,
}: {
  visible: boolean
  player: Player | null
  currency: string
  onDone: () => void
}) {
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    if (!visible || !player) return
    soundEngine.play('unsold')
    const timer = window.setTimeout(onDone, reducedMotion ? 1200 : 2200)
    return () => window.clearTimeout(timer)
  }, [visible, player, onDone, reducedMotion])

  return (
    <AnimatePresence>
      {visible && player && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ opacity: 0 }}
            className="mx-4 w-full max-w-md rounded-3xl border border-crimson-500/60 bg-gradient-to-b from-stadium-charcoal to-stadium-navy p-7 text-center shadow-stadium"
          >
            <motion.div
              initial={{ scale: 2, opacity: 0 }}
              animate={{ scale: 1, rotate: -6, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 18 }}
              className="inline-block rounded-xl border-4 border-crimson-500 bg-crimson-600/20 px-6 py-2 font-display text-3xl font-bold tracking-[0.25em] text-crimson-400"
            >
              UNSOLD
            </motion.div>
            <div className="mx-auto mt-5 h-24 w-24 overflow-hidden rounded-2xl border border-slate-600 bg-stadium-surface grayscale">
              {player.photo_url ? (
                <img src={player.photo_url} alt={player.player_name} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center font-display text-2xl font-bold text-slate-300">
                  {player.player_name.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
            <h3 className="mt-4 font-display text-2xl font-bold text-white">{player.player_name}</h3>
            <p className="mt-1 text-sm text-slate-400">
              Base Price: {formatCurrency(player.base_price, currency)}
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
