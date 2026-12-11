export type SoundEffect =
  | 'stadium'
  | 'playerIntro'
  | 'batSwing'
  | 'ballImpact'
  | 'bidAccepted'
  | 'countdownTick'
  | 'countdownFinal'
  | 'cheer'
  | 'sold'
  | 'unsold'
  | 'retention'

const STORAGE_MUTE_KEY = 'btpl_sound_muted'
const STORAGE_VOLUME_KEY = 'btpl_sound_volume'
const STORAGE_AMBIENCE_KEY = 'btpl_stadium_ambience'

class SoundEngine {
  private ctx: AudioContext | null = null
  private noiseBuffer: AudioBuffer | null = null
  private ambienceGain: GainNode | null = null
  private ambienceSource: AudioBufferSourceNode | null = null
  private muted: boolean
  private volume: number
  private ambienceEnabled: boolean
  private unlockBound = false

  constructor() {
    const defaultEnabled = import.meta.env.VITE_ENABLE_SOUND_DEFAULT !== 'false'
    const storedMute = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_MUTE_KEY) : null
    const storedVol = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_VOLUME_KEY) : null
    const storedAmbience = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_AMBIENCE_KEY) : null

    this.muted = storedMute !== null ? storedMute === 'true' : !defaultEnabled
    this.volume = storedVol !== null ? Math.min(1, Math.max(0, Number(storedVol))) : 0.7
    this.ambienceEnabled = storedAmbience === 'true'

    this.bindGestureUnlock()
  }

  private bindGestureUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return
    this.unlockBound = true
    const unlock = () => {
      if (this.muted) return
      const ctx = this.ensureContext()
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {})
      }
      if (this.ambienceEnabled && !this.ambienceSource) {
        this.startStadiumAmbience()
      }
    }
    window.addEventListener('pointerdown', unlock, { passive: true })
    window.addEventListener('keydown', unlock, { passive: true })
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!this.ctx) {
      this.ctx = new AudioCtx()
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer
    }
    // 2 seconds of pink-ish smoothed noise for natural stadium crowd sound
    const length = ctx.sampleRate * 2
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let b0 = 0
    let b1 = 0
    let b2 = 0
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1
      b0 = 0.997 * b0 + white * 0.029
      b1 = 0.985 * b1 + white * 0.032
      b2 = 0.95 * b2 + white * 0.048
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.08) * 1.4))
    }
    this.noiseBuffer = buffer
    return buffer
  }

  public isMuted(): boolean {
    return this.muted
  }

  public getVolume(): number {
    return this.volume
  }

  public isStadiumAmbienceEnabled(): boolean {
    return this.ambienceEnabled
  }

  public setMuted(muted: boolean): void {
    this.muted = muted
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_MUTE_KEY, String(muted))
    }
    if (muted) {
      this.stopStadiumAmbience()
    } else if (this.ambienceEnabled) {
      this.startStadiumAmbience()
    }
  }

  public setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume))
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_VOLUME_KEY, String(this.volume))
    }
    if (this.ambienceGain && this.ctx) {
      this.ambienceGain.gain.setTargetAtTime(Math.max(0.001, this.volume * 0.09), this.ctx.currentTime, 0.08)
    }
  }

  public setStadiumAmbience(enabled: boolean): void {
    this.ambienceEnabled = enabled
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_AMBIENCE_KEY, String(enabled))
    }
    if (enabled && !this.muted) {
      this.startStadiumAmbience()
    } else {
      this.stopStadiumAmbience()
    }
  }

  public startStadiumAmbience(): void {
    if (this.muted || !this.ambienceEnabled || this.ambienceSource) return
    const ctx = this.ensureContext()
    if (!ctx) return

    try {
      const src = ctx.createBufferSource()
      src.buffer = this.getNoiseBuffer(ctx)
      src.loop = true

      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(650, ctx.currentTime)
      filter.Q.setValueAtTime(0.75, ctx.currentTime)

      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.0001, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(Math.max(0.002, this.volume * 0.09), ctx.currentTime + 0.8)

      src.connect(filter)
      filter.connect(gain)
      gain.connect(ctx.destination)
      src.start()

      this.ambienceSource = src
      this.ambienceGain = gain
    } catch {
      // Ignore in mocked/headless environments without full Web Audio buffer support
    }
  }

  public stopStadiumAmbience(): void {
    if (this.ambienceSource) {
      try {
        this.ambienceSource.stop()
        this.ambienceSource.disconnect()
      } catch {
        // Already stopped
      }
      this.ambienceSource = null
    }
    if (this.ambienceGain) {
      try {
        this.ambienceGain.disconnect()
      } catch {
        // Ignore
      }
      this.ambienceGain = null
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

  private playCrowdBurst(
    duration: number,
    centerFreq: number,
    q: number,
    delay = 0,
    gainScale = 0.28,
    endFreq?: number
  ): void {
    const ctx = this.ensureContext()
    if (!ctx || typeof ctx.createBuffer !== 'function' || typeof ctx.createBiquadFilter !== 'function') {
      return
    }
    const now = ctx.currentTime + delay
    const src = ctx.createBufferSource()
    src.buffer = this.getNoiseBuffer(ctx)
    src.loop = true

    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(centerFreq, now)
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(120, endFreq), now + duration)
    }
    filter.Q.setValueAtTime(q, now)

    const gain = ctx.createGain()
    const peak = Math.max(0.001, this.volume * gainScale)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(peak, now + Math.min(0.18, duration * 0.28))
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)

    src.connect(filter)
    filter.connect(gain)
    gain.connect(ctx.destination)
    src.start(now)
    src.stop(now + duration + 0.03)
  }

  public play(effect: SoundEffect): void {
    if (this.muted) return
    switch (effect) {
      case 'stadium':
        // Deep stadium crowd swell + warm brass pad
        this.playCrowdBurst(1.6, 520, 0.7, 0, 0.34, 1150)
        this.playTone(130.81, 0.9, 'triangle', 0.04, 0.14, 196)
        this.playTone(261.63, 0.85, 'sine', 0.08, 0.12, 329.63)
        break

      case 'playerIntro':
        // Dramatic broadcast buildup: tom hit + crowd swell + stadium brass fanfare
        this.playCrowdBurst(1.9, 440, 0.85, 0, 0.32, 1300)
        this.playTone(110, 0.22, 'sine', 0, 0.3, 62)
        this.playTone(110, 0.22, 'sine', 0.24, 0.32, 68)
        this.playTone(392.0, 0.22, 'triangle', 0.45, 0.2)
        this.playTone(493.88, 0.22, 'triangle', 0.62, 0.22)
        this.playTone(587.33, 0.48, 'triangle', 0.8, 0.28)
        break

      case 'batSwing':
        this.playCrowdBurst(0.2, 1400, 2.2, 0, 0.18, 420)
        this.playTone(520, 0.16, 'sine', 0, 0.18, 170)
        break

      case 'ballImpact':
        this.playTone(150, 0.13, 'square', 0, 0.36, 52)
        this.playTone(920, 0.08, 'triangle', 0.01, 0.22, 220)
        break

      case 'bidAccepted':
        // Crisp paddle strike + ascending auction chime
        this.playTone(220, 0.06, 'square', 0, 0.14, 120)
        this.playTone(587.33, 0.11, 'triangle', 0.01, 0.22)
        this.playTone(880.0, 0.16, 'triangle', 0.07, 0.25)
        break

      case 'countdownTick':
        this.playTone(1046.5, 0.065, 'triangle', 0, 0.16)
        break

      case 'countdownFinal':
        // Urgent double-beep warning in final 3 seconds
        this.playTone(880, 0.08, 'square', 0, 0.18)
        this.playTone(1318.5, 0.12, 'triangle', 0.09, 0.22)
        break

      case 'cheer':
        // Stadium cheer roar + rhythmic handclap bursts
        this.playCrowdBurst(2.1, 880, 0.55, 0, 0.38, 1650)
        this.playCrowdBurst(0.08, 2200, 1.4, 0.12, 0.26)
        this.playCrowdBurst(0.08, 2400, 1.4, 0.28, 0.28)
        this.playCrowdBurst(0.09, 2100, 1.3, 0.44, 0.3)
        this.playCrowdBurst(0.1, 2500, 1.3, 0.62, 0.26)
        this.playTone(523.25, 0.16, 'triangle', 0.1, 0.16)
        this.playTone(783.99, 0.28, 'triangle', 0.24, 0.2)
        break

      case 'sold':
        // Double hammer bang + triumphant gold brass fanfare
        this.playTone(165, 0.11, 'square', 0, 0.32, 65)
        this.playTone(185, 0.12, 'square', 0.14, 0.34, 70)
        this.playTone(523.25, 0.18, 'triangle', 0.24, 0.26)
        this.playTone(659.25, 0.18, 'triangle', 0.34, 0.26)
        this.playTone(783.99, 0.24, 'triangle', 0.44, 0.28)
        this.playTone(1046.5, 0.5, 'triangle', 0.56, 0.32)
        break

      case 'unsold':
        // Heavy gavel thud + descending pass tone
        this.playTone(140, 0.14, 'square', 0, 0.24, 65)
        this.playTone(311.13, 0.22, 'sawtooth', 0.1, 0.17, 233.08)
        this.playTone(233.08, 0.34, 'sawtooth', 0.28, 0.17, 146.83)
        break

      case 'retention':
        // Golden retention lock-in chime + warm chord
        this.playTone(440.0, 0.1, 'sine', 0, 0.18)
        this.playTone(659.25, 0.14, 'triangle', 0.07, 0.22)
        this.playTone(880.0, 0.18, 'triangle', 0.14, 0.24)
        this.playTone(1318.51, 0.36, 'sine', 0.22, 0.24)
        break
    }
  }
}

export const soundEngine = new SoundEngine()
