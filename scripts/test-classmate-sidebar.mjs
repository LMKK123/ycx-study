import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const root = fileURLToPath(new URL('../dist/', import.meta.url))
const shots = fileURLToPath(new URL('../docs/preview/', import.meta.url))
fs.mkdirSync(shots, { recursive: true })
const server = createServer((req, res) => {
  const filename = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname))
  const target = fs.existsSync(filename) && fs.statSync(filename).isFile() ? filename : path.join(root, 'index.html')
  res.setHeader('Content-Type', { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[path.extname(target)] || 'application/octet-stream')
  res.end(fs.readFileSync(target))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Shanghai' })
  const member = (username, words = 12) => ({ username, avatar: null, words_today: words, exercises_today: 4, words_total: 128, checkin_days: 7, word_target: 20, word_completed: words, exercise_target: 4, exercise_completed: 4, tasks_total: 2, tasks_done: 1 })
  let room = { members: [member('ycx'), member('lzh'), member('ycj', 20)], messages: [{ id: 1, author: 'lzh', teacher: false, body: '今天一起学习吧！', created_at: new Date().toISOString() }], unread: 1, teacher_unread: false }
  let avatar = null
  let reads = 0
  let failRead = false
  let failRoom = false
  await context.addInitScript(() => {
    localStorage.setItem('study-helper-session', 'ycx')
    for (const name of ['ycx', 'lzh', 'ycj']) localStorage.setItem(`study-growth-session:${name}`, JSON.stringify({ token: 'test-only', expires_at: '2099-01-01' }))
  })
  await context.route('https://**/*', async route => {
    const req = route.request()
    const name = new URL(req.url()).pathname.split('/').at(-1)
    if (name === 'get_study_room') return route.fulfill(failRoom ? { status: 500, json: { message: '同桌信息暂时无法读取' } } : { json: room })
    if (name === 'get_study_avatar') return route.fulfill({ json: avatar })
    if (name === 'set_study_avatar') { avatar = req.postDataJSON().p_avatar; room.members[0].avatar = avatar; return route.fulfill({ json: null }) }
    if (name === 'read_study_room') {
      reads++
      if (failRead) return route.fulfill({ status: 500, json: { message: '读状态失败' } })
      room.unread = 0; room.teacher_unread = false
      return route.fulfill({ json: null })
    }
    if (name === 'post_study_message') {
      room.messages.push({ id: room.messages.length + 1, author: 'ycx', teacher: false, body: req.postDataJSON().p_body, created_at: new Date().toISOString() })
      return route.fulfill({ json: room.messages.length })
    }
    if (name === 'get_study_growth') return route.fulfill({ status: 404, json: { code: 'PGRST205', message: 'Missing test growth table' } })
    return route.fulfill({ json: [] })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => dialog.dismiss())
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('study-avatar-changed')))
  const squareAvatar = async () => {
    const box = await page.locator('.account-switcher-current > .study-avatar').boundingBox()
    assert.ok(Math.abs(box.width - box.height) < 1, `Avatar is stretched: ${JSON.stringify(box)}`)
    assert.equal(Math.round(box.width), 31)
  }
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.locator('.classmate-menu-dot').waitFor()
  assert.equal(await page.locator('main .classmate-hub').count(), 0)
  await page.locator('.account-chip').click()
  await page.getByText('我的名片', { exact: true }).waitFor()
  await squareAvatar()
  assert.match(await page.locator('.own-study-card').innerText(), /128[\s\S]*7/)
  await page.screenshot({ path: path.join(shots, 'account-profile-desktop.png') })
  await page.keyboard.press('Escape')
  await page.locator('.classmate-menu-button').click()
  await page.getByRole('dialog', { name: '同桌侧边栏' }).waitFor()
  assert.equal(reads, 0, 'Opening the menu must preserve unread messages')
  await page.locator('.classmate-person').first().click()
  await page.getByText('同桌名片', { exact: true }).waitFor()
  await page.screenshot({ path: path.join(shots, 'classmate-sidebar-desktop.png') })
  await page.locator('.roundtable-trigger').click()
  await page.locator('.classmate-menu-dot').waitFor({ state: 'detached' })
  assert.equal(reads, 1)
  await page.getByLabel('写一条留言').fill('今天完成啦')
  await page.getByRole('button', { name: '发布留言' }).click()
  await page.getByText('今天完成啦', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.classmate-menu-button').evaluate(el => el === document.activeElement), true)
  // Teacher messages use the same red dot; a failed read keeps it visible.
  room = { ...room, unread: 1, teacher_unread: true, messages: [...room.messages, { id: 3, author: 'ycx', teacher: true, body: '老师提醒：认真完成今天的任务。', created_at: new Date().toISOString() }] }
  failRead = true
  await refresh()
  await page.locator('.classmate-menu-dot').waitFor()
  await page.locator('.classmate-menu-button').click()
  await page.locator('.roundtable-trigger').click()
  const teacherMessage = page.locator('.roundtable-message').filter({ hasText: '老师提醒：认真完成今天的任务。' })
  assert.equal(await teacherMessage.locator('.roundtable-by b').innerText(), '老师')
  assert.equal(await teacherMessage.locator('.roundtable-by strong').count(), 0)
  assert.equal(await teacherMessage.locator('.study-avatar').innerText(), '老')
  assert.equal(await teacherMessage.locator('.study-avatar img').count(), 0)
  assert.ok(!(await teacherMessage.innerText()).includes('ycx'), 'Teacher identity must hide the student account name')
  assert.equal(await page.locator('.roundtable-message').filter({ hasText: '今天完成啦' }).locator('.roundtable-by strong').innerText(), 'ycx')
  await page.getByText('已读状态同步失败', { exact: false }).waitFor()
  assert.equal(await page.locator('.classmate-menu-dot').count(), 1)
  failRead = false
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await page.locator('.classmate-menu-dot').waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await page.locator('.account-chip').click()
    await squareAvatar()
    const panel = await page.locator('.account-switcher-panel').boundingBox()
    assert.ok(panel.x >= 0 && panel.x + panel.width <= width, 'Account panel must fit mobile viewport')
    if (width === 390) await page.screenshot({ path: path.join(shots, 'account-profile-mobile.png') })
    await page.keyboard.press('Escape')
    await page.locator('.classmate-menu-button').click()
    await page.locator('.classmate-person').first().click()
    await page.locator('.roundtable-trigger').click()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.equal(await page.getByRole('dialog').evaluate(el => el.scrollWidth <= el.clientWidth), true)
    if (width === 390) await page.screenshot({ path: path.join(shots, 'classmate-sidebar-mobile.png') })
    await page.keyboard.press('Escape')
  }
  // Uploaded avatars must also remain square and fill their frame.
  await page.locator('.account-chip').click()
  await page.locator('input[type=file]').setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1cAAAAASUVORK5CYII=', 'base64') })
  await page.locator('.account-switcher-current img').waitFor()
  await squareAvatar()
  assert.ok(avatar.startsWith('data:image/jpeg;base64,'))
  await page.keyboard.press('Escape')
  room = { members: [], messages: [], unread: 0, teacher_unread: false }
  await refresh()
  await page.locator('.classmate-menu-button').click()
  await page.getByText('当前账号尚未加入同桌小组。').waitFor()
  failRoom = true
  await refresh()
  await page.getByRole('alert').waitFor()
  failRoom = false
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await page.getByRole('alert').waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('PASS: circular avatars, own card, desktop/mobile sidebar, unread/read/retry, posting, upload, empty/error states, focus restoration')
} finally {
  await browser?.close()
  await new Promise(resolve => server.close(resolve))
}
