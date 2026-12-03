// Compares the deployed baseline and optimized protocol against real ISE.
// Credentials stay in memory; no accounts, scores or recordings are saved.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'

const label = process.argv[2]
assert(['before', 'after'].includes(label), 'Pass before or after')
const output = execFileSync('powershell.exe', ['-NoProfile', '-Command', 'tcb fn detail study-ise --json'], { encoding: 'utf8' })
const detail = JSON.parse(output.slice(output.indexOf('{'))).data
assert.equal(detail.FunctionName, 'study-ise')
const config = Object.fromEntries(detail.Environment.Variables.map(variable => [variable.Key, variable.Value]))
assert(['ISE_APP_ID', 'ISE_API_KEY', 'ISE_API_SECRET'].every(key => config[key]))
const require = createRequire(new URL('../cloudbase/functions/study-ise/handler.cjs', import.meta.url))
let source = await readFile(label === 'before' ? '.tmp/ise-latency-baseline/handler.cjs' : 'cloudbase/functions/study-ise/handler.cjs', 'utf8')
const frameBytes = label === 'before' ? 1280 : Number(process.argv[3] || 5120)
assert([1280, 2560, 5120, 9600, 19200].includes(frameBytes))
if (label === 'after') source = source.replace(/const AUDIO_FRAME_BYTES = \d+/, `const AUDIO_FRAME_BYTES = ${frameBytes}`)
const targetModule = { exports: {} }
new Function('require', 'module', 'exports', source)(require, targetModule, targetModule.exports)
const { evaluateIse, categoryFor } = targetModule.exports
function wavPcm(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE')
  let pcm, format
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const kind = bytes.toString('ascii', offset, offset + 4), size = bytes.readUInt32LE(offset + 4)
    const chunk = bytes.subarray(offset + 8, offset + 8 + size)
    if (kind === 'fmt ') format = chunk
    if (kind === 'data') pcm = chunk
    offset += 8 + size + (size % 2)
  }
  assert(format && pcm)
  assert.equal(format.readUInt16LE(0), 1)
  assert.equal(format.readUInt16LE(2), 1)
  assert.equal(format.readUInt32LE(4), 16000)
  assert.equal(format.readUInt16LE(14), 16)
  return pcm
}
const results = []
  for (const [file, text] of [['apple.wav', 'apple'], ['sentence.wav', 'I love apples.']]) {
    const pcm = wavPcm(await readFile('.tmp/ise-live/' + file))
    const started = performance.now()
    const result = await evaluateIse({ text, pcm, category: categoryFor(text), config })
    const elapsedMs = Math.round(performance.now() - started)
    assert(Number.isFinite(result.score) && result.sid)
    const row = { text, durationSeconds: pcm.length / 32000, audioSha256: createHash('sha256').update(pcm).digest('hex'),
      elapsedMs, score: result.score, words: result.words, category: result.category, sid: result.sid }
    results.push(row)
    console.log(JSON.stringify({ label, frameBytes, ...row }))
  }
await mkdir('docs/validation', { recursive: true })
await writeFile(`docs/validation/ise-latency-${label}${process.argv[3] ? '-' + frameBytes : ''}.json`, JSON.stringify({ checkedAt: new Date().toISOString(), label, frameBytes,
  measurement: 'local Node process to real ISE; excludes CloudBase authentication and browser conversion',
  syntheticAudio: true, savedScores: false, uploadedRecordings: false, results }, null, 2) + '\n')
