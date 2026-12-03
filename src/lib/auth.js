import { browserStorage } from './browserStorage.js'
const SESSION_KEY = 'study-helper-session'
// While an admin manages students, this key stores the admin account. The
// regular session key always holds the student whose data is on screen.
const ADMIN_SESSION_KEY = 'study-helper-admin-session'
const GROWTH_SESSION_PREFIX = 'study-growth-session:'
const ACCOUNT_ROLE_PREFIX = 'study-helper-account-role:'
const USERNAME_PATTERN = /^[a-z0-9_-]{1,32}$/

// While an admin batch-publishes, this transiently overrides the session user
// so the existing data layer (which keys off getCurrentUser) writes rows for a
// chosen student without a persistent session switch. See runAsUser below.
let actAsUser = null

export function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase()
}

// Both the username and password are verified by a SECURITY DEFINER RPC.
// Password hashes stay in app_users and cannot be read with the publishable key.
export async function verifyLogin(username, password) {
  const { database } = await import('./cloudbase')
  const { data, error } = await database.rpc('verify_login', {
    candidate_username: normalizeUsername(username),
    candidate_password: password ?? ''
  })
  if (error) throw error
  return data === true
}

export async function createGrowthSession(username, password) {
  const { database } = await import('./cloudbase')
  const account = normalizeUsername(username)
  const { data, error } = await database.rpc('create_growth_session', { candidate_username: account, candidate_password: password })
  if (error) throw error
  await saveGrowthSession(account, data)
}

export async function saveGrowthSession(username, data) {
  const account = normalizeUsername(username)
  if (!USERNAME_PATTERN.test(account) || !data?.token || !(new Date(data.expires_at).getTime() > Date.now())) throw new Error('云端登录验证失败，请重新登录。')
  await browserStorage.setItem(GROWTH_SESSION_PREFIX + account, JSON.stringify(data))
}

export function getGrowthToken() {
  const actor = getAdminUser() || getCurrentUser()
  if (!actor) return null
  return getGrowthTokenFor(actor)
}

function getGrowthTokenFor(account) {
  try {
    const session = JSON.parse(browserStorage.getItem(GROWTH_SESSION_PREFIX + account) || 'null')
    return session?.token && new Date(session.expires_at).getTime() > Date.now() ? session.token : null
  } catch { return null }
}

export async function rememberAccount(username, isAdmin) {
  const account = normalizeUsername(username)
  if (!USERNAME_PATTERN.test(account)) throw new Error('账号格式不正确')
  await browserStorage.setItem(ACCOUNT_ROLE_PREFIX + account, isAdmin ? 'admin' : 'student')
}

export function getRememberedAccounts() {
  const accounts = []
  for (const key of browserStorage.keys(GROWTH_SESSION_PREFIX)) {
    const username = key.slice(GROWTH_SESSION_PREFIX.length)
    if (!USERNAME_PATTERN.test(username) || !getGrowthTokenFor(username)) continue
    accounts.push({ username, isAdmin: browserStorage.getItem(ACCOUNT_ROLE_PREFIX + username) === 'admin' || getAdminUser() === username })
  }
  return accounts.sort((a, b) => a.username.localeCompare(b.username))
}

// Leave the current page to sign in to another account without signing out
// the accounts that can still be switched back to on this browser.
export async function clearActiveSession() {
  const admin = getAdminUser()
  await browserStorage.batch([
    [SESSION_KEY, null], [ADMIN_SESSION_KEY, null],
    ...(admin && getGrowthTokenFor(admin) ? [[ACCOUNT_ROLE_PREFIX + admin, 'admin']] : [])
  ])
}

export async function activateRememberedAccount(username) {
  const account = normalizeUsername(username)
  const remembered = getRememberedAccounts().find((entry) => entry.username === account)
  if (!remembered) throw new Error('该账号的登录已过期，请输入密码重新登录。')
  await browserStorage.batch([
    [SESSION_KEY, remembered.isAdmin ? null : account],
    [ADMIN_SESSION_KEY, remembered.isAdmin ? account : null]
  ])
  return remembered
}

export async function invalidateGrowthSession() {
  const actor = getAdminUser() || getCurrentUser()
  if (actor) await browserStorage.removeItem(GROWTH_SESSION_PREFIX + actor)
  window.dispatchEvent(new Event('study-growth-login-required'))
}

// Re-check the signed-in user's password before opening the management panel.
export async function verifyPassword(password) {
  return verifyLogin(requireCurrentUser(), password)
}

// Whether the account is a master admin. Returns false (instead of throwing)
// when the admin migration has not been applied yet.
export async function verifyAdminLogin(username, password) {
  const { database } = await import('./cloudbase')
  const { data, error } = await database.rpc('check_admin', {
    candidate_username: normalizeUsername(username),
    candidate_password: password ?? ''
  })
  if (error) return false
  return data === true
}

export async function saveSession(username) {
  const normalized = normalizeUsername(username)
  if (!USERNAME_PATTERN.test(normalized)) throw new Error('账号格式不正确')
  await browserStorage.setItem(SESSION_KEY, normalized)
  return normalized
}

export function getCurrentUser() {
  if (actAsUser) return actAsUser
  const username = normalizeUsername(browserStorage.getItem(SESSION_KEY))
  return USERNAME_PATTERN.test(username) ? username : null
}

// Run an async operation as another user (admin batch publishing). The whole
// data layer reads getCurrentUser, so this points every write at `username`
// for the duration of `fn`, then restores. Nesting is disallowed and callers
// must run students sequentially, since the override is a single module value.
export async function runAsUser(username, fn) {
  if (actAsUser) throw new Error('已有代管操作进行中，请勿并发调用')
  const normalized = normalizeUsername(username)
  if (!USERNAME_PATTERN.test(normalized)) throw new Error('账号格式不正确')
  actAsUser = normalized
  try {
    return await fn()
  } finally {
    actAsUser = null
  }
}

export function requireCurrentUser() {
  const username = getCurrentUser()
  if (!username) throw new Error('登录已失效，请重新登录')
  return username
}

export function isLoggedIn() {
  return !!getCurrentUser()
}

export async function logout() {
  const account = getCurrentUser()
  await browserStorage.batch([[SESSION_KEY, null], ...(account && !getAdminUser()
    ? [[GROWTH_SESSION_PREFIX + account, null], [ACCOUNT_ROLE_PREFIX + account, null]] : [])])
}

// ---- Master admin mode -----------------------------------------------

export async function saveAdminSession(username) {
  const normalized = normalizeUsername(username)
  if (!USERNAME_PATTERN.test(normalized)) throw new Error('账号格式不正确')
  await browserStorage.setItem(ADMIN_SESSION_KEY, normalized)
  return normalized
}

export function getAdminUser() {
  const username = normalizeUsername(browserStorage.getItem(ADMIN_SESSION_KEY))
  return USERNAME_PATTERN.test(username) ? username : null
}

// An admin is currently looking at one student's data.
export function isAdminActing() {
  const admin = getAdminUser()
  const current = getCurrentUser()
  return !!admin && !!current && current !== admin
}

// Leave the student view but stay in the admin console.
export async function stopActingAsStudent() {
  await logout()
}

// Fully sign out of the admin console.
export async function exitAdminMode() {
  const admin = getAdminUser()
  await browserStorage.batch([[SESSION_KEY, null], [ADMIN_SESSION_KEY, null], ...(admin
    ? [[GROWTH_SESSION_PREFIX + admin, null], [ACCOUNT_ROLE_PREFIX + admin, null]] : [])])
}
