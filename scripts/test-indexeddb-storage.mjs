import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { toStudyKey } from '../src/utils/date.js'

const { chromium } = createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5175'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const date = toStudyKey(), errors = [], checks = []
const blank = { days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} }
const importStorage = page => page.evaluate(async () => { await (await import('/src/lib/browserStorage.js')).browserStorage.ready() })
async function device() {
  const context = await browser.newContext({ timezoneId: 'Asia/Shanghai' })
  await context.route(base + '/storage-test*', route => route.fulfill({ contentType: 'text/html', body: '<title>Isolated storage test</title>' }))
  await context.route('https://**/*', route => route.abort())
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/storage-test?profile=alpha')
  return { context, page }
}
try {
  const { context, page } = await device()
  await page.evaluate(async state => {
    localStorage.setItem('study-helper-session', 'alpha')
    localStorage.setItem('study-growth-session:alpha', JSON.stringify({ token: 'a'.repeat(64), expires_at: '2099-01-01' }))
    localStorage.setItem('study-helper-account-role:alpha', 'student')
    localStorage.setItem('study-growth-v1:alpha', JSON.stringify({ storage: 'indexeddb', revision: 7, synced: false }))
    localStorage.setItem('study-word-day-v2:alpha:old', JSON.stringify({ preserved: true }))
    localStorage.setItem('raz-react-progress-v2:alpha', JSON.stringify({ pages: { book: 3 }, updatedAt: 1, speed: 1 }))
    localStorage.setItem('answerFeedbackMuted', 'true')
    sessionStorage.setItem('study-exercise-resume-v1:legacy', JSON.stringify({ version: 1, remaining: ['q'] }))
    localStorage.setItem('unrelated-site-key', 'keep')
    const row = { revision: 7, synced: false, data: { ...state, inventory: { legacy: 2 }, history: 'x'.repeat(1024 * 1024) } }
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('study-growth-cache-v1', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('records')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction('records', 'readwrite')
        tx.objectStore('records').put(row, 'study-growth-v1:alpha')
        tx.objectStore('records').put(row, 'study-growth-v1:backup:alpha:orphan')
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onabort = () => reject(tx.error)
      }
    })
    // Fill the real legacy quota, then forbid every further Web Storage write.
    try { for (let n = 0; n < 20; n++) localStorage.setItem('filler:' + n, 'x'.repeat(1024 * 1024)) } catch (error) { if (error.name !== 'QuotaExceededError') throw error }
    Storage.prototype.setItem = () => { throw new Error('Unexpected Web Storage write') }
    Storage.prototype.removeItem = () => { throw new Error('Unexpected Web Storage delete') }
  }, blank)
  await importStorage(page)
  const migrated = await page.evaluate(async () => {
    const { browserStorage: s } = await import('/src/lib/browserStorage.js')
    const { getCurrentUser, getGrowthToken } = await import('/src/lib/auth.js')
    const { readGrowthRecord } = await import('/src/lib/growthStorage.js')
    return { user: getCurrentUser(), token: getGrowthToken(), row: (await readGrowthRecord('alpha')).data.inventory,
      backup: !!s.getItem('study-growth-v1:backup:alpha:orphan'), draft: !!s.getItem('study-exercise-resume-v1:legacy'),
      reader: JSON.parse(s.getItem('raz-react-progress-v2:alpha')).pages.book, muted: s.getItem('answerFeedbackMuted'),
      unrelated: s.getItem('unrelated-site-key'), original: localStorage.getItem('study-helper-session') }
  })
  assert.deepEqual(migrated, { user: 'alpha', token: 'a'.repeat(64), row: { legacy: 2 }, backup: true, draft: true, reader: 3, muted: 'true', unrelated: null, original: 'alpha' })
  checks.push('Full legacy storage migrates sessions, large IDB profiles, orphan backups, drafts, reader progress and preferences without clearing originals')

  await page.evaluate(async date => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    const { browserStorage: s } = await import('/src/lib/browserStorage.js')
    const outbox = await import('/src/store/wordAnswerOutbox.js')
    const { answerTwoPassWord } = await import('/src/store/twoPassWords.js')
    const q = { id: 'durable-q', wordId: 'word', word: { spelling: 'apple', chinese: '苹果' }, sessionId: 'group', position: 0, options: ['苹果', '香蕉'], correctIndex: 0, selectedIndex: null }
    const state = { days: { [date]: { wordPlan: { ids: ['word'], newIds: ['word'], groups: ['group'] } } } }
    await outbox.cacheWordDay(date, { plan: state.days[date].wordPlan, answered: [], words: [], largeCache: 'x'.repeat(6 * 1024 * 1024) })
    const session = { id: 'group', date, questions: [q], practiceState: state }
    const answer = await answerTwoPassWord(session, q, 0, date, 'learn')
    if (!answer.isCorrect || answer.session.practiceState.days[date].wordProgress.word.attempts !== 1) throw new Error('Incorrect local answer')
    const fail = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function(value, key) {
      const request = fail.call(this, value, key)
      if (String(key).endsWith(':abort-q')) request.addEventListener('success', () => this.transaction.abort())
      return request
    }
    try {
      await answerTwoPassWord(session, { ...q, id: 'abort-q' }, 0, date, 'learn')
      throw new Error('An aborted transaction reported successful feedback')
    } catch (error) { if (error.message.includes('reported successful')) throw error }
    finally { IDBObjectStore.prototype.put = fail }
    if (s.getItem('study-word-answer-v2:alpha:abort-q')) throw new Error('Failed answer leaked into cache')
    const originalUpdate = s.updateItem
    s.updateItem = async function(key, update) {
      const value = await originalUpdate(key, update)
      if (key.endsWith(':switch-q')) await s.setItem('study-helper-session', 'beta')
      return value
    }
    try {
      await answerTwoPassWord(session, { ...q, id: 'switch-q' }, 0, date, 'learn')
      throw new Error('Account switch was not detected')
    } catch (error) { if (!error.message.includes('账号已切换')) throw error }
    finally { s.updateItem = originalUpdate }
    if (!s.getItem('study-word-answer-v2:alpha:switch-q')) throw new Error('Original account answer was lost')
    if (s.getItem('study-word-day-v2:beta:' + date)) throw new Error('Old answer contaminated another account cache')
    await s.removeItem('study-word-answer-v2:alpha:switch-q')
    await s.setItem('study-helper-session', 'alpha')
    const reader = await import('/reader/src/library.ts')
    if (!(await reader.writeProgress({ pages: { book: 8 }, speed: 1.2 }))) throw new Error('Reader save failed')
    const feedback = await import('/src/lib/answerFeedback.js')
    await feedback.setAnswerFeedbackMuted(false)
    await s.setItem('study-exercise-resume-v1:checkpoint', JSON.stringify({ version: 1, remaining: ['one'], draft: { fill: 'unfinished' } }))
  }, date)
  checks.push('Account switch during commit retains the original answer without contaminating the next account; offline answer commits before feedback; a transaction aborted after put success reports failure; six-MiB word cache fits')
  await page.reload()
  await importStorage(page)
  const restored = await page.evaluate(async date => {
    const { browserStorage: s } = await import('/src/lib/browserStorage.js')
    const { localWordGrowth, wordSyncStatus, cachedWordDay } = await import('/src/store/wordAnswerOutbox.js')
    const { readExerciseResume } = await import('/src/lib/exerciseResume.js')
    const reader = await import('/reader/src/library.ts')
    return { attempts: localWordGrowth().days[date].wordProgress.word.attempts, pending: wordSyncStatus().pending,
      cacheSize: cachedWordDay(date).largeCache.length, reader: reader.readProgress().pages.book,
      muted: s.getItem('answerFeedbackMuted'), draft: readExerciseResume('study-exercise-resume-v1:checkpoint').draft.fill }
  }, date)
  assert.deepEqual(restored, { attempts: 1, pending: 1, cacheSize: 6 * 1024 * 1024, reader: 8, muted: 'false', draft: 'unfinished' })
  checks.push('Reload restores unsent answers exactly once, large word cache, reader position, mute and unfinished exercise draft')

  const second = await context.newPage()
  await second.goto(base + '/storage-test')
  await importStorage(second)
  await page.evaluate(async () => { await (await import('/src/lib/browserStorage.js')).browserStorage.setItem('study-test-counter', '0') })
  await Promise.all([page, second].map(tab => tab.evaluate(async () => {
    const { browserStorage: s } = await import('/src/lib/browserStorage.js')
    for (let n = 0; n < 20; n++) await s.updateItem('study-test-counter', value => String(Number(value) + 1))
  })))
  await page.waitForFunction(() => globalThis.__studyIndexedStorageV1.getItem('study-test-counter') === '40')
  await second.waitForFunction(() => globalThis.__studyIndexedStorageV1.getItem('study-test-counter') === '40')
  await page.evaluate(async () => {
    const auth = await import('/src/lib/auth.js')
    await auth.saveGrowthSession('beta', { token: 'b'.repeat(64), expires_at: '2099-01-01' })
    await auth.rememberAccount('beta', false)
    await auth.activateRememberedAccount('beta')
  })
  await second.waitForFunction(() => globalThis.__studyIndexedStorageV1.getItem('study-helper-session') === 'beta')
  await page.reload(); await importStorage(page)
  assert.equal(await page.evaluate(async () => (await import('/src/lib/auth.js')).getCurrentUser()), 'beta')
  await page.evaluate(async () => { await (await import('/src/lib/auth.js')).logout() })
  await page.reload(); await importStorage(page)
  assert.equal(await page.evaluate(async () => (await import('/src/lib/auth.js')).getCurrentUser()), null, 'Legacy alpha must not resurrect after sign-out')
  checks.push('Concurrent tabs retain every atomic write and receive committed updates; account switching and logout survive reload without stale legacy sign-in')

  const broken = await device()
  await broken.page.evaluate(() => {
    localStorage.setItem('study-helper-session', 'recover')
    window.originalPut = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function(value, key) {
      const request = window.originalPut.call(this, value, key)
      if (key === '__migration:web-storage-v1') request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  })
  await assert.rejects(() => importStorage(broken.page))
  assert.equal(await broken.page.evaluate(() => localStorage.getItem('study-helper-session')), 'recover')
  await broken.page.evaluate(() => { IDBObjectStore.prototype.put = window.originalPut })
  await importStorage(broken.page)
  assert.equal(await broken.page.evaluate(() => globalThis.__studyIndexedStorageV1.getItem('study-helper-session')), 'recover')
  checks.push('Interrupted migration preserves the source and retries successfully')
  assert.deepEqual(errors, [])
  await mkdir('docs/validation', { recursive: true })
  await writeFile('docs/validation/indexeddb-storage-results.json', JSON.stringify({ result: 'PASS', checks }, null, 2))
  console.log(checks.map(check => 'PASS: ' + check).join('\n'))
} finally { await browser.close() }
