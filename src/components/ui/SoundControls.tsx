import { useState } from 'react'
import { Radio, Volume2, VolumeX } from 'lucide-react'
import { soundEngine } from '@/utils/audio'
import { Button } from './Button'

export function SoundControls() {
  const [muted, setMuted] = useState(soundEngine.isMuted())
  const [volume, setVolume] = useState(soundEngine.getVolume())
  const [ambience, setAmbience] = useState(soundEngine.isStadiumAmbienceEnabled())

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

  const toggleAmbience = () => {
    const next = !ambience
    if (muted && next) {
      soundEngine.setMuted(false)
      setMuted(false)
    }
    soundEngine.setStadiumAmbience(next)
    setAmbience(next)
    if (next) {
      soundEngine.play('stadium')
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
      <button
        type="button"
        onClick={toggleAmbience}
        title={ambience ? 'Turn off continuous stadium crowd' : 'Turn on stadium crowd ambience'}
        aria-pressed={ambience && !muted}
        className={`hidden sm:inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
          ambience && !muted
            ? 'bg-pitch-500/20 text-pitch-300 border border-pitch-400/40'
            : 'text-slate-400 hover:text-white border border-transparent hover:border-stadium-border'
        }`}
      >
        <Radio className="h-3 w-3" />
        Stadium
      </button>
    </div>
  )
}
