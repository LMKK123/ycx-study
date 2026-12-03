import assert from 'node:assert/strict'

const originalWindow = globalThis.window
const { browserStorage } = await import('../src/lib/browserStorage.js')
const originalGet = browserStorage.getItem, originalSet = browserStorage.setItem
let moduleId = 0

async function loadFeedback({ stored = null, AudioContext, storageBlocked = false } = {}) {
  const events = new Map()
  globalThis.window = {
    AudioContext,
    localStorage: {
      getItem: () => { if (storageBlocked) throw new Error('Storage blocked'); return stored },
      setItem: (key, value) => {
        if (storageBlocked) throw new Error('Storage blocked')
        assert.equal(key, 'answerFeedbackMuted')
        stored = value
      }
    },
    addEventListener: (name, listener) => events.set(listener, name),
    removeEventListener: (name, listener) => events.delete(listener)
  }
  browserStorage.getItem = () => { if (storageBlocked) throw new Error('Storage blocked'); return stored }
  browserStorage.setItem = async (key, value) => { if (storageBlocked) throw new Error('Storage blocked'); assert.equal(key, 'answerFeedbackMuted'); stored = value }
  const feedback = await import(`../src/lib/answerFeedback.js?test=${++moduleId}`)
  return { feedback, events, stored: () => stored, externalMute: value => { stored = value } }
}

class AudioMock {
  static instances = []
  constructor() {
    this.state = 'suspended'
    this.currentTime = 10
    this.destination = {}
    this.oscillators = []
    this.gains = []
    AudioMock.instances.push(this)
  }
  resume() { this.state = 'running'; return Promise.resolve() }
  createOscillator() {
    const node = { frequency: { setValueAtTime: value => { node.hz = value } },
      connect() {}, disconnect() { node.disconnected = true },
      start: time => { node.startTime = time }, stop: time => { node.stopTime = time } }
    this.oscillators.push(node)
    return node
  }
  createGain() {
    const levels = []
    const node = { levels, gain: {
      setValueAtTime: value => levels.push(value),
      linearRampToValueAtTime: value => levels.push(value),
      exponentialRampToValueAtTime: value => levels.push(value)
    }, connect() {}, disconnect() { node.disconnected = true } }
    this.gains.push(node)
    return node
  }
}

try {
  const { feedback, stored, events, externalMute } = await loadFeedback({ AudioContext: AudioMock })
  assert.equal(feedback.getAnswerFeedbackMuted(), false, 'Sound defaults to enabled')
  assert.equal(AudioMock.instances.length, 0, 'Importing must not create an audio context')
  assert.equal(feedback.prepareAnswerFeedbackAudio(), undefined, 'Gesture preparation must not block on a promise')
  const context = AudioMock.instances[0]
  assert.equal(context.state, 'running')
  assert.equal(feedback.playCorrectAnswerSound(), undefined)
  feedback.playCorrectAnswerSound()
  assert.equal(AudioMock.instances.length, 1, 'Reuse the audio context')
  assert.equal(context.oscillators.length, 4, 'Rapid consecutive correct answers each get two notes')
  assert.ok(context.oscillators[1].hz > context.oscillators[0].hz, 'The chime ascends')
  assert.ok(Math.max(...context.oscillators.map(node => node.stopTime)) - context.currentTime <= 0.35)
  assert.ok(context.gains.every(node => Math.max(...node.levels) <= 0.1), 'Keep the gain modest')
  context.oscillators.forEach(node => node.onended())
  assert.ok(context.oscillators.every(node => node.disconnected))
  assert.ok(context.gains.every(node => node.disconnected))

  let notifications = 0
  const unsubscribe = feedback.subscribeAnswerFeedbackMuted(() => notifications++)
  await feedback.setAnswerFeedbackMuted(true)
  assert.equal(stored(), 'true')
  feedback.playCorrectAnswerSound()
  assert.equal(context.oscillators.length, 4, 'Muted answers do not schedule audio')
  externalMute('false')
  for (const [listener] of events) listener({ detail: { keys: ['answerFeedbackMuted'] } })
  assert.equal(feedback.getAnswerFeedbackMuted(), false, 'Synchronize preferences from another tab')
  assert.equal(notifications, 2)
  unsubscribe()
  assert.equal(events.size, 0)

  const persisted = await loadFeedback({ stored: 'true', AudioContext: AudioMock })
  persisted.feedback.prepareAnswerFeedbackAudio()
  persisted.feedback.playCorrectAnswerSound()
  assert.equal(AudioMock.instances.length, 1, 'Persisted mute prevents lazy initialization')

  const blockedStorage = await loadFeedback({ storageBlocked: true, AudioContext: AudioMock })
  assert.equal(blockedStorage.feedback.getAnswerFeedbackMuted(), false)
  await assert.rejects(() => blockedStorage.feedback.setAnswerFeedbackMuted(true), /Storage blocked/)
  assert.equal(blockedStorage.feedback.getAnswerFeedbackMuted(), true, 'Mute still works without storage')

  for (const AudioContext of [undefined,
    class { constructor() { throw new Error('No audio device') } },
    class extends AudioMock { resume() { throw new Error('Autoplay blocked') } },
    class extends AudioMock { resume() { return Promise.reject(new Error('Autoplay rejected')) } },
    class extends AudioMock { createGain() { throw new Error('Audio graph failed') } }
  ]) {
    const { feedback: unavailable } = await loadFeedback({ AudioContext })
    assert.doesNotThrow(() => unavailable.prepareAnswerFeedbackAudio())
    assert.doesNotThrow(() => unavailable.playCorrectAnswerSound())
    assert.doesNotThrow(() => unavailable.playIncorrectAnswerSound())
    await new Promise(resolve => setImmediate(resolve))
  }

  let finishResume
  class DeferredAudio extends AudioMock {
    resume() { return new Promise(resolve => { finishResume = () => { this.state = 'running'; resolve() } }) }
  }
  const pending = await loadFeedback({ AudioContext: DeferredAudio })
  pending.feedback.playCorrectAnswerSound()
  const deferred = AudioMock.instances.at(-1)
  finishResume()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(deferred.oscillators.length, 2, 'Play when a first gesture resumes immediately after grading')

  const mutedDuringResume = await loadFeedback({ AudioContext: DeferredAudio })
  mutedDuringResume.feedback.playCorrectAnswerSound()
  const cancelled = AudioMock.instances.at(-1)
  await mutedDuringResume.feedback.setAnswerFeedbackMuted(true)
  finishResume()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(cancelled.oscillators.length, 0, 'Muting cancels a pending sound')

  const slowResume = await loadFeedback({ AudioContext: DeferredAudio })
  const originalNow = Date.now
  try {
    Date.now = () => 1000
    slowResume.feedback.playCorrectAnswerSound()
    const slow = AudioMock.instances.at(-1)
    Date.now = () => 1200
    finishResume()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(slow.oscillators.length, 0, 'Do not queue stale rewards after a slow resume')
  } finally { Date.now = originalNow }

  const { feedback: wrongFeedback } = await loadFeedback({ AudioContext: AudioMock })
  wrongFeedback.playIncorrectAnswerSound()
  const wrongContext = AudioMock.instances.at(-1)
  assert.equal(wrongContext.oscillators.length, 2)
  assert.ok(wrongContext.oscillators[1].hz < wrongContext.oscillators[0].hz, 'Wrong-answer sound descends and differs from the correct chime')
  assert.ok(wrongContext.gains.every(node => Math.max(...node.levels) <= 0.1))
  wrongContext.oscillators.forEach(node => node.onended())
  assert.ok(wrongContext.oscillators.every(node => node.disconnected))
  assert.ok(wrongContext.gains.every(node => node.disconnected))
  await wrongFeedback.setAnswerFeedbackMuted(true)
  wrongFeedback.playIncorrectAnswerSound()
  assert.equal(wrongContext.oscillators.length, 2, 'Mute also disables wrong-answer sound')

  console.log('Answer feedback tests passed: distinct correct/incorrect sounds, lazy audio, duration, mute persistence, blocked storage/audio, resume timing and cleanup.')
} finally {
  browserStorage.getItem = originalGet; browserStorage.setItem = originalSet
  if (originalWindow === undefined) delete globalThis.window
  else globalThis.window = originalWindow
}
