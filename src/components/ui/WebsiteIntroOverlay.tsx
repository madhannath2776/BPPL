import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { Play, Sparkles } from 'lucide-react'
import { introAudio } from '@/utils/audio'
import { SoundControls } from '@/components/ui/SoundControls'
import { Button } from '@/components/ui/Button'

export function WebsiteIntroOverlay({
  visible,
  onComplete,
}: {
  visible: boolean
  onComplete: () => void
}) {
  const reducedMotion = useReducedMotion()
  const [needsInteraction, setNeedsInteraction] = useState(false)
  const [transitioningOut, setTransitioningOut] = useState(false)
  const [clickedEnter, setClickedEnter] = useState(false)
  const doneRef = useRef(false)

  useEffect(() => {
    if (!visible) return
    doneRef.current = false
    introAudio.preload()

    let completeTimer: number | undefined
    let active = true

    void introAudio.tryStartIntro().then((started) => {
      if (!active) return
      if (!started) {
        setNeedsInteraction(true)
        return
      }
      setNeedsInteraction(false)
      setTransitioningOut(true)
      completeTimer = window.setTimeout(
        () => {
          if (!doneRef.current) {
            doneRef.current = true
            onComplete()
          }
        },
        reducedMotion ? 400 : 1200
      )
    })

    return () => {
      active = false
      if (completeTimer !== undefined) {
        window.clearTimeout(completeTimer)
      }
    }
  }, [visible, onComplete, reducedMotion])

  const handleEnterAuction = async () => {
    if (transitioningOut) return
    setNeedsInteraction(false)
    setClickedEnter(true)
    setTransitioningOut(true)
    await introAudio.playFromUserInteraction()
    window.setTimeout(
      () => {
        if (!doneRef.current) {
          doneRef.current = true
          onComplete()
        }
      },
      reducedMotion ? 250 : 600
    )
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: 'easeInOut' }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-black px-6 text-center"
        >
          {/* Stadium golden spotlight backdrop */}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(245,158,11,0.28),rgba(234,179,8,0.08)_38%,rgba(0,0,0,0.98)_72%)]" />
          <div className="pointer-events-none absolute -top-32 h-96 w-96 rounded-full bg-gold-500/15 blur-3xl" />

          {/* Sound ON/OFF control */}
          <div className="absolute right-5 top-5 z-20">
            <SoundControls />
          </div>

          <motion.div
            initial={reducedMotion ? false : { scale: 0.84, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.75, ease: 'easeOut' }}
            className="relative z-10 flex max-w-lg flex-col items-center space-y-6"
          >
            {/* Prominent centered animated BPPL Logo GIF */}
            <div className="relative">
              <div className="pointer-events-none absolute -inset-3 rounded-[2.2rem] bg-gradient-to-tr from-gold-500/40 via-amber-300/20 to-gold-500/40 blur-xl" />
              <div className="relative h-44 w-44 sm:h-56 sm:w-56 overflow-hidden rounded-[2rem] border-2 border-gold-400/75 bg-black p-2 shadow-gold-glow">
                <img
                  src="/assets/media/logo.gif"
                  alt="BPPL Cricket Auction Animated Logo"
                  className="h-full w-full rounded-2xl object-contain"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="gold-pill mx-auto">
                <Sparkles className="h-3.5 w-3.5" />
                BPPL Championship Season
              </div>
              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-wider text-white">
                BPPL <span className="text-gold-400">CRICKET AUCTION</span>
              </h1>
              <p className="text-xs sm:text-sm text-slate-300">
                15 Franchises · Synchronized Real-Time Bidding Arena
              </p>
            </div>

            {needsInteraction && !transitioningOut ? (
              <motion.div
                initial={reducedMotion ? false : { y: 10, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                className="pt-2 space-y-2"
              >
                <Button
                  size="lg"
                  variant="primary"
                  soundEffect="confirm"
                  onClick={() => void handleEnterAuction()}
                  className="px-8 py-4 text-base font-bold tracking-wider uppercase shadow-gold-glow"
                >
                  <Play className="h-5 w-5 fill-current" />
                  ENTER AUCTION
                </Button>
                <p className="text-[11px] text-slate-400">
                  Click ENTER AUCTION to launch with the IPL official horn theme
                </p>
              </motion.div>
            ) : (
              <div className="w-64 space-y-2 pt-2">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    initial={{ width: '0%' }}
                    animate={{ width: '100%' }}
                    transition={{ duration: reducedMotion ? 0.25 : clickedEnter ? 0.55 : 1.15, ease: 'easeInOut' }}
                    className="h-full bg-gradient-to-r from-gold-500 via-amber-300 to-gold-400"
                  />
                </div>
                <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-gold-300">
                  Entering Auction Arena...
                </p>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
