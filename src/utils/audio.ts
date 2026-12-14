const STORAGE_MUTE_KEY = 'btpl_sound_muted'
const STORAGE_VOLUME_KEY = 'btpl_sound_volume'
export const INTRO_HORN_AUDIO_URL = '/assets/media/ipl_horn_theme.mp3'

type Listener = () => void

/**
 * Singleton intro audio manager for `/assets/media/ipl_horn_theme.mp3`.
 * Guarantees only one HTMLAudioElement instance exists, prevents restarting on
 * route navigation, removes all legacy stadium/WebAudio playback, and handles
 * browser autoplay restrictions gracefully.
 */
class IntroAudioController {
  private audio: HTMLAudioElement | null = null
  private muted: boolean
  private volume: number
  private hasStarted = false
  private autoplayBlocked = false
  private listeners = new Set<Listener>()

  constructor() {
    const defaultEnabled = import.meta.env.VITE_ENABLE_SOUND_DEFAULT !== 'false'
    const storedMute = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_MUTE_KEY) : null
    const storedVol = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_VOLUME_KEY) : null
    this.muted = storedMute !== null ? storedMute === 'true' : !defaultEnabled
    this.volume = storedVol !== null ? Math.min(1, Math.max(0, Number(storedVol))) : 0.75
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private getOrCreateAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null
    if (!this.audio) {
      const el = new Audio(INTRO_HORN_AUDIO_URL)
      el.preload = 'auto'
      el.loop = false
      el.volume = this.volume
      el.muted = this.muted
      el.addEventListener('play', () => this.emit())
      el.addEventListener('pause', () => this.emit())
      el.addEventListener('ended', () => this.emit())
      this.audio = el
    }
    return this.audio
  }

  public preload(): void {
    this.getOrCreateAudio()
  }

  public isMuted(): boolean {
    return this.muted
  }

  public getVolume(): number {
    return this.volume
  }

  public isAutoplayBlocked(): boolean {
    return this.autoplayBlocked
  }

  public isPlaying(): boolean {
    return Boolean(this.audio && !this.audio.paused && !this.audio.ended)
  }

  /**
   * Attempts to play the IPL official horn theme once when the user opens the website.
   * Never restarts if playback already started earlier in this SPA session.
   */
  public async tryStartIntro(): Promise<boolean> {
    if (this.hasStarted) {
      return true
    }
    const audio = this.getOrCreateAudio()
    if (!audio) {
      this.hasStarted = true
      return true
    }
    if (this.muted) {
      this.hasStarted = true
      this.autoplayBlocked = false
      this.emit()
      return true
    }

    audio.muted = false
    audio.volume = this.volume
    try {
      await audio.play()
      this.hasStarted = true
      this.autoplayBlocked = false
      this.emit()
      return true
    } catch {
      this.autoplayBlocked = true
      this.emit()
      return false
    }
  }

  /**
   * Starts playback directly from a user click (e.g., ENTER AUCTION button)
   * when browser autoplay blocked automatic playback.
   */
  public async playFromUserInteraction(): Promise<void> {
    const audio = this.getOrCreateAudio()
    this.autoplayBlocked = false
    if (!audio) {
      this.hasStarted = true
      this.emit()
      return
    }
    if (this.muted) {
      this.muted = false
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_MUTE_KEY, 'false')
      }
    }
    audio.muted = false
    audio.volume = this.volume
    if (this.hasStarted && this.isPlaying()) {
      this.emit()
      return
    }
    try {
      await audio.play()
      this.hasStarted = true
    } catch {
      // Ignore environments without media codec support (e.g. headless DOM tests)
      this.hasStarted = true
    }
    this.emit()
  }

  public setMuted(muted: boolean): void {
    this.muted = muted
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_MUTE_KEY, String(muted))
    }
    const audio = this.getOrCreateAudio()
    if (audio) {
      audio.muted = muted
      if (muted) {
        if (!audio.paused) {
          audio.pause()
        }
      } else if (!audio.ended && this.hasStarted) {
        // Resume from exact position without restarting from 0
        void audio.play().catch(() => {})
      } else if (!this.hasStarted && !this.autoplayBlocked && audio.currentTime > 0) {
        void this.playFromUserInteraction()
      }
    }
    this.emit()
  }

  public setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume))
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_VOLUME_KEY, String(this.volume))
    }
    if (this.audio) {
      this.audio.volume = this.volume
    }
    this.emit()
  }

  public resetForTest(): void {
    if (this.audio) {
      if (!this.audio.paused) {
        try {
          this.audio.pause()
        } catch {
          // Ignore environments without HTMLMediaElement.pause implementation
        }
      }
      this.audio = null
    }
    this.hasStarted = false
    this.autoplayBlocked = false
    this.emit()
  }
}

export const introAudio = new IntroAudioController()

export type SfxType =
  | 'click'
  | 'nav'
  | 'confirm'
  | 'bid'
  | 'countdown_tick'
  | 'countdown_final'
  | 'sold'
  | 'unsold'
  | 'rtm_accept'
  | 'rtm_reject'
  | 'select_player'
  | 'admin'

const VALID_SFX = new Set<string>([
  'click',
  'nav',
  'confirm',
  'bid',
  'countdown_tick',
  'countdown_final',
  'sold',
  'unsold',
  'rtm_accept',
  'rtm_reject',
  'select_player',
  'admin',
])

interface ToneStep {
  freq: number
  endFreq?: number
  delayMs: number
  durationMs: number
  gain: number
  wave?: OscillatorType
}

const SFX_PATTERNS: Record<SfxType, ToneStep[]> = {
  // Subtle crisp tap for normal UI buttons
  click: [{ freq: 700, endFreq: 430, delayMs: 0, durationMs: 30, gain: 0.12, wave: 'sine' }],
  // Crisp light navigation sound
  nav: [{ freq: 820, endFreq: 560, delayMs: 0, durationMs: 38, gain: 0.13, wave: 'sine' }],
  // Warm confirmation two-note chime
  confirm: [
    { freq: 523.25, delayMs: 0, durationMs: 65, gain: 0.16, wave: 'triangle' },
    { freq: 783.99, delayMs: 55, durationMs: 95, gain: 0.18, wave: 'sine' },
  ],
  // Punchy upward stadium chime for Bid / Place Bid button
  bid: [
    { freq: 520, endFreq: 780, delayMs: 0, durationMs: 70, gain: 0.26, wave: 'triangle' },
    { freq: 780, endFreq: 1174.66, delayMs: 55, durationMs: 110, gain: 0.28, wave: 'triangle' },
  ],
  // Crisp 3-2 countdown pip during final 3 seconds
  countdown_tick: [{ freq: 880, endFreq: 740, delayMs: 0, durationMs: 95, gain: 0.25, wave: 'sine' }],
  // Urgent final 1-second call tone before hammer falls
  countdown_final: [
    { freq: 1174.66, delayMs: 0, durationMs: 75, gain: 0.28, wave: 'triangle' },
    { freq: 1396.91, delayMs: 70, durationMs: 120, gain: 0.30, wave: 'triangle' },
  ],
  // Sold fanfare chime
  sold: [
    { freq: 523.25, delayMs: 0, durationMs: 70, gain: 0.22, wave: 'triangle' },
    { freq: 659.25, delayMs: 65, durationMs: 70, gain: 0.24, wave: 'triangle' },
    { freq: 783.99, delayMs: 130, durationMs: 75, gain: 0.25, wave: 'triangle' },
    { freq: 1046.5, delayMs: 195, durationMs: 150, gain: 0.28, wave: 'sine' },
  ],
  // Unsold muted drop
  unsold: [
    { freq: 329.63, delayMs: 0, durationMs: 90, gain: 0.20, wave: 'triangle' },
    { freq: 220, endFreq: 185, delayMs: 80, durationMs: 140, gain: 0.20, wave: 'sine' },
  ],
  // Celebratory rising chord arp for RTM Accept / Match
  rtm_accept: [
    { freq: 440, delayMs: 0, durationMs: 65, gain: 0.13, wave: 'triangle' },
    { freq: 554.37, delayMs: 45, durationMs: 65, gain: 0.14, wave: 'triangle' },
    { freq: 659.25, delayMs: 90, durationMs: 75, gain: 0.14, wave: 'triangle' },
    { freq: 880, delayMs: 135, durationMs: 110, gain: 0.15, wave: 'sine' },
  ],
  // Clear descending two-tone drop for RTM Reject / Decline
  rtm_reject: [
    { freq: 440, delayMs: 0, durationMs: 75, gain: 0.13, wave: 'triangle' },
    { freq: 277.18, endFreq: 220, delayMs: 65, durationMs: 110, gain: 0.14, wave: 'triangle' },
  ],
  // Spotlight ping for player nomination / selection
  select_player: [
    { freq: 493.88, delayMs: 0, durationMs: 60, gain: 0.13, wave: 'sine' },
    { freq: 739.99, delayMs: 50, durationMs: 65, gain: 0.14, wave: 'sine' },
    { freq: 987.77, delayMs: 100, durationMs: 105, gain: 0.14, wave: 'triangle' },
  ],
  // Firm gavel knock / harmonic chime for admin actions
  admin: [
    { freq: 260, endFreq: 170, delayMs: 0, durationMs: 65, gain: 0.15, wave: 'triangle' },
    { freq: 520, delayMs: 30, durationMs: 85, gain: 0.11, wave: 'sine' },
  ],
}

/**
 * Web Audio API sound-effect controller for button clicks and auction actions.
 * Strictly gated on real user interaction (browser autoplay compliance) and
 * synchronized with `introAudio` mute and volume settings.
 */
class SoundEffectsController {
  private ctx: AudioContext | null = null
  private hasUserInteracted = false
  private listenersAttached = false

  private getAudioContextCtor(): typeof AudioContext | null {
    if (typeof window === 'undefined') return null
    return (
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ??
      null
    )
  }

  public hasInteracted(): boolean {
    return this.hasUserInteracted
  }

  public unlockFromGesture(): boolean {
    this.hasUserInteracted = true
    const Ctor = this.getAudioContextCtor()
    if (!Ctor) return false
    try {
      if (!this.ctx || this.ctx.state === 'closed') {
        this.ctx = new Ctor()
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {})
      }
      return true
    } catch {
      return false
    }
  }

  public play(type: SfxType = 'click'): boolean {
    if (!this.hasUserInteracted || introAudio.isMuted()) {
      return false
    }
    const masterVol = introAudio.getVolume()
    if (masterVol <= 0) {
      return false
    }

    const Ctor = this.getAudioContextCtor()
    if (!Ctor) return false

    try {
      if (!this.ctx || this.ctx.state === 'closed') {
        this.ctx = new Ctor()
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {})
      }

      const steps = SFX_PATTERNS[type] ?? SFX_PATTERNS.click
      const now = this.ctx.currentTime

      for (const step of steps) {
        const start = now + step.delayMs / 1000
        const dur = Math.max(0.015, step.durationMs / 1000)
        const osc = this.ctx.createOscillator()
        const gainNode = this.ctx.createGain()

        osc.type = step.wave ?? 'sine'
        osc.frequency.setValueAtTime(step.freq, start)
        if (step.endFreq && step.endFreq > 0) {
          osc.frequency.exponentialRampToValueAtTime(step.endFreq, start + dur)
        }

        const peak = Math.max(0.001, Math.min(0.4, step.gain * masterVol))
        gainNode.gain.setValueAtTime(0.0001, start)
        gainNode.gain.exponentialRampToValueAtTime(peak, start + 0.006)
        gainNode.gain.exponentialRampToValueAtTime(0.0001, start + dur)

        osc.connect(gainNode)
        gainNode.connect(this.ctx.destination)
        osc.start(start)
        osc.stop(start + dur + 0.01)
      }
      return true
    } catch {
      return false
    }
  }

  public attachGlobalListeners(): () => void {
    if (typeof document === 'undefined' || this.listenersAttached) {
      return () => {}
    }
    this.listenersAttached = true

    const onFirstGesture = () => {
      this.unlockFromGesture()
    }

    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const interactive = event.target.closest('button, a[href], [role="button"], [role="tab"]')
      if (!interactive) return

      if (
        (interactive as HTMLButtonElement).disabled ||
        interactive.getAttribute('aria-disabled') === 'true'
      ) {
        return
      }

      if (event.isTrusted) {
        this.unlockFromGesture()
      }

      const explicit =
        interactive.getAttribute('data-sfx') ??
        interactive.closest('[data-sfx]')?.getAttribute('data-sfx')
      if (explicit === 'none') return

      let sfxType: SfxType = 'click'
      if (explicit && VALID_SFX.has(explicit)) {
        sfxType = explicit as SfxType
      } else if (interactive.tagName === 'A' || interactive.getAttribute('role') === 'tab') {
        sfxType = 'nav'
      }

      this.play(sfxType)
    }

    document.addEventListener('pointerdown', onFirstGesture, { passive: true, capture: true })
    document.addEventListener('keydown', onFirstGesture, { passive: true, capture: true })
    document.addEventListener('click', onClick, false)

    return () => {
      document.removeEventListener('pointerdown', onFirstGesture, true)
      document.removeEventListener('keydown', onFirstGesture, true)
      document.removeEventListener('click', onClick, false)
      this.listenersAttached = false
    }
  }

  public resetForTest(): void {
    this.hasUserInteracted = false
    if (this.ctx && typeof this.ctx.close === 'function') {
      try {
        void this.ctx.close()
      } catch {
        // Ignore mock contexts without close
      }
    }
    this.ctx = null
  }
}

export const soundFx = new SoundEffectsController()
