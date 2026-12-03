import { systemOneRequest, translationResult } from './core.mjs'

export function createHandler({ config, authenticate, fetchImpl = fetch }) {
  return async event => {
    try {
      if (!/^[a-z0-9_-]{1,32}$/.test(event.user || '') || !/^[0-9a-f]{64}$/.test(event.token || '')) throw new Error('请重新登录后使用翻译评分')
      await authenticate(event.user, event.token)
      if (!config.SILICONFLOW_API_KEY?.trim()) throw new Error('未配置硅基流动翻译评分服务')
      const model = config.SILICONFLOW_SYSTEMONE_MODEL || 'Kev-4b'
      const question = event.question
      if (typeof question?.stem !== 'string' || question.stem.length > 2000) throw new Error('翻译原句无效')
      const request = systemOneRequest(question, event.answer, model)
      const response = await fetchImpl('https://api.siliconflow.cn/v1/systemone', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${config.SILICONFLOW_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(request)
      })
      if (!response.ok) throw new Error(`硅基流动评分暂不可用（${response.status}），请重试`)
      const result = translationResult(question, event.answer, await response.json())
      return { ok: true, result }
    } catch (error) { return { ok: false, message: error.name === 'TimeoutError' ? '翻译评分超时，请重试' : error.message || '翻译评分暂不可用，请重试' } }
  }
}
