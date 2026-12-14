import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/utils/cn'
import type { SfxType } from '@/utils/audio'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:ring-offset-2 focus-visible:ring-offset-stadium-navy disabled:pointer-events-none disabled:opacity-45',
  {
    variants: {
      variant: {
        primary:
          'bg-gradient-to-r from-gold-500 to-gold-400 text-stadium-navy shadow-gold-glow hover:from-gold-400 hover:to-gold-300 active:scale-[0.99]',
        pitch:
          'bg-gradient-to-r from-pitch-600 to-pitch-500 text-white shadow-pitch-glow hover:from-pitch-500 hover:to-pitch-400 active:scale-[0.99]',
        secondary:
          'border border-stadium-border bg-stadium-charcoal text-slate-100 hover:border-slate-500 hover:bg-stadium-surface',
        danger:
          'bg-gradient-to-r from-crimson-600 to-crimson-500 text-white hover:from-crimson-500 hover:to-crimson-400',
        ghost: 'text-slate-300 hover:bg-white/10 hover:text-white',
        outline: 'border border-gold-400/40 text-gold-300 hover:bg-gold-500/10',
      },
      size: {
        sm: 'h-9 px-3.5 text-xs',
        md: 'h-10 px-4 text-sm',
        lg: 'h-12 px-6 text-base',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean
  soundEffect?: SfxType | 'none'
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading, soundEffect, children, disabled, ...props }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-sfx={soundEffect}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {children}
    </button>
  )
)
Button.displayName = 'Button'
