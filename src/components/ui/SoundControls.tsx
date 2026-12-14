import { useEffect, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { introAudio, soundFx } from '@/utils/audio'
import { Button } from './Button'

export function SoundControls() {
  const [muted, setMuted] = useState(introAudio.isMuted())
  const [volume, setVolume] = useState(introAudio.getVolume())

  useEffect(() => {
    return introAudio.subscribe(() => {
      setMuted(introAudio.isMuted())
      setVolume(introAudio.getVolume())
    })
  }, [])

  const toggleMute = () => {
    introAudio.setMuted(!muted)
  }

  const handleVolume = (val: number) => {
    soundFx.unlockFromGesture()
    introAudio.setVolume(val)
    if (muted && val > 0) {
      introAudio.setMuted(false)
    }
  }

  return (
    <div className="flex items-center gap-2 rounded-xl border border-stadium-border bg-stadium-deep/80 px-2.5 py-1.5">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        soundEffect={muted ? 'confirm' : 'none'}
        onClick={toggleMute}
        aria-label={muted ? 'Turn sound ON' : 'Turn sound OFF'}
        aria-pressed={!muted}
        className="h-7 gap-1.5 px-2 text-xs font-semibold"
      >
        {muted ? (
          <>
            <VolumeX className="h-4 w-4 text-slate-400" />
            <span className="hidden sm:inline text-slate-300">Sound OFF</span>
          </>
        ) : (
          <>
            <Volume2 className="h-4 w-4 text-gold-400" />
            <span className="hidden sm:inline text-gold-300">Sound ON</span>
          </>
        )}
      </Button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={muted ? 0 : volume}
        onChange={(e) => handleVolume(Number(e.target.value))}
        aria-label="Intro audio volume"
        className="hidden w-16 accent-amber-400 sm:block"
      />
    </div>
  )
}
