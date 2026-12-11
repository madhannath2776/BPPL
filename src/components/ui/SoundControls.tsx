import { useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { soundEngine } from '@/utils/audio'
import { Button } from './Button'

export function SoundControls() {
  const [muted, setMuted] = useState(soundEngine.isMuted())
  const [volume, setVolume] = useState(soundEngine.getVolume())

  const toggleMute = () => {
    const next = !muted
    soundEngine.setMuted(next)
    setMuted(next)
    if (!next) {
      soundEngine.play('bidAccepted')
    }
  }

  const handleVolume = (val: number) => {
    soundEngine.setVolume(val)
    setVolume(val)
    if (muted && val > 0) {
      soundEngine.setMuted(false)
      setMuted(false)
    }
  }

  return (
    <div className="flex items-center gap-2 rounded-xl border border-stadium-border bg-stadium-deep/80 px-2.5 py-1.5">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={toggleMute}
        aria-label={muted ? 'Unmute stadium sounds' : 'Mute stadium sounds'}
        className="h-7 w-7 rounded-lg"
      >
        {muted ? <VolumeX className="h-4 w-4 text-slate-400" /> : <Volume2 className="h-4 w-4 text-gold-400" />}
      </Button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={muted ? 0 : volume}
        onChange={(e) => handleVolume(Number(e.target.value))}
        aria-label="Sound volume"
        className="hidden w-20 accent-amber-400 sm:block"
      />
    </div>
  )
}
