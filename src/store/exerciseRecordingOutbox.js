import { browserStorage } from '../lib/browserStorage.js'
import { getCurrentUser, requireCurrentUser } from '../lib/auth.js'
import { answerExercise } from './exercises.js'

const prefix = 'study-exercise-recording-outbox:'
const running = new Map()
const failures = new Map()
export const RECORDING_SYNC_EVENT = 'study-exercise-recording-sync'
const notify = () => window.dispatchEvent(new Event(RECORDING_SYNC_EVENT))
const accountPrefix = user => prefix + encodeURIComponent(user) + ':'

export function pendingExerciseRecordings(user = getCurrentUser()) {
  if (!user) return []
  return browserStorage.keys(accountPrefix(user)).map(key => {
    const entry = JSON.parse(browserStorage.getItem(key))
    return { ...entry, key, saving: running.has(key), error: failures.get(key) || '' }
  })
}

function readBlob(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function restoreClip(entry) {
  const bytes = Uint8Array.from(atob(entry.audio.slice(entry.audio.indexOf(',') + 1)), char => char.charCodeAt(0))
  return { blob: new Blob([bytes], { type: entry.contentType }), duration: entry.duration }
}

function send(entry) {
  if (running.has(entry.key)) return running.get(entry.key)
  if (getCurrentUser() !== entry.user) return Promise.resolve()
  failures.delete(entry.key)
  // Keep the original attempt ID/time and uploaded URL on retries, including reloads.
  const work = Promise.resolve().then(async () => {
    await answerExercise(entry.question, entry.uploadedAnswer || restoreClip(entry), entry.dateKey, entry.mode, {
      answeredAt: entry.answeredAt,
      onUploaded: async answer => {
        entry.uploadedAnswer = answer
        await browserStorage.setItem(entry.key, JSON.stringify(entry))
      }
    })
    await browserStorage.removeItem(entry.key)
  }).catch(error => {
    failures.set(entry.key, error?.message || String(error))
  }).finally(() => { running.delete(entry.key); notify() })
  running.set(entry.key, work)
  notify()
  return work
}

export async function queueExerciseRecording(question, clip, dateKey, mode) {
  const user = requireCurrentUser()
  if (!(clip?.blob instanceof Blob) || !clip.blob.size || clip.blob.size > 12 * 1024 * 1024 || !clip.blob.type.startsWith('audio/') || !Number.isFinite(clip.duration) || clip.duration <= 0 || clip.duration > 180) throw new Error('录音无效，请重新录制（最多 3 分钟 / 12 MB）。')
  const entry = { user, question, dateKey, mode, answeredAt: new Date().toISOString(),
    audio: await readBlob(clip.blob), contentType: clip.blob.type, duration: clip.duration }
  if (getCurrentUser() !== user) throw new Error('账号已切换，请重新进入习题。')
  const key = accountPrefix(user) + question.attemptId
  // Only local transaction commit gates navigation; cloud work never does.
  await browserStorage.setItem(key, JSON.stringify(entry))
  void send({ ...entry, key })
}

export function retryExerciseRecordings() {
  return Promise.all(pendingExerciseRecordings().map(send))
}
