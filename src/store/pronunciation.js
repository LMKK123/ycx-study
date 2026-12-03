import { requireCurrentUser, getCurrentUser, getGrowthToken } from '../lib/auth'
import { getGrowth, updateGrowth } from './growth'
import { toStudyKey } from '../utils/date'

const endpoint = `https://${import.meta.env.VITE_CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/functions/study-ise`
export async function callPronunciationService(payload, signal) {
  const user = requireCurrentUser(), token = getGrowthToken()
  if (!token) throw new Error('登录已过期，请重新登录后使用评分')
  const response = await fetch(endpoint, {
    method: 'POST', signal: signal || AbortSignal.timeout(100000),
    headers: { Authorization: `Bearer ${import.meta.env.VITE_CLOUDBASE_PUBLISHABLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, user, token })
  })
  const body = await response.json()
  if (getCurrentUser() !== user) throw new Error('账号已切换，请重新进入学习')
  if (!response.ok || !body.ok) throw Object.assign(new Error(body.message || '评分服务暂不可用，请稍后重试'), { code: body.code })
  return body
}
export async function assessPronunciation(payload, item, segment, signal) {
  const user = requireCurrentUser()
  const result = await callPronunciationService({ action: 'assess', ...payload, text: segment.word || segment.spokenText || segment.text, language: 'en_us' }, signal)
  if (!Number.isFinite(result.score) || result.score < 0 || result.score > 100) throw new Error('评分服务未返回有效分数，请重试')
  if (getCurrentUser() !== user) throw new Error('账号已切换，评分未保存')
  const record = {
    id: crypto.randomUUID(), user, date: toStudyKey(), at: new Date().toISOString(),
    itemId: item.id || '', setId: item.setId || '', source: item.itemType || 'question',
    text: segment.word || segment.spokenText || segment.text, label: segment.label, category: result.category,
    score: result.score, words: result.words || [], sid: result.sid || ''
  }
  return { record, save: () => savePronunciationRecord(record) }
}
export async function savePronunciationRecord(record) {
  if (requireCurrentUser() !== record.user) throw new Error('账号已切换，评分未保存')
  await updateGrowth(state => {
    const day = state.days[record.date] ||= {}
    const records = day.pronunciationRecords ||= {}
    records[record.id] = record
  }, { commit: (_before, _next, _result, changes) => ({ name: 'save_study_growth_changes', args: { p_changes: changes } }) })
  return record
}
export async function getPronunciationRecords() {
  const user = requireCurrentUser(), state = await getGrowth()
  if (getCurrentUser() !== user) throw new Error('账号已切换，请重新打开评分记录')
  return Object.values(state.days || {}).flatMap(day => Object.values(day.pronunciationRecords || {}))
    .filter(row => row.user === user && typeof row.score === 'number' && Number.isFinite(row.score))
    .sort((a, b) => b.at.localeCompare(a.at))
}
