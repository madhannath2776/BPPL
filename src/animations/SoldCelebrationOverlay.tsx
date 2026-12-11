import { useEffect } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import confetti from 'canvas-confetti'
import type { Player, Team } from '@/types/database'
import { formatCurrency } from '@/utils/currency'
import { soundEngine } from '@/utils/audio'
import { PlayerVisual } from '@/components/auction/PlayerVisual'

function CheerGirlDancer({
  side,
  teamColor,
  reducedMotion,
}: {
  side: 'left' | 'right'
  teamColor: string
  reducedMotion: boolean | null
}) {
  const flip = side === 'right' ? -1 : 1
  return (
    <motion.div
      animate={
        reducedMotion
          ? undefined
          : {
              y: [0, -10, 0, -8, 0],
              rotate: [0, 5 * flip, -4 * flip, 6 * flip, 0],
              scale: [1, 1.04, 0.98, 1.04, 1],
            }
      }
      transition={{
        duration: 1.15,
        repeat: Infinity,
        ease: 'easeInOut',
        delay: side === 'right' ? 0.18 : 0,
      }}
      className="flex flex-col items-center select-none"
      aria-hidden="true"
    >
      <svg viewBox="0 0 80 110" className="h-24 w-16 sm:h-28 sm:w-20 drop-shadow-[0_4px_12px_rgba(245,158,11,0.35)]">
        {/* Hair ponytail */}
        <path d="M40 14 Q58 8 56 26 Q50 22 44 22 Z" fill="#1E293B" />
        {/* Head */}
        <circle cx="40" cy="20" r="9.5" fill="#F3C6A5" />
        {/* Smile */}
        <path d="M36 22 Q40 25.5 44 22" fill="none" stroke="#9A3412" strokeWidth="1.2" strokeLinecap="round" />
        {/* Hair top */}
        <path d="M30.5 19 C31 9, 49 9, 49.5 19 C45 14, 35 14, 30.5 19 Z" fill="#0F172A" />

        {/* Left Raised Arm + Pompom */}
        <motion.g
          animate={reducedMotion ? undefined : { rotate: [-12, 16, -12] }}
          transition={{ duration: 0.58, repeat: Infinity, ease: 'easeInOut' }}
          style={{ transformOrigin: '31px 36px' }}
        >
          <path d="M31 36 L14 22" stroke="#F3C6A5" strokeWidth="4" strokeLinecap="round" />
          <g transform="translate(12, 18)">
            <circle cx="0" cy="0" r="8" fill={teamColor} opacity="0.92" />
            <circle cx="-3" cy="-2" r="4" fill="#FDE047" opacity="0.9" />
            <circle cx="3" cy="2" r="3.5" fill="#FFFFFF" opacity="0.7" />
          </g>
        </motion.g>

        {/* Right Raised Arm + Pompom */}
        <motion.g
          animate={reducedMotion ? undefined : { rotate: [14, -14, 14] }}
          transition={{ duration: 0.58, repeat: Infinity, ease: 'easeInOut' }}
          style={{ transformOrigin: '49px 36px' }}
        >
          <path d="M49 36 L66 22" stroke="#F3C6A5" strokeWidth="4" strokeLinecap="round" />
          <g transform="translate(68, 18)">
            <circle cx="0" cy="0" r="8" fill="#F59E0B" opacity="0.95" />
            <circle cx="3" cy="-2" r="4" fill={teamColor} opacity="0.9" />
            <circle cx="-3" cy="2" r="3.5" fill="#FFFFFF" opacity="0.7" />
          </g>
        </motion.g>

        {/* Cheer Top */}
        <path d="M31 33 L49 33 L46 54 L34 54 Z" fill={teamColor} stroke="#FDE68A" strokeWidth="1.2" />
        {/* Pleated Cheer Skirt */}
        <path d="M33 54 L47 54 L56 75 L24 75 Z" fill="#F59E0B" stroke={teamColor} strokeWidth="1.4" />
        <path d="M37 54 L34 75 M40 54 L40 75 M43 54 L46 75" stroke="#FEF3C7" strokeWidth="1" opacity="0.7" />

        {/* Dancing Legs */}
        <path d="M35 75 L31 99" stroke="#F3C6A5" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M45 75 L51 97" stroke="#F3C6A5" strokeWidth="4.2" strokeLinecap="round" />
        {/* Sneakers */}
        <ellipse cx="30" cy="101" rx="4.5" ry="2.5" fill="#FFFFFF" />
        <ellipse cx="52" cy="99" rx="4.5" ry="2.5" fill="#FFFFFF" />
      </svg>
    </motion.div>
  )
}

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
        particleCount: 110,
        spread: 85,
        origin: { y: 0.58 },
        colors: ['#F59E0B', '#FDE68A', '#10B981', team.theme_color || '#FFFFFF'],
      })
    }
    const timer = window.setTimeout(onDone, reducedMotion ? 1800 : 3800)
    return () => window.clearTimeout(timer)
  }, [visible, player, team, onDone, reducedMotion])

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
            className="mx-4 w-full max-w-2xl rounded-3xl border-2 border-gold-400 bg-gradient-to-b from-stadium-surface via-stadium-navy to-black p-6 sm:p-8 text-center shadow-gold-glow"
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

            {/* Cheer Girls Dancing on Both Sides of Winning Team Name */}
            <div className="mt-6 flex items-center justify-center gap-2 sm:gap-5">
              <CheerGirlDancer side="left" teamColor={teamColor} reducedMotion={reducedMotion} />

              <motion.div
                animate={reducedMotion ? undefined : { scale: [1, 1.03, 1] }}
                transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
                className="flex flex-1 max-w-xs items-center justify-center gap-3 rounded-2xl border-2 px-4 py-3.5 shadow-lg"
                style={{ borderColor: teamColor, backgroundColor: `${teamColor}26` }}
              >
                {team.logo_url ? (
                  <img src={team.logo_url} alt={team.team_name} className="h-11 w-11 rounded-lg object-contain" />
                ) : (
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg font-display text-sm font-bold text-white"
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

              <CheerGirlDancer side="right" teamColor={teamColor} reducedMotion={reducedMotion} />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
