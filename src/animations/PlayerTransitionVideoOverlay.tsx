import { useEffect, useRef } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { soundEngine } from '@/utils/audio'

export function PlayerTransitionVideoOverlay({
  visible,
  onComplete,
}: {
  visible: boolean
  onComplete: () => void
}) {
  const reducedMotion = useReducedMotion()
  const completedRef = useRef(false)

  useEffect(() => {
    if (!visible) {
      completedRef.current = false
      return
    }
    soundEngine.play('playerIntro')
    if (reducedMotion) {
      const t = window.setTimeout(() => {
        if (!completedRef.current) {
          completedRef.current = true
          onComplete()
        }
      }, 400)
      return () => window.clearTimeout(t)
    }

    // Safety fallback timer in case video duration metadata is slow or blocked
    const fallback = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true
        onComplete()
      }
    }, 6500)

    return () => window.clearTimeout(fallback)
  }, [visible, onComplete, reducedMotion])

  const finish = () => {
    if (!completedRef.current) {
      completedRef.current = true
      onComplete()
    }
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.45, ease: 'easeInOut' }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-md"
        >
          <div className="relative h-full w-full max-w-5xl max-h-[82vh] mx-4 overflow-hidden rounded-3xl border border-gold-400/40 shadow-gold-glow bg-black">
            <video
              src="/assets/media/between_players.mp4"
              autoPlay
              muted
              playsInline
              preload="auto"
              onEnded={finish}
              onError={finish}
              className="h-full w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/40" />
            <div className="pointer-events-none absolute bottom-5 left-6 flex items-center gap-3">
              <img
                src="/assets/media/bppl_logo.jpg"
                alt="BPPL Cricket"
                className="h-10 w-10 rounded-xl border border-gold-400/50 object-cover"
              />
              <div>
                <p className="font-display text-sm font-bold uppercase tracking-[0.22em] text-gold-300">
                  Next Player Incoming
                </p>
                <p className="text-xs text-slate-300">BPPL Live Cricket Auction</p>
              </div>
            </div>
            <button
              type="button"
              onClick={finish}
              className="absolute right-4 top-4 rounded-xl border border-white/20 bg-black/60 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-black/85 hover:text-white"
            >
              Skip
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
