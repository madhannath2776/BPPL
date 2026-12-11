import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { soundEngine, type SoundEffect } from '@/utils/audio'

describe('SoundEngine stadium audio cues', () => {
  const createOscillatorMock = vi.fn(() => ({
    type: 'sine',
    frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }))

  const createGainMock = vi.fn(() => ({
    gain: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  }))

  const createBiquadFilterMock = vi.fn(() => ({
    type: 'bandpass',
    frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    Q: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
  }))

  const createBufferSourceMock = vi.fn(() => ({
    buffer: null,
    loop: false,
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    disconnect: vi.fn(),
  }))

  const createBufferMock = vi.fn((_channels: number, length: number) => ({
    sampleRate: 44100,
    getChannelData: () => new Float32Array(length),
  }))

  beforeEach(() => {
    vi.clearAllMocks()
    class MockAudioContext {
      state = 'running'
      currentTime = 0
      sampleRate = 44100
      destination = {}
      resume = vi.fn().mockResolvedValue(undefined)
      createOscillator = createOscillatorMock
      createGain = createGainMock
      createBiquadFilter = createBiquadFilterMock
      createBufferSource = createBufferSourceMock
      createBuffer = createBufferMock
    }
    vi.stubGlobal('AudioContext', MockAudioContext)
    soundEngine.setMuted(false)
    soundEngine.setVolume(0.75)
  })

  afterEach(() => {
    soundEngine.setStadiumAmbience(false)
    vi.unstubAllGlobals()
  })

  it('plays all auction sound cues cleanly when unmuted', () => {
    const effects: SoundEffect[] = [
      'stadium',
      'playerIntro',
      'batSwing',
      'ballImpact',
      'bidAccepted',
      'countdownTick',
      'countdownFinal',
      'cheer',
      'sold',
      'unsold',
      'retention',
    ]

    for (const effect of effects) {
      soundEngine.play(effect)
    }

    expect(createOscillatorMock).toHaveBeenCalled()
    expect(createBiquadFilterMock).toHaveBeenCalled()
    expect(createBufferSourceMock).toHaveBeenCalled()
  })

  it('does not trigger audio nodes when muted and toggles stadium ambience', () => {
    soundEngine.setMuted(true)
    soundEngine.play('sold')
    expect(createOscillatorMock).not.toHaveBeenCalled()

    soundEngine.setMuted(false)
    soundEngine.setStadiumAmbience(true)
    expect(soundEngine.isStadiumAmbienceEnabled()).toBe(true)
    expect(createBufferSourceMock).toHaveBeenCalledTimes(1)

    soundEngine.setStadiumAmbience(false)
    expect(soundEngine.isStadiumAmbienceEnabled()).toBe(false)
  })
})
