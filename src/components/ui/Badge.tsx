import * as React from 'react'
import { cn } from '@/utils/cn'

type BadgeVariant = 'gold' | 'pitch' | 'crimson' | 'slate' | 'sky'

const badgeStyles: Record<BadgeVariant, string> = {
  gold: 'border-gold-400/35 bg-gold-500/15 text-gold-300',
  pitch: 'border-pitch-400/35 bg-pitch-500/15 text-pitch-400',
  crimson: 'border-crimson-400/35 bg-crimson-500/15 text-crimson-400',
  slate: 'border-slate-600/60 bg-slate-800/70 text-slate-300',
  sky: 'border-sky-400/35 bg-sky-500/15 text-sky-300',
}

export function Badge({
  variant = 'slate',
  className,
  children,
}: {
  variant?: BadgeVariant
  className?: string
  children: React.ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide',
        badgeStyles[variant],
        className
      )}
    >
      {children}
    </span>
  )
}
