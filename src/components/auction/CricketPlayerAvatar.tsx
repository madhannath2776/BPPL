import { motion, useReducedMotion } from 'framer-motion'
import type { PlayerRole } from '@/types/database'
import { getCountryBadge } from '@/utils/auctionRules'
import { cn } from '@/utils/cn'

const ROLE_PALETTE: Record<
  PlayerRole,
  { accent: string; jerseyFrom: string; jerseyTo: string; label: string }
> = {
  batter: {
    accent: '#F59E0B',
    jerseyFrom: '#1E3A8A',
    jerseyTo: '#0F172A',
    label: 'Batter',
  },
  bowler: {
    accent: '#10B981',
    jerseyFrom: '#065F46',
    jerseyTo: '#0F172A',
    label: 'Bowler',
  },
  'all-rounder': {
    accent: '#FBBF24',
    jerseyFrom: '#7C2D12',
    jerseyTo: '#0F172A',
    label: 'All-Rounder',
  },
  wicketkeeper: {
    accent: '#38BDF8',
    jerseyFrom: '#312E81',
    jerseyTo: '#0F172A',
    label: 'Wicketkeeper',
  },
}

export function CricketPlayerAvatar({
  playerName,
  nationality,
  role,
  className,
  compact = false,
}: {
  playerName: string
  nationality: string
  role: PlayerRole
  className?: string
  compact?: boolean
}) {
  const reducedMotion = useReducedMotion()
  const palette = ROLE_PALETTE[role] ?? ROLE_PALETTE.batter
  const flag = getCountryBadge(nationality)

  return (
    <div
      className={cn(
        'relative flex h-full w-full flex-col items-center justify-end overflow-hidden bg-gradient-to-b from-stadium-charcoal via-stadium-deep to-black select-none',
        className
      )}
    >
      {/* Subtle floodlight aura */}
      <div
        className="pointer-events-none absolute inset-0 opacity-45"
        style={{
          background: `radial-gradient(circle at 50% 22%, ${palette.accent}40, transparent 62%)`,
        }}
      />

      {/* Animated 3D-style illustrated character */}
      <motion.div
        animate={
          reducedMotion
            ? undefined
            : {
                y: [0, -3, 0],
                scale: [1, 1.015, 1],
              }
        }
        transition={{
          duration: 3.2,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
        className="relative flex w-full flex-1 items-center justify-center pt-2"
      >
        <svg
          viewBox="0 0 120 120"
          className={cn('h-full w-full max-h-[82%] drop-shadow-lg', compact && 'max-h-[90%]')}
          role="img"
          aria-label={`${playerName} (${palette.label} avatar)`}
        >
          <defs>
            <linearGradient id={`jersey-${role}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={palette.jerseyFrom} />
              <stop offset="100%" stopColor={palette.jerseyTo} />
            </linearGradient>
            <linearGradient id="skinTone" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F3C6A5" />
              <stop offset="100%" stopColor="#C98A63" />
            </linearGradient>
          </defs>

          {/* Wicket stumps behind wicketkeeper */}
          {role === 'wicketkeeper' && (
            <g opacity="0.75">
              <rect x="44" y="28" width="3" height="62" rx="1.5" fill="#FDE68A" />
              <rect x="58.5" y="28" width="3" height="62" rx="1.5" fill="#FDE68A" />
              <rect x="73" y="28" width="3" height="62" rx="1.5" fill="#FDE68A" />
              <rect x="44" y="26" width="16" height="2.5" rx="1" fill="#F59E0B" />
              <rect x="60" y="26" width="16" height="2.5" rx="1" fill="#F59E0B" />
            </g>
          )}

          {/* Torso / 3D Shaded Jersey */}
          <path
            d="M32 108 C32 79, 44 68, 60 68 C76 68, 88 79, 88 108 Z"
            fill={`url(#jersey-${role})`}
            stroke={palette.accent}
            strokeWidth="1.8"
          />
          {/* Jersey accent stripe */}
          <path d="M48 70 L60 88 L72 70" fill="none" stroke={palette.accent} strokeWidth="2.5" />

          {/* Head & Cap / Helmet */}
          <circle cx="60" cy="44" r="16" fill="url(#skinTone)" />
          {role === 'batter' || role === 'wicketkeeper' ? (
            <>
              {/* Cricket Helmet */}
              <path
                d="M42 43 C42 29, 78 29, 78 43 L78 46 L42 46 Z"
                fill={palette.jerseyFrom}
                stroke={palette.accent}
                strokeWidth="1.5"
              />
              {/* Helmet grille */}
              <path
                d="M46 47 L74 47 M48 52 L72 52 M53 46 L53 56 M67 46 L67 56"
                stroke="#CBD5E1"
                strokeWidth="1.2"
                opacity="0.85"
              />
            </>
          ) : (
            /* Cricket Cap */
            <>
              <path
                d="M43 40 C44 27, 76 27, 77 40 Z"
                fill={palette.jerseyFrom}
                stroke={palette.accent}
                strokeWidth="1.4"
              />
              <path d="M56 38 L82 41 L75 43 L54 41 Z" fill={palette.accent} />
            </>
          )}

          {/* Role-specific Gear */}
          {role === 'batter' && (
            <g transform="translate(77, 46) rotate(14)">
              <rect x="0" y="0" width="4" height="16" rx="2" fill="#E2E8F0" />
              <rect x="-3" y="15" width="10" height="36" rx="3" fill="#FDE68A" stroke="#D97706" strokeWidth="1.4" />
            </g>
          )}

          {role === 'bowler' && (
            <g>
              {/* Raised bowling arm & stitched red ball */}
              <path d="M81 74 L95 45" stroke={palette.accent} strokeWidth="6" strokeLinecap="round" />
              <circle cx="96" cy="40" r="7" fill="#DC2626" stroke="#FCA5A5" strokeWidth="1.2" />
              <path d="M91 37 Q96 40 101 43" stroke="#FFFFFF" strokeWidth="1" strokeDasharray="2 1.5" fill="none" />
            </g>
          )}

          {role === 'all-rounder' && (
            <g>
              <g transform="translate(26, 48) rotate(-14)">
                <rect x="0" y="0" width="3.5" height="14" rx="1.75" fill="#E2E8F0" />
                <rect x="-2.5" y="14" width="8.5" height="32" rx="2.5" fill="#FDE68A" stroke="#D97706" strokeWidth="1.2" />
              </g>
              <circle cx="92" cy="70" r="6.5" fill="#DC2626" stroke="#FBBF24" strokeWidth="1.4" />
            </g>
          )}

          {role === 'wicketkeeper' && (
            <g>
              {/* Keeping gloves */}
              <ellipse cx="37" cy="84" rx="8" ry="6" fill={palette.accent} stroke="#FFFFFF" strokeWidth="1.2" />
              <ellipse cx="83" cy="84" rx="8" ry="6" fill={palette.accent} stroke="#FFFFFF" strokeWidth="1.2" />
            </g>
          )}
        </svg>
      </motion.div>

      {/* Name & Nationality Footer */}
      {!compact && (
        <div className="relative z-10 w-full bg-black/65 px-2 py-1 text-center backdrop-blur-sm">
          <p className="truncate text-[11px] font-bold text-white leading-tight">{playerName}</p>
          <p className="truncate text-[9px] text-slate-300">
            {flag} {nationality}
          </p>
        </div>
      )}
    </div>
  )
}
