import { database } from '../lib/cloudbase'
import { requireCurrentUser, getCurrentUser, getGrowthToken, isAdminActing, invalidateGrowthSession } from '../lib/auth'
import { runGrowthOperation } from './growth'

// Older databases keep working until the optimization migration is installed.
const unavailable = new Set()
export const canPrefetchWordGroups = () => !isAdminActing() && !unavailable.has('start_daily_word_group')
export const wordRpcMissing = error => ['PGRST202', '42883'].includes(error?.code)
export function assertWordUser(user) {
  if (getCurrentUser() !== user) throw new Error('账号已切换，请重新进入学习。')
}

export async function getDailyWordCandidates(date, ids = []) {
  if (isAdminActing() || unavailable.has('get_daily_word_candidates')) return null
  const user = requireCurrentUser(), token = getGrowthToken()
  if (!token) throw new Error('登录已过期，请重新登录。')
  const { data, error } = await database.rpc('get_daily_word_candidates', {
    p_user: user, p_token: token, p_date: date, p_ids: [...new Set(ids)].slice(0, 110)
  })
  assertWordUser(user)
  if (wordRpcMissing(error)) { unavailable.add('get_daily_word_candidates'); return null }
  if (error?.code === '28000') invalidateGrowthSession()
  if (error) throw error
  // Compatibility with previews that mock only the original endpoints.
  return data && Array.isArray(data.words) ? data : null
}

export async function createDailyWordGroup(date, group, ids, questions) {
  // The original optimized endpoint accepts only indices 0–4. Larger plans
  // use the existing session creation path without requiring a SQL upgrade.
  if (group > 4) return null
  if (isAdminActing() || unavailable.has('start_daily_word_group')) return null
  const response = await runGrowthOperation('start_daily_word_group', {
    p_date: date, p_group: group, p_ids: ids, p_questions: questions
  })
  if (wordRpcMissing(response.error)) { unavailable.add('start_daily_word_group'); return null }
  // Roll out the recognition-only client before the optional SQL upgrade too.
  // Old RPC validation runs before any inserts, so the normal fallback is safe.
  const oldTwoPassRule = response.error?.code === '22023' && questions.length > 0
    && questions.every(q => !q.id.startsWith('cloze-'))
    && (response.error.message === 'Both probes are required for each word'
      || (questions.length === 1 && response.error.message === 'Invalid questions'))
  if (oldTwoPassRule) { unavailable.add('start_daily_word_group'); return null }
  if (response.error) throw response.error
  if (!response.data?.session) { unavailable.add('start_daily_word_group'); return null }
  return response.data.session
}
