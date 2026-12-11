export type SoundEffect =
  | 'stadium'
  | 'batSwing'
  | 'ballImpact'
  | 'bidAccepted'
  | 'countdownTick'
  | 'sold'
  | 'unsold'

const STORAGE_MUTE_KEY = 'btpl_sound_muted'
const STORAGE_VOLUME_KEY = 'btpl_sound_volume'

class SoundEngine {
  private ctx: AudioContext | null = null
  private muted: boolean
  private volume: number

  constructor() {
    const defaultEnabled = import.meta.env.VITE_ENABLE_SOUND_DEFAULT !== 'false'
    const storedMute = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_MUTE_KEY) : null
    const storedVol = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_VOLUME_KEY) : null
    this.muted = storedMute !== null ? storedMute === 'true' : !defaultEnabled
    this.volume = storedVol !== null ? Math.min(1, Math.max(0, Number(storedVol))) : 0.65
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!this.ctx) {
      this.ctx = new AudioCtx()
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  public isMuted(): boolean {
    return this.muted
  }

  public getVolume(): number {
    return this.volume
  }

  public setMuted(muted: boolean): void {
    this.muted = muted
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_MUTE_KEY, String(muted))
    }
  }

  public setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume))
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_VOLUME_KEY, String(this.volume))
    }
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    delay = 0,
    gainScale = 0.25,
    endFreq?: number
  ): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration)
    }
    const peak = Math.max(0.001, this.volume * gainScale)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + duration + 0.02)
  }

  public play(effect: SoundEffect): void {
    if (this.muted) return
    switch (effect) {
      case 'stadium':
        this.playTone(180, 0.45, 'triangle', 0, 0.14, 240)
        this.playTone(270, 0.45, 'sine', 0.05, 0.12, 360)
        break
      case 'batSwing':
        this.playTone(520, 0.14, 'sine', 0, 0.18, 170)
        break
      case 'ballImpact':
        this.playTone(140, 0.12, 'square', 0, 0.35, 55)
        this.playTone(880, 0.08, 'triangle', 0.01, 0.2, 220)
        break
      case 'bidAccepted':
        this.playTone(587.33, 0.1, 'triangle', 0, 0.22)
        this.playTone(880, 0.14, 'triangle', 0.06, 0.24)
        break
      case 'countdownTick':
        this.playTone(980, 0.07, 'square', 0, 0.14)
        break
      case 'sold':
        this.playTone(523.25, 0.18, 'triangle', 0, 0.25)
        this.playTone(659.25, 0.18, 'triangle', 0.1, 0.25)
        this.playTone(783.99, 0.22, 'triangle', 0.2, 0.28)
        this.playTone(1046.5, 0.42, 'triangle', 0.32, 0.3)
        break
      case 'unsold':
        this.playTone(280, 0.22, 'sawtooth', 0, 0.18, 190)
        this.playTone(190, 0.3, 'sawtooth', 0.18, 0.18, 120)
        break
    }
  }
}

export const soundEngine = new SoundEngine()
