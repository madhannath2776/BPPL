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
