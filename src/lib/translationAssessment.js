import { getCurrentUser, requireCurrentUser, getGrowthToken } from './auth.js'
import { translationUnits, TRANSLATION_PREFIX, vocabularyKey } from './translation.js'

export async function assessTranslation(question, answer, signal) {
  const user = requireCurrentUser(), token = getGrowthToken()
  if (!token) throw new Error('登录已过期，请重新登录后评分')
  const response = await fetch(`https://${import.meta.env.VITE_CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/functions/study-translation`, {
    method: 'POST', signal: signal || AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${import.meta.env.VITE_CLOUDBASE_PUBLISHABLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ user, token, question: { stem: question.stem, translation: question.translation }, answer })
  })
  const body = await response.json()
  if (getCurrentUser() !== user) throw new Error('账号已切换，请重新进入练习')
  if (!response.ok || !body.ok) throw new Error(body.message || '翻译评分暂不可用，请重试')
  const units = translationUnits(question), result = body.result
  if (!result || result.units?.length !== units.length || result.units.some((unit, i) => unit.id !== units[i].id || typeof unit.matched !== 'boolean')) throw new Error('评分结果不完整，请重试')
  result.missingWords = [...new Map(units.filter((_, i) => !result.units[i].matched).flatMap(unit => unit.words).map(word => [word.id || vocabularyKey(word.spelling), word])).values()]
  return TRANSLATION_PREFIX + JSON.stringify(result)
}

