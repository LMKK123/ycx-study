import assert from 'node:assert/strict'
import { cp, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { makeWordPlan, supplementCompletedWordPlan, WORD_PLAN_POLICY } from '../src/lib/learningPlan.js'

// Use the verified production build while other chats edit the shared checkout.
const baseline = process.env.WORD_RELEASE_BASELINE || '.tmp/daily-target-baseline'
const destination = process.env.WORD_RELEASE_OUTPUT || '.tmp/daily-target-isolated'
const names = process.env.WORD_RELEASE_BASELINE
  ? JSON.parse(await readFile(join(baseline, 'assets-manifest.json'), 'utf8'))
  : await readdir(join(baseline, 'assets'))
const dailyName = names.find(name => name.startsWith('dailyLearning-') && name.endsWith('.js'))
let daily = await readFile(join(baseline, 'assets', dailyName), 'utf8')
const substitutions = [
  ['familiarity-first-v1', WORD_PLAN_POLICY],
  ['.slice(0,Math.min(15,s-o.length))', '.slice(0,s-o.length)'],
  ['Math.min(It-e.ids.length,15-(((i=e.newIds)==null?void 0:i.length)||0))', 'It-e.ids.length']
]
for (const [before, after] of substitutions) {
  assert.equal(daily.split(before).length - 1, 1, `Expected exactly one occurrence of ${before}`)
  daily = daily.replace(before, after)
}
// Verify the production functions against the tested source across queue sizes.
const start = daily.indexOf('const It=55,G=11,')
const end = daily.indexOf('function ar(', start)
assert(start > 0 && end > start)
const compiled = runInNewContext(`${daily.slice(start, end)}; ({ makeWordPlan: ir, supplementCompletedWordPlan: Xe })`)
const plain = value => JSON.parse(JSON.stringify(value))
for (const reviewCount of [0, 2, 21, 40, 54, 55, 70]) {
  for (const newCount of [0, 5, 15, 34, 55, 80]) {
    const reviews = Array.from({ length: reviewCount }, (_, n) => ({ id: `r${n}` }))
    const fresh = Array.from({ length: newCount }, (_, n) => ({ id: `n${n}` }))
    const expected = makeWordPlan(fresh, reviews)
    const actual = compiled.makeWordPlan(fresh, reviews)
    delete expected.createdAt; delete actual.createdAt
    assert.deepEqual(plain(actual), expected)
    const plan = { ids: ['r0', 'r1'], newIds: [], groups: ['finished'] }
    assert.deepEqual(plain(compiled.supplementCompletedWordPlan(plan, fresh, plan.ids)), supplementCompletedWordPlan(plan, fresh, plan.ids))
  }
}
// Invalidate cached modules together, preserving all unrelated production code.
const replacements = names.filter(name => name.endsWith('.js')).map(name => [name, name.replace(/\.js$/, '-daily55.js')])
const rewrite = source => replacements.reduce((result, [before, after]) => result.replaceAll(before, after), source)
await cp(baseline, destination, { recursive: true, errorOnExist: true, force: false })
for (const [before, after] of replacements) {
  const original = await readFile(join(baseline, 'assets', before), 'utf8')
  await writeFile(join(destination, 'assets', before), rewrite(before === dailyName ? daily : original))
  await rename(join(destination, 'assets', before), join(destination, 'assets', after))
}
await writeFile(join(destination, 'index.html'), rewrite(await readFile(join(baseline, 'index.html'), 'utf8')))
console.log(`Isolated release: ${destination}; only three daily-plan expressions changed; 42 queue combinations match source; other modules retain production contents.`)
