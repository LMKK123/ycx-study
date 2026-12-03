const { createHmac } = require('node:crypto')
const { XMLParser, XMLValidator } = require('fast-xml-parser')
const WebSocket = require('ws')

// Audio is already complete when the HTTP request arrives. Send four standard
// 1280-byte frames per packet, below ISE's 19200-byte limit, to avoid 1x replay.
// Keep the 40ms cadence and all samples. Live word/sentence comparisons retain
// their baseline scores at this size; the maximum packet size changed a score.
const AUDIO_FRAME_BYTES = 5120
const AUDIO_FRAME_INTERVAL_MS = 40

const fail = (code, message) => Object.assign(new Error(message), { code })
const categoryFor = text => /^[a-z]+(?:['’-][a-z]+)*[.!?]?$/i.test(text) ? 'read_word' : 'read_sentence'
function signedUrl(apiKey, apiSecret, date = new Date().toUTCString()) {
  const host = 'ise-api.xfyun.cn'
  const signature = createHmac('sha256', apiSecret).update(`host: ${host}\ndate: ${date}\nGET /v2/open-ise HTTP/1.1`).digest('base64')
  const authorization = Buffer.from(`api_key="${apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`).toString('base64')
  return `wss://${host}/v2/open-ise?${new URLSearchParams({ authorization, date, host })}`
}
function parseResult(xml, category) {
  if (typeof xml !== 'string' || xml.length > 2000000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw fail('INVALID_RESULT', '评分结果格式无效，请重试')
  if (XMLValidator.validate(xml) !== true) throw fail('INVALID_RESULT', '评分结果格式无效，请重试')
  const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', processEntities: false }).parse(xml)
  let assessment, sentenceChapter
  const words = []
  const walk = (node, key) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(value => walk(value, key)); return }
    if (key === category && node.total_score !== undefined && !assessment) assessment = node
    // English read_sentence results use read_chapter for the overall score.
    // Keep the requested-category node preferred for older result formats.
    if (category === 'read_sentence' && key === 'read_chapter' && node.total_score !== undefined && !sentenceChapter) sentenceChapter = node
    if (key === 'word' && node.content && !['sil', 'silv', 'fil', 'sp'].includes(node.content)) {
      const raw = node.total_score
      const score = raw == null || raw === '' ? null : Number(raw)
      words.push({ text: String(node.content), score: Number.isFinite(score) && score >= 0 && score <= 100 ? score : null, dpMessage: String(node.dp_message ?? node.dp_msg ?? '0') })
    }
    Object.entries(node).forEach(([childKey, value]) => walk(value, childKey))
  }
  walk(parsed, '')
  assessment ||= sentenceChapter
  if (!assessment || assessment.total_score === '') throw fail('NO_SCORE', '评分服务没有返回分数，请重新录音')
  if (String(assessment.is_rejected) === 'true' || (assessment.except_info != null && String(assessment.except_info) !== '0')) throw fail('REJECTED_AUDIO', '本次录音未通过评测，请确认读出指定内容后重试')
  const score = Number(assessment.total_score)
  if (!Number.isFinite(score) || score < 0 || score > 100) throw fail('NO_SCORE', '评分服务没有返回有效分数，请重试')
  return { score: Math.round(score * 10) / 10, words: words.map(word => ({ ...word, score: word.score == null ? null : Math.round(word.score * 10) / 10 })) }
}
function evaluateIse({ text, pcm, category, config, Socket = WebSocket }) {
  return new Promise((resolve, reject) => {
    const socket = new Socket(signedUrl(config.ISE_API_KEY, config.ISE_API_SECRET), { handshakeTimeout: 12000, maxPayload: 3000000 })
    let settled = false, sendTimer, sid = ''
    const timer = setTimeout(() => finish(fail('ISE_TIMEOUT', '评分超时，请稍后重新录音')), 85000)
    const finish = (error, value) => {
      if (settled) return
      settled = true; clearTimeout(timer); clearTimeout(sendTimer)
      if (socket.readyState === 1) socket.close(1000)
      else if (socket.readyState === 0) socket.terminate()
      error ? reject(error) : resolve(value)
    }
    socket.on('error', () => finish(fail('ISE_CONNECTION', '无法连接讯飞评分服务，请稍后重试')))
    socket.on('close', () => { if (!settled) finish(fail('ISE_INCOMPLETE', '评分连接中断，未获得分数，请重试')) })
    socket.on('message', bytes => {
      try {
        const message = JSON.parse(bytes.toString())
        if (message.code !== 0) return finish(fail('ISE_ERROR', `讯飞评测未完成（${Number(message.code) || '未知错误'}），请检查服务配置或重试`))
        sid = String(message.sid || sid)
        if (message.data?.status === 2) {
          if (!message.data.data) throw fail('NO_SCORE', '讯飞未返回评测结果，请重试')
          const result = parseResult(Buffer.from(message.data.data, 'base64').toString('utf8'), category)
          finish(null, { ...result, category, language: 'en_us', sid })
        }
      } catch (error) { finish(error.code ? error : fail('INVALID_RESULT', '讯飞评分结果无法解析，请重试')) }
    })
    socket.on('open', () => {
      const content = category === 'read_word' ? text.replace(/[.!?]$/, '') : text
      socket.send(JSON.stringify({ common: { app_id: config.ISE_APP_ID }, business: {
        sub: 'ise', ent: 'en_vip', category, cmd: 'ssb', tte: 'utf-8',
        text: '\uFEFF' + (category === 'read_word' ? '[word]\n' : '[content]\n') + content,
        ttp_skip: true, aue: 'raw', auf: 'audio/L16;rate=16000', rstcd: 'utf8',
        rst: 'entirety', ise_unite: '1', extra_ability: 'multi_dimension', plev: '0'
      }, data: { status: 0 } }))
      let offset = 0
      const sendAudio = () => {
        if (settled || socket.readyState !== 1) return
        try {
          const chunk = pcm.subarray(offset, offset + AUDIO_FRAME_BYTES)
          socket.send(JSON.stringify({ business: { cmd: 'auw', aus: offset === 0 ? 1 : 2 }, data: { status: 1, data: chunk.toString('base64') } }))
          offset += chunk.length
          if (offset === pcm.length) {
            socket.send(JSON.stringify({ business: { cmd: 'auw', aus: 4 }, data: { status: 2, data: '' } }))
            return
          }
          sendTimer = setTimeout(sendAudio, AUDIO_FRAME_INTERVAL_MS)
        } catch { finish(fail('ISE_CONNECTION', '音频发送中断，请重试')) }
      }
      sendAudio()
    })
  })
}
function createHandler({ config, authenticate, evaluate = evaluateIse }) {
  return async event => {
    try {
      const configured = ['ISE_APP_ID', 'ISE_API_KEY', 'ISE_API_SECRET'].every(key => !!config[key]?.trim())
      if (event.action === 'status') return { ok: true, configured, message: configured ? '评分服务已就绪' : '未配置评分服务' }
      if (!configured) return { ok: false, code: 'NOT_CONFIGURED', message: '未配置评分服务' }
      if (event.action !== 'assess') throw fail('INVALID_ACTION', '不支持的评分操作')
      if (!/^[a-z0-9_-]{1,32}$/.test(event.user || '') || !/^[0-9a-f]{64}$/.test(event.token || '')) throw fail('UNAUTHORIZED', '请重新登录后使用评分')
      await authenticate(event.user, event.token)
      const text = String(event.text || '').trim()
      if (event.language !== 'en_us' || !/^[A-Za-z][A-Za-z\s.,!?;:'’"\-]*$/.test(text) || text.length > 1000 || text.split(/\s+/).length > 100) throw fail('INVALID_TEXT', '请使用不超过 100 个英文单词的跟读内容，音标请指定对应单词')
      if (event.sampleRate !== 16000 || typeof event.audio !== 'string' || event.audio.length > 2560000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(event.audio)) throw fail('INVALID_AUDIO', '录音格式无效，需要 16kHz 单声道 PCM')
      const pcm = Buffer.from(event.audio, 'base64')
      if (pcm.length % 2 || pcm.length < 19200 || pcm.length > 1920000) throw fail('INVALID_AUDIO', '请录制 0.6 至 60 秒的音频')
      const result = await evaluate({ text, pcm, category: categoryFor(text), config })
      return { ok: true, ...result }
    } catch (error) { return { ok: false, code: error.code || 'ISE_UNAVAILABLE', message: error.code ? error.message : '评分服务暂不可用，请稍后重试' } }
  }
}
module.exports = { createHandler, evaluateIse, parseResult, signedUrl, categoryFor }
