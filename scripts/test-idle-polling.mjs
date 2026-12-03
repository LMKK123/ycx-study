import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { transform } from 'esbuild'

const { code } = await transform(await readFile('src/lib/idlePolling.js', 'utf8'), { format: 'cjs' })
function fixture(refresh) {
  let now = 0, next = 0
  const timers = new Map()
  const window = new EventTarget(), document = new EventTarget(), navigator = { onLine: true }
  document.visibilityState = 'visible'
  const module = { exports: {} }
  runInNewContext(code, { module, exports: module.exports, document, window, navigator,
    Date: { now: () => now }, clearTimeout: id => timers.delete(id),
    setTimeout: (fn, delay) => { const id = ++next; timers.set(id, { fn, at: now + delay }); return id } })
  const flush = async () => { for (let n = 0; n < 8; n++) await Promise.resolve() }
  const stop = module.exports.startIdlePolling(refresh)
  return { window, document, navigator, stop, timers, flush,
    async advance(ms) {
      const end = now + ms
      await flush()
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        now = due[1].at; timers.delete(due[0]); due[1].fn(); await flush()
      }
      now = end; await flush()
    } }
}
let reads = 0
const f = fixture(async () => { reads++ })
await f.flush(); assert.equal(reads, 1)
await f.advance(119000); f.window.dispatchEvent(new Event('pointerdown'))
await f.advance(1000); assert.equal(reads, 2, 'Active learners still discover remote changes')
await f.advance(3600000); assert.equal(reads, 2, 'An untouched foreground tab must stop querying')
assert.equal(f.timers.size, 0)
f.window.dispatchEvent(new Event('keydown')); await f.flush(); assert.equal(reads, 3, 'Returning from idle refreshes immediately')
f.window.dispatchEvent(new Event('focus')); f.window.dispatchEvent(new Event('online'))
await f.advance(14999); assert.equal(reads, 3, 'Focus and online bursts coalesce')
await f.advance(1); assert.equal(reads, 4)
f.document.visibilityState = 'hidden'; f.document.dispatchEvent(new Event('visibilitychange'))
await f.advance(600000); assert.equal(reads, 4)
f.document.visibilityState = 'visible'; f.document.dispatchEvent(new Event('visibilitychange'))
await f.flush(); assert.equal(reads, 5, 'Switching back refreshes remote progress')
f.navigator.onLine = false; f.window.dispatchEvent(new Event('offline'))
await f.advance(600000); assert.equal(reads, 5)
f.navigator.onLine = true; f.window.dispatchEvent(new Event('online'))
await f.flush(); assert.equal(reads, 6)
f.stop(); f.window.dispatchEvent(new Event('focus')); await f.advance(600000); assert.equal(reads, 6)

let release, overlapping = 0
const pending = fixture(() => { overlapping++; return new Promise(resolve => { release = resolve }) })
pending.window.dispatchEvent(new Event('focus')); await pending.advance(600000)
assert.equal(overlapping, 1, 'Slow requests never overlap')
pending.stop(); release(); await pending.flush(); assert.equal(pending.timers.size, 0, 'Unmount during a request must not restart timers')
let attempts = 0
const failure = fixture(async () => { attempts++; throw new Error('offline gateway') })
await failure.flush(); await failure.advance(600000)
failure.window.dispatchEvent(new Event('pointerdown')); await failure.flush()
assert.equal(attempts, 2, 'A failed read can recover when the learner returns')
failure.stop()
console.log('PASS: active refresh, idle/background/offline silence, resumption, event coalescing, slow requests, failed reads and cleanup.')
