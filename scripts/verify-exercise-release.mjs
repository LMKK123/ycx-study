import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'

const build = resolve(process.argv[2] || 'dist')
const origin = process.env.STUDY_RELEASE_URL || 'https://ycx.lununl.cn'
const localFiles = await readdir(join(build, 'assets'))
const modules = localFiles.filter(name => /^(ExerciseCenter|ExercisePractice|Admin|dailyLearning)-.*\.(js|css)$/.test(name))
assert(modules.some(name => name.endsWith('.js')), 'No exercise modules in release build')
const templateNames = ['questions.example.json', 'questions.schema.json', 'daily-exercise-package.example.json', 'daily-exercise-package.schema.json', 'ai-daily-exercise-prompt.txt']
const paths = [...modules.map(name => `/assets/${name}`), ...templateNames.map(name => `/exercise-templates/${name}`)]
const rootResponse = await fetch(new URL('/?exercise-release-check=' + Date.now(), origin), { signal: AbortSignal.timeout(30000), cache: 'no-store' })
assert(rootResponse.ok, 'Production homepage must load')
const { startupEntryOf: entryOf } = await import('./inline-startup.mjs')
assert.equal(entryOf(await rootResponse.text()), entryOf(await readFile(join(build, 'index.html'), 'utf8')), 'Production homepage points at a different build')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
for (const path of paths) {
  const url = new URL(path, origin)
  url.searchParams.set('exercise-release-check', Date.now())
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), cache: 'no-store' })
  assert(response.ok, `${response.status} ${path}`)
  const actual = Buffer.from(await response.arrayBuffer())
  assert.equal(sha(actual), sha(await readFile(join(build, path.slice(1)))), `Published asset differs: ${path}`)
}
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${origin}/?exercise-release-check=${Date.now()}`, { waitUntil: 'networkidle', timeout: 45000 })
  await page.getByRole('button', { name: /开始今天/ }).waitFor()
  for (const file of modules.filter(name => name.endsWith('.js'))) {
    await page.evaluate(async path => { const imported = await import(path); if (!Object.keys(imported).length) throw new Error(`Empty module: ${path}`) }, `/assets/${file}`)
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  assert.deepEqual(errors, [])
  await page.screenshot({ path: 'docs/preview/practice-production-login-mobile.png', fullPage: true })
  console.log(`PASS production: ${paths.length} exercise assets/templates match SHA-256; mobile login loads; exercise modules import with no page errors. No student data was submitted.`)
} finally { await browser.close() }
