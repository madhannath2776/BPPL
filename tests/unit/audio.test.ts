import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { introAudio, INTRO_HORN_AUDIO_URL } from '@/utils/audio'

describe('IntroAudioController (IPL horn theme only)', () => {
  let playMock: ReturnType<typeof vi.fn>
  let pauseMock: ReturnType<typeof vi.fn>
  let audioInstances: Array<{ src: string; currentTime: number; paused: boolean; ended: boolean; muted: boolean; volume: number }>

  beforeEach(() => {
    audioInstances = []
    playMock = vi.fn().mockResolvedValue(undefined)
    pauseMock = vi.fn()

    class MockAudio {
      src: string
      preload = ''
      loop = false
      volume = 1
      muted = false
      currentTime = 0
      paused = true
      ended = false
      constructor(src: string) {
        this.src = src
        audioInstances.push(this)
      }
      addEventListener = vi.fn()
      play = async () => {
        await playMock()
        this.paused = false
      }
      pause = () => {
        this.paused = true
        pauseMock()
      }
    }

    vi.stubGlobal('Audio', MockAudio)
    introAudio.resetForTest()
    introAudio.setMuted(false)
    introAudio.setVolume(0.75)
  })

  afterEach(() => {
    introAudio.resetForTest()
    vi.unstubAllGlobals()
  })

  it('uses only a single Audio instance for the IPL horn theme and never restarts on repeat tryStartIntro', async () => {
    const ok1 = await introAudio.tryStartIntro()
    const ok2 = await introAudio.tryStartIntro()

    expect(ok1).toBe(true)
    expect(ok2).toBe(true)
    expect(audioInstances).toHaveLength(1)
    expect(audioInstances[0].src).toBe(INTRO_HORN_AUDIO_URL)
    expect(playMock).toHaveBeenCalledTimes(1)
  })

  it('detects autoplay block cleanly and starts on user interaction without resetting progress on mute toggle', async () => {
    playMock.mockRejectedValueOnce(new Error('NotAllowedError'))

    const ok = await introAudio.tryStartIntro()
    expect(ok).toBe(false)
    expect(introAudio.isAutoplayBlocked()).toBe(true)

    playMock.mockResolvedValue(undefined)
    await introAudio.playFromUserInteraction()
    expect(introAudio.isAutoplayBlocked()).toBe(false)
    expect(playMock).toHaveBeenCalledTimes(2)

    audioInstances[0].currentTime = 4.2
    introAudio.setMuted(true)
    expect(introAudio.isMuted()).toBe(true)
    expect(pauseMock).toHaveBeenCalled()

    introAudio.setMuted(false)
    expect(audioInstances[0].currentTime).toBe(4.2)
  })
})
