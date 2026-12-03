import { browserStorage } from './lib/browserStorage.js'
import { normalizeUsername, getCurrentUser, getAdminUser, getGrowthToken, saveGrowthSession, saveSession, saveAdminSession, clearActiveSession, rememberAccount, getRememberedAccounts, activateRememberedAccount } from './lib/auth.js'
import { createCloudbaseRpc } from './lib/cloudbaseRpc.js'
import { installModuleLoader } from './lib/moduleLoader.js'
import { installParentReaderProgressBridge } from './lib/readerProgressBridge.js'
import { installStudySessionFetch } from './lib/sessionFetch.js'
import { installPrivateMediaResolver } from './lib/privateMediaResolver.js'

// This code is bundled into the small HTML document. The login form works
// before React or any feature module has been downloaded.
export async function startNativeLogin({ entry, env, publishableKey }) {
  installStudySessionFetch(env)
  installPrivateMediaResolver({ env, publishableKey })
  installParentReaderProgressBridge()
  const shell = document.getElementById('study-login')
  const root = document.getElementById('root')
  const recovery = document.getElementById('study-recovery')
  const status = recovery.querySelector('[role="status"]')
  const user = shell.querySelector('input[autocomplete="username"]')
  const password = shell.querySelector('input[type="password"]')
  const submit = shell.querySelector('.login-btn')
  const error = document.createElement('p')
  error.className = 'login-err'
  error.hidden = true
  error.setAttribute('role', 'alert')
  submit.before(error)
  let entering = false
  let checking = false
  const showError = message => { error.textContent = message; error.hidden = !message }
  const showRecovery = message => {
    recovery.hidden = false
    status.textContent = navigator.onLine === false ? '网络已断开，联网后可以重试。' : message
  }
  let failedModule = false
  const load = installModuleLoader({ onFailure: e => { failedModule = true; showRecovery(e.message) } })
  const rpc = createCloudbaseRpc(env, publishableKey)
  const call = async (name, args) => {
    const result = await rpc(name, args)
    if (result.error) throw new Error(result.error.message)
    return result.data
  }
  const enter = async () => {
    if (entering) return
    entering = true
    showRecovery('正在下载学习功能，登录状态会保留…')
    // Keep the native login visible until the application has actually
    // rendered. A failed request never replaces it with an empty root.
    const observer = new MutationObserver(() => {
      if (root.childElementCount) shell.hidden = true
      if (root.childElementCount && !root.querySelector('.startup-screen')) { recovery.hidden = true; observer.disconnect() }
    })
    observer.observe(root, { childList: true, subtree: true })
    try { await load(new URL(entry, location.href).href) }
    catch (e) { entering = false; showRecovery(e.message) }
  }
  document.getElementById('study-retry').onclick = () => {
    // Reload only on an explicit retry. All saved sessions and pending
    // learning records stay in browser storage.
    location.reload()
  }
  document.getElementById('study-home').onclick = () => {
    const url = new URL(location.href)
    url.pathname = '/'; url.search = ''; url.hash = ''
    url.searchParams.set('login', '1')
    location.assign(url.href)
  }
  submit.disabled = true
  try { await browserStorage.ready() }
  catch (e) { showError(e.message || '本机学习记录暂时无法读取，请保留网站数据后重试。'); return }
  submit.disabled = false
  const accounts = getRememberedAccounts()
  if (accounts.length) {
    const list = document.createElement('div')
    list.className = 'login-remembered'
    const title = document.createElement('span'); title.textContent = '本机已登录账号 · 点击快捷切换'; list.append(title)
    for (const account of accounts) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = account.username
      button.onclick = async () => { try { await activateRememberedAccount(account.username); await enter() } catch (e) { showError(e.message) } }
      list.append(button)
    }
    submit.after(list)
  }
  const login = async () => {
    if (checking || entering) return
    const account = normalizeUsername(user.value)
    if (!account || !password.value) { showError('账号或密码不对哦，再试试～'); return }
    checking = true; submit.disabled = true; submit.textContent = '正在验证账号…'; showError('')
    try {
      const args = { candidate_username: account, candidate_password: password.value }
      if (await call('verify_login', args) !== true) { showError('账号或密码不对哦，再试试～'); return }
      const admin = await call('check_admin', args).catch(() => false)
      await saveGrowthSession(account, await call('create_growth_session', args))
      await clearActiveSession(); await rememberAccount(account, admin === true)
      if (admin === true) await saveAdminSession(account)
      else await saveSession(account)
      password.value = ''
      await enter()
    } catch (e) { showError('登录失败：' + e.message) }
    finally { checking = false; submit.disabled = false; submit.textContent = '开始今天的派对  →' }
  }
  submit.onclick = () => { void login() }
  for (const input of [user, password]) input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); void login() } })
  user.value = getAdminUser() || getCurrentUser() || ''
  window.addEventListener('offline', () => showRecovery('网络已断开，联网后可以重试。'))
  window.addEventListener('online', () => {
    if (failedModule) showRecovery('网络已恢复，可以重新加载功能或返回登录页。')
    else recovery.hidden = true
  })
  // Do not erase an existing session to get back to a usable login screen.
  if (getGrowthToken() && new URL(location.href).searchParams.get('login') !== '1') void enter()
}
