import { Wifi, WifiOff, RefreshCw } from 'lucide-react'
import type { ConnectionStatus } from '@/types/auction'
import { cn } from '@/utils/cn'

export function ConnectionBadge({
  status,
  onReconnect,
}: {
  status: ConnectionStatus
  onReconnect?: () => void
}) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold',
        status === 'connected' && 'border-pitch-500/40 bg-pitch-500/10 text-pitch-400',
        status === 'reconnecting' && 'border-gold-500/40 bg-gold-500/10 text-gold-300',
        status === 'disconnected' && 'border-crimson-500/40 bg-crimson-500/10 text-crimson-400'
      )}
    >
      {status === 'connected' && <Wifi className="h-3.5 w-3.5" />}
      {status === 'reconnecting' && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
      {status === 'disconnected' && <WifiOff className="h-3.5 w-3.5" />}
      <span className="capitalize">{status}</span>
      {status !== 'connected' && onReconnect && (
        <button
          type="button"
          onClick={onReconnect}
          className="ml-1 underline decoration-dotted hover:text-white"
        >
          Sync
        </button>
      )}
    </div>
  )
}
