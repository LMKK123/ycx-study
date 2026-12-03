import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5181'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const context = await browser.newContext()
  await context.addInitScript(() => {
    if (!localStorage.getItem('study-helper-session')) localStorage.setItem('study-helper-session', 'learner')
    if (!localStorage.getItem('study-growth-v1:learner')) localStorage.setItem('study-growth-v1:learner', JSON.stringify({ revision: 3, data: { inventory: { legacy: 1 } } }))
  })
  let sessions = 0, writes = 0
  await context.route('https://**/*', route => {
    const req = route.request(), name = new URL(req.url()).pathname.split('/').pop()
    const body = req.postData() ? req.postDataJSON() : null
    if (name === 'verify_login') return route.fulfill({ json: body.candidate_password === 'test-password' })
    if (name === 'check_admin') return route.fulfill({ json: false })
    if (name === 'create_growth_session') {
      assert.equal(body.candidate_password, 'test-password')
      sessions++
      return route.fulfill({ json: { token: 'isolated-token', expires_at: '2099-01-01' } })
    }
    if (name === 'get_study_growth') {
      assert.equal(body.p_token, 'isolated-token')
      return route.fulfill({ json: null })
    }
    if (name === 'save_study_growth_secure') { writes++; return route.fulfill({ json: true }) }
    if (name === 'flowers') return route.fulfill({ json: null })
    return route.fulfill({ json: [] })
  })
  const page = await context.newPage()
  page.on('dialog', dialog => dialog.dismiss())
  await page.goto(base)
  await page.getByText('收藏云端同步已升级', { exact: false }).waitFor()
  assert.equal(await page.getByPlaceholder('请输入账号').inputValue(), 'learner')
  await page.getByPlaceholder('请输入密码').fill('wrong')
  await page.getByRole('button', { name: /开始今天/ }).click()
  await page.getByText('账号或密码不对哦，再试试～').waitFor()
  assert.equal(sessions, 0)
  assert.equal(writes, 0)
  await page.getByPlaceholder('请输入密码').fill('test-password')
  await page.getByRole('button', { name: /开始今天/ }).click()
  await page.waitForFunction(() => !!localStorage.getItem('study-growth-session:learner'))
  await page.getByText('我的收藏室', { exact: false }).first().waitFor()
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('study-growth-v1:learner')))
  assert.equal(local.data.inventory.legacy, 1, 'Reauthentication must retain legacy records')
  await page.reload()
  await page.getByText('我的收藏室', { exact: false }).first().waitFor()
  assert.equal(sessions, 1, 'Returning users should retain the verified session')
  console.log('Login upgrade passed: legacy session prompts once, invalid password blocked, verified session persists, original records retained.')
} finally { await browser.close() }
