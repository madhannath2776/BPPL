import { useEffect } from 'react'
import { useLoading } from '@/contexts/LoadingContext'

export function BtplLoader({
  label = 'Loading BPPL Auction...',
  mode = 'inline',
}: {
  label?: string
  mode?: 'fullscreen' | 'inline'
}) {
  const { registerFullscreenLoader } = useLoading()

  useEffect(() => {
    if (mode !== 'fullscreen') return
    return registerFullscreenLoader()
  }, [mode, registerFullscreenLoader])

  if (mode === 'fullscreen') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/92 backdrop-blur-md"
      >
        <div className="relative flex flex-col items-center gap-4">
          <div className="h-28 w-28 sm:h-32 sm:w-32 overflow-hidden rounded-3xl border-2 border-gold-400/70 bg-black p-1 shadow-gold-glow">
            <img
              src="/assets/media/logo.gif"
              alt="BPPL Loading"
              className="h-full w-full rounded-2xl object-contain"
            />
          </div>
          <p className="font-display text-base sm:text-lg font-bold tracking-wide text-gold-300">{label}</p>
        </div>
      </div>
    )
  }

  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center justify-center gap-3 py-8">
      <div className="h-16 w-16 overflow-hidden rounded-2xl border border-gold-400/60 bg-black p-1 shadow-gold-glow">
        <img
          src="/assets/media/logo.gif"
          alt="BPPL Loading"
          className="h-full w-full rounded-xl object-contain"
        />
      </div>
      <p className="text-sm font-medium text-gold-200">{label}</p>
    </div>
  )
}

export function GlobalLoadingOverlay({ suppressed = false }: { suppressed?: boolean }) {
  const { isGlobalLoading, loadingLabel, fullscreenMountedCount } = useLoading()

  if (suppressed || !isGlobalLoading || fullscreenMountedCount > 0) {
    return null
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm"
    >
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-gold-400/50 bg-black/95 px-8 py-6 shadow-gold-glow">
        <div className="h-24 w-24 overflow-hidden rounded-2xl border border-gold-400/60 bg-black p-1">
          <img
            src="/assets/media/logo.gif"
            alt="BPPL Loading"
            className="h-full w-full rounded-xl object-contain"
          />
        </div>
        <p className="font-display text-sm font-bold uppercase tracking-wider text-gold-300">
          {loadingLabel || 'Processing...'}
        </p>
      </div>
    </div>
  )
}
