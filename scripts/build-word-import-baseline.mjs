import { build } from 'vite'
import { readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Rebuild the exact pre-fix source to check that this release does not include
// unrelated local work compared with the last published dist directory.
await build({
  plugins: [{ name: 'word-import-baseline', enforce: 'pre', transform(code, id) {
    if (id.endsWith('/src/lib/learningPlan.js')) {
      const start = code.indexOf('// An undersupplied, completed day')
      const end = code.indexOf('export function planProgress', start)
      assert(start >= 0 && end > start)
      return code.slice(0, start) + code.slice(end)
    }
    if (id.endsWith('/src/store/dailyLearning.js')) {
      const start = code.indexOf('  if (date === toStudyKey() && supplementCompletedWordPlan')
      const end = code.indexOf('  assertWordUser(user)', start)
      assert(start >= 0 && end > start)
      return (code.slice(0, start) + code.slice(end)).replace('needsWordPlanRefresh, supplementCompletedWordPlan,', 'needsWordPlanRefresh,')
    }
  } }],
  build: { outDir: '.tmp/import-fix-baseline' }
})
const oldAssets = (await readdir('dist/assets')).sort()
const rebuilt = (await readdir('.tmp/import-fix-baseline/assets')).sort()
assert.deepEqual(rebuilt, oldAssets, 'Pre-fix build must match the published asset names')
console.log('Baseline matches published assets: only the word plan fix is included in the new build.')
