import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { introAudio, INTRO_HORN_AUDIO_URL, soundFx } from '@/utils/audio'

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

describe('SoundEffectsController (Button & Action Web Audio SFX)', () => {
  let oscCreated: number[]
  let closeMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    oscCreated = []
    closeMock = vi.fn().mockResolvedValue(undefined)

    class MockAudioContext {
      currentTime = 0
      state = 'running'
      destination = {}
      resume = vi.fn().mockResolvedValue(undefined)
      close = closeMock
      createOscillator = () => {
        const osc = {
          type: 'sine',
          frequency: {
            setValueAtTime: vi.fn((f: number) => oscCreated.push(f)),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        }
        return osc
      }
      createGain = () => ({
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      })
    }

    vi.stubGlobal('AudioContext', MockAudioContext)
    soundFx.resetForTest()
    introAudio.resetForTest()
    introAudio.setMuted(false)
    introAudio.setVolume(0.8)
  })

  afterEach(() => {
    soundFx.resetForTest()
    introAudio.resetForTest()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('blocks sound playback before user interaction and unlocks after gesture', () => {
    expect(soundFx.hasInteracted()).toBe(false)
    expect(soundFx.play('click')).toBe(false)
    expect(oscCreated).toHaveLength(0)

    soundFx.unlockFromGesture()
    expect(soundFx.hasInteracted()).toBe(true)
    expect(soundFx.play('bid')).toBe(true)
    expect(oscCreated.length).toBeGreaterThanOrEqual(2)
  })

  it('plays distinct sounds for normal buttons, links, bid, RTM accept/reject, player select, admin, and respects mute', () => {
    const detach = soundFx.attachGlobalListeners()
    document.body.innerHTML = `
      <button id="btn-normal">Normal</button>
      <a id="link-nav" href="#live">Nav</a>
      <button id="btn-bid" data-sfx="bid">Place Bid</button>
      <button id="btn-rtm-yes" data-sfx="rtm_accept">Accept RTM</button>
      <button id="btn-rtm-no" data-sfx="rtm_reject">Decline RTM</button>
      <button id="btn-pick" data-sfx="select_player">Draw Player</button>
      <button id="btn-admin" data-sfx="admin">Pause</button>
      <button id="btn-disabled" disabled>Disabled</button>
      <button id="btn-none" data-sfx="none">Silent</button>
    `

    // Simulate user pointerdown gesture first
    document.dispatchEvent(new Event('pointerdown', { bubbles: true }))

    document.getElementById('btn-normal')!.click()
    expect(oscCreated).toEqual([700])

    oscCreated = []
    document.getElementById('link-nav')!.click()
    expect(oscCreated).toEqual([820])

    oscCreated = []
    document.getElementById('btn-bid')!.click()
    expect(oscCreated).toEqual([520, 780])

    oscCreated = []
    document.getElementById('btn-rtm-yes')!.click()
    expect(oscCreated).toEqual([440, 554.37, 659.25, 880])

    oscCreated = []
    document.getElementById('btn-rtm-no')!.click()
    expect(oscCreated).toEqual([440, 277.18])

    oscCreated = []
    document.getElementById('btn-pick')!.click()
    expect(oscCreated).toEqual([493.88, 739.99, 987.77])

    oscCreated = []
    document.getElementById('btn-admin')!.click()
    expect(oscCreated).toEqual([260, 520])

    oscCreated = []
    document.getElementById('btn-none')!.click()
    document.getElementById('btn-disabled')!.click()
    expect(oscCreated).toEqual([])

    oscCreated = []
    soundFx.play('countdown_tick')
    soundFx.play('countdown_final')
    soundFx.play('sold')
    soundFx.play('unsold')
    expect(oscCreated).toEqual([880, 1174.66, 1396.91, 523.25, 659.25, 783.99, 1046.5, 329.63, 220])

    introAudio.setMuted(true)
    document.getElementById('btn-bid')!.click()
    expect(oscCreated).toEqual([880, 1174.66, 1396.91, 523.25, 659.25, 783.99, 1046.5, 329.63, 220])

    detach()
  })
})
