import { useEffect, useState } from 'react'
import type { PlayerRole } from '@/types/database'
import { CricketPlayerAvatar } from './CricketPlayerAvatar'
import { cn } from '@/utils/cn'

export function PlayerVisual({
  photoUrl,
  playerName,
  nationality,
  role,
  className,
  compact = false,
}: {
  photoUrl: string | null | undefined
  playerName: string
  nationality: string
  role: PlayerRole
  className?: string
  compact?: boolean
}) {
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [photoUrl])

  if (!photoUrl || imgFailed) {
    return (
      <CricketPlayerAvatar
        playerName={playerName}
        nationality={nationality}
        role={role}
        className={className}
        compact={compact}
      />
    )
  }

  return (
    <img
      src={photoUrl}
      alt={playerName}
      loading="lazy"
      onError={() => setImgFailed(true)}
      className={cn('h-full w-full object-cover', className)}
    />
  )
}
