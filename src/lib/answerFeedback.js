import { browserStorage } from './browserStorage.js'
const MUTED_KEY = 'answerFeedbackMuted'
let muted = false
try { muted = browserStorage.getItem(MUTED_KEY) === 'true' } catch { /* Storage is optional. */ }

let audioContext = null
const listeners = new Set()

export function getAnswerFeedbackMuted() { return muted }

export async function setAnswerFeedbackMuted(value) {
  muted = !!value
  for (const listener of listeners) listener()
  await browserStorage.setItem(MUTED_KEY, String(muted))
}

export function subscribeAnswerFeedbackMuted(listener) {
  listeners.add(listener)
  const onStorage = event => {
    if (!event.detail?.keys?.includes(MUTED_KEY)) return
    try { muted = browserStorage.getItem(MUTED_KEY) === 'true' } catch { return }
    listener()
  }
  window.addEventListener('study-storage-changed', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('study-storage-changed', onStorage)
  }
}

// Call inside a user gesture, before any asynchronous answer saving starts.
// Never return a promise for the answer flow to wait on.
export function prepareAnswerFeedbackAudio() {
  if (muted) return
  try {
    if (!audioContext || audioContext.state === 'closed') {
      const AudioContext = window.AudioContext || window.webkitAudioContext
      if (!AudioContext) return
      audioContext = new AudioContext()
    }
    if (audioContext.state === 'suspended') audioContext.resume()?.catch(() => {})
  } catch { /* Unsupported audio and autoplay restrictions must be silent. */ }
}

export function playCorrectAnswerSound() {
  playAnswerSound([[0, 659.25], [0.11, 880]])
}

export function playIncorrectAnswerSound() {
  playAnswerSound([[0, 330], [0.11, 220]])
}

function playAnswerSound(notes) {
  if (muted) return
  prepareAnswerFeedbackAudio()
  const context = audioContext
  if (!context) return
  if (context.state === 'suspended') {
    const requestedAt = Date.now()
    try {
      // A first gesture may finish resuming just after synchronous grading.
      // Drop slow resumes so they cannot play rewards on a later question.
      context.resume()?.then(() => {
        if (!muted && context.state === 'running' && Date.now() - requestedAt < 100) synthesizeAnswerSound(context, notes)
      }).catch(() => {})
    } catch { /* Autoplay may still be blocked. */ }
    return
  }
  if (context.state === 'running') synthesizeAnswerSound(context, notes)
}

function synthesizeAnswerSound(context, notes) {
  try {
    const start = context.currentTime
    for (const [offset, frequency] of notes) {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(frequency, start + offset)
      gain.gain.setValueAtTime(0, start + offset)
      gain.gain.linearRampToValueAtTime(0.09, start + offset + 0.008)
      gain.gain.exponentialRampToValueAtTime(0.001, start + offset + 0.14)
      gain.gain.linearRampToValueAtTime(0, start + offset + 0.17)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.onended = () => {
        try { oscillator.disconnect(); gain.disconnect() } catch { /* Already released. */ }
      }
      oscillator.start(start + offset)
      oscillator.stop(start + offset + 0.18)
    }
  } catch { /* Audio failures never escape into grading or navigation. */ }
}
