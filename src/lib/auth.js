import { supabase } from './supabase'

const SESSION_KEY = 'study-helper-session'
const USERNAME_PATTERN = /^[a-z0-9_-]{1,32}$/

export function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase()
}

// Both the username and password are verified by a SECURITY DEFINER RPC.
// Password hashes stay in app_users and cannot be read with the publishable key.
export async function verifyLogin(username, password) {
  const { data, error } = await supabase.rpc('verify_login', {
    candidate_username: normalizeUsername(username),
    candidate_password: password ?? ''
  })
  if (error) throw error
  return data === true
}

// Re-check the signed-in user's password before opening the management panel.
export async function verifyPassword(password) {
  return verifyLogin(requireCurrentUser(), password)
}

export function saveSession(username) {
  const normalized = normalizeUsername(username)
  if (!USERNAME_PATTERN.test(normalized)) throw new Error('账号格式不正确')
  localStorage.setItem(SESSION_KEY, normalized)
  return normalized
}

export function getCurrentUser() {
  const username = normalizeUsername(localStorage.getItem(SESSION_KEY))
  return USERNAME_PATTERN.test(username) ? username : null
}

export function requireCurrentUser() {
  const username = getCurrentUser()
  if (!username) throw new Error('登录已失效，请重新登录')
  return username
}

export function isLoggedIn() {
  return !!getCurrentUser()
}

export function logout() {
  localStorage.removeItem(SESSION_KEY)
}
