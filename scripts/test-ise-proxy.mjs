import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { createHandler, parseResult, signedUrl, categoryFor, evaluateIse } = require('../cloudbase/functions/study-ise/handler.cjs')

const config = { ISE_APP_ID: 'fake-app-id', ISE_API_KEY: 'fake-api-key', ISE_API_SECRET: 'fake-api-secret' }
const token = 'a'.repeat(64)
const audio = Buffer.alloc(32000).toString('base64')
const validEvent = (patch = {}) => ({
  action: 'assess', user: 'student_1', token, text: 'Hello world.', language: 'en_us',
  audio, sampleRate: 16000, ...patch
})
async function testHandlerConfigurationAndValidation() {
  let authCalls = 0, evalCalls = 0
  const evaluate = async input => { evalCalls++; return { score: 88, words: [], category: input.category } }
  const unconfigured = createHandler({ config: {}, authenticate: async () => { authCalls++ }, evaluate })
  assert.deepEqual(await unconfigured({ action: 'status' }), { ok: true, configured: false, message: '未配置评分服务' })
  assert.equal((await unconfigured(validEvent())).code, 'NOT_CONFIGURED')
  assert.equal(authCalls, 0)
  assert.equal(evalCalls, 0)

  const handler = createHandler({ config, authenticate: async () => { authCalls++ }, evaluate })
  for (const invalid of [
    { user: 'Bad User' }, { token: 'a'.repeat(63) }, { token: 'g'.repeat(64) }
  ]) {
    assert.equal((await handler(validEvent(invalid))).code, 'UNAUTHORIZED')
  }
  assert.equal(evalCalls, 0)

  const word = await handler(validEvent({ text: 'Apple.' }))
  assert.equal(word.ok, true)
  assert.equal(word.category, 'read_word')
  const sentence = await handler(validEvent({ text: 'I like apples.' }))
  assert.equal(sentence.ok, true)
  assert.equal(sentence.category, 'read_sentence')
  assert.equal(evalCalls, 2)

  const rejected = createHandler({ config, authenticate: async () => { throw Object.assign(new Error('no'), { code: 'UNAUTHORIZED' }) }, evaluate })
  assert.equal((await rejected(validEvent())).code, 'UNAUTHORIZED')
  assert.equal(evalCalls, 2)

  const invalidEvents = [
    { text: '你好' }, { text: '/æ/' }, { text: 'a'.repeat(1001) },
    { text: Array(102).fill('word').join(' ') },
    { audio: Buffer.alloc(19198).toString('base64') },
    { sampleRate: 44100 }, { audio: 'not base64!' }
  ]
  for (const patch of invalidEvents) assert.equal((await handler(validEvent(patch))).ok, false, JSON.stringify(patch))
  assert.equal(evalCalls, 2)
}

function testCategoriesAndSignedUrl() {
  assert.equal(categoryFor('apple'), 'read_word')
  assert.equal(categoryFor("don't"), 'read_word')
  assert.equal(categoryFor('hello!'), 'read_word')
  assert.equal(categoryFor('hello world'), 'read_sentence')
  assert.equal(categoryFor('I like it.'), 'read_sentence')

  const date = 'Tue, 03 Feb 2026 04:05:06 GMT'
  const url = new URL(signedUrl(config.ISE_API_KEY, config.ISE_API_SECRET, date))
  assert.equal(url.protocol, 'wss:')
  assert.equal(url.hostname, 'ise-api.xfyun.cn')
  assert.equal(url.searchParams.get('host'), 'ise-api.xfyun.cn')
  assert.equal(url.searchParams.get('date'), date)
  const signature = createHmac('sha256', config.ISE_API_SECRET)
    .update(`host: ise-api.xfyun.cn\ndate: ${date}\nGET /v2/open-ise HTTP/1.1`).digest('base64')
  const auth = Buffer.from(url.searchParams.get('authorization'), 'base64').toString('utf8')
  assert.equal(auth, `api_key="${config.ISE_API_KEY}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`)
}

function testParseResult() {
  const xml = '<root><read_word total_score="0" is_rejected="false"><rec_paper><word><content>map</content><total_score>95</total_score></word><word><content>apple</content><total_score>65</total_score></word><word><content>cat</content><total_score>40</total_score></word><word><content>missing</content></word><word><content>sil</content><total_score>99</total_score></word></rec_paper></read_word></root>'
  assert.deepEqual(parseResult(xml, 'read_word'), {
    score: 0,
    words: [
      { text: 'map', score: 95, dpMessage: '0' },
      { text: 'apple', score: 65, dpMessage: '0' },
      { text: 'cat', score: 40, dpMessage: '0' },
      { text: 'missing', score: null, dpMessage: '0' }
    ]
  })
  const sentenceXml = '<root><read_sentence total_score="82.26" is_rejected="false"><rec_paper><read_sentence/></rec_paper></read_sentence></root>'
  assert.deepEqual(parseResult(sentenceXml, 'read_sentence'), { score: 82.3, words: [] })

  // The English API documents read_chapter as the overall node for read_sentence.
  const englishSentenceXml = '<xml_result><read_sentence><rec_paper><read_chapter total_score="81.26" is_rejected="false" except_info="0"><sentence total_score="12"><word content="I" total_score="92.16" dp_message="0"/><word content="love" total_score="59.95"/><word content="apples"/></sentence></read_chapter></rec_paper></read_sentence></xml_result>'
  assert.deepEqual(parseResult(englishSentenceXml, 'read_sentence'), {
    score: 81.3,
    words: [{ text: 'I', score: 92.2, dpMessage: '0' }, { text: 'love', score: 60, dpMessage: '0' }, { text: 'apples', score: null, dpMessage: '0' }]
  })
  assert.throws(() => parseResult(englishSentenceXml, 'read_word'), { code: 'NO_SCORE' })
  assert.throws(() => parseResult(englishSentenceXml.replace('is_rejected="false"', 'is_rejected="true"'), 'read_sentence'), { code: 'REJECTED_AUDIO' })
  assert.throws(() => parseResult(englishSentenceXml.replace('except_info="0"', 'except_info="1"'), 'read_sentence'), { code: 'REJECTED_AUDIO' })
  assert.throws(() => parseResult(englishSentenceXml.replace('total_score="81.26"', 'total_score=""'), 'read_sentence'), { code: 'NO_SCORE' })
  assert.throws(() => parseResult(englishSentenceXml.replace('total_score="81.26"', 'total_score="101"'), 'read_sentence'), { code: 'NO_SCORE' })
  assert.equal(parseResult('<root><read_sentence total_score="73"/><read_chapter total_score="81"/></root>', 'read_sentence').score, 73)

  assert.throws(() => parseResult('<!DOCTYPE root [<!ENTITY x "y">]><root/>', 'read_word'), { code: 'INVALID_RESULT' })
  assert.throws(() => parseResult('<root><read_word total_score="20" is_rejected="false"><word><content>x</content></read_word></root>', 'read_word'), { code: 'INVALID_RESULT' })
  assert.throws(() => parseResult('<read_word total_score="20" is_rejected="true"/>', 'read_word'), { code: 'REJECTED_AUDIO' })
  assert.throws(() => parseResult('<read_word total_score="20" except_info="1"/>', 'read_word'), { code: 'REJECTED_AUDIO' })
  assert.throws(() => parseResult('<root><read_word>', 'read_word'), { code: 'INVALID_RESULT' })
  assert.throws(() => parseResult('<root/>', 'read_word'), { code: 'NO_SCORE' })
  assert.throws(() => parseResult('<read_word total_score=""/>', 'read_word'), { code: 'NO_SCORE' })
  // A missing score must never be interpreted as a genuine zero score.
  assert.throws(() => parseResult('<read_word total_score="null"/>', 'read_word'), { code: 'NO_SCORE' })
}

class FakeSocket {
  static frames = []
  static instance
  constructor(url, options) {
    this.url = url
    this.options = options
    this.handlers = {}
    this.readyState = 0
    this.frames = []
    FakeSocket.frames = this.frames
    FakeSocket.instance = this
    queueMicrotask(() => { this.readyState = 1; this.emit('open') })
  }
  on(name, fn) { (this.handlers[name] ||= []).push(fn); return this }
  emit(name, value) { for (const fn of this.handlers[name] || []) fn(value) }
  send(raw) {
    const frame = JSON.parse(raw)
    this.frames.push(frame)
    if (frame.business?.category) this.category = frame.business.category
    if (frame.business?.aus === 4) {
      const resultXml = this.category === 'read_word'
        ? '<read_word total_score="91" is_rejected="false"><word><content>hello</content><total_score>91</total_score></word></read_word>'
        : '<read_sentence total_score="91" is_rejected="false"/>'
      const result = Buffer.from(resultXml).toString('base64')
      setTimeout(() => this.emit('message', Buffer.from(JSON.stringify({ code: 0, sid: 'fake-sid', data: { status: 2, data: result } }))), 0)
    }
  }
  close() { this.readyState = 3; this.emit('close') }
  terminate() { this.close() }
}

async function testEvaluateProtocol() {
  const pcm = Buffer.alloc(32000)
  for (let i = 0; i < pcm.length; i++) pcm[i] = i % 251
  const result = await evaluateIse({ text: 'hello.', pcm, category: 'read_word', config, Socket: FakeSocket })
  assert.deepEqual(result, { score: 91, words: [{ text: 'hello', score: 91, dpMessage: '0' }], category: 'read_word', language: 'en_us', sid: 'fake-sid' })
  const frames = FakeSocket.frames
  assert.equal(frames[0].common.app_id, config.ISE_APP_ID)
  assert.equal(frames[0].business.sub, 'ise')
  assert.equal(frames[0].business.ent, 'en_vip')
  assert.equal(frames[0].business.category, 'read_word')
  assert.equal(frames[0].business.plev, '0')
  assert.equal(frames[0].business.text, '\uFEFF[word]\nhello')
  assert.equal(frames[0].data.status, 0)
  const audioFrames = frames.slice(1, -1)
  assert.equal(audioFrames.length, 7)
  assert.equal(audioFrames[0].business.aus, 1)
  assert(audioFrames.slice(1).every(frame => frame.business.aus === 2))
  assert(audioFrames.every(frame => frame.data.status === 1 && Buffer.from(frame.data.data, 'base64').length <= 5120 && frame.data.data.length <= 26000))
  assert.deepEqual(Buffer.concat(audioFrames.map(frame => Buffer.from(frame.data.data, 'base64'))), pcm, 'All samples and their order must be preserved')
  assert.deepEqual(frames.at(-1), { business: { cmd: 'auw', aus: 4 }, data: { status: 2, data: '' } })

  const sentenceResult = await evaluateIse({ text: 'I like apples.', pcm: Buffer.alloc(32000), category: 'read_sentence', config, Socket: class extends FakeSocket {} })
  assert.equal(sentenceResult.category, 'read_sentence')
  assert.equal(FakeSocket.frames[0].business.text, '\uFEFF[content]\nI like apples.')

  // Short recordings still need a first frame plus the explicit end marker;
  // exact frame boundaries and the 60-second maximum must not lose samples.
  for (const length of [19200, 20480, 20482, 1920000]) {
    const original = Buffer.alloc(length, 37)
    const started = performance.now()
    await evaluateIse({ text: 'hello', pcm: original, category: 'read_word', config, Socket: FakeSocket })
    const sent = FakeSocket.frames.slice(1, -1)
    assert.equal(sent.length, Math.ceil(length / 5120))
    assert.equal(sent[0].business.aus, 1)
    assert(sent.slice(1).every(frame => frame.business.aus === 2))
    assert.deepEqual(Buffer.concat(sent.map(frame => Buffer.from(frame.data.data, 'base64'))), original)
    if (length === 1920000) assert(performance.now() - started < 25000, 'A 60-second clip must not take another 60 seconds to send')
  }

  let sends = 0
  class InterruptedSocket extends FakeSocket {
    send(raw) {
      sends++
      if (sends === 2) queueMicrotask(() => this.emit('error', new Error('disconnected')))
      super.send(raw)
    }
  }
  await assert.rejects(evaluateIse({ text: 'hello', pcm: Buffer.alloc(320000), category: 'read_word', config, Socket: InterruptedSocket }), { code: 'ISE_CONNECTION' })
  const stoppedAt = sends
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(sends, stoppedAt, 'A failed request must cancel pending audio sends')
}

await testHandlerConfigurationAndValidation()
testCategoriesAndSignedUrl()
testParseResult()
await testEvaluateProtocol()
console.log('ISE proxy unit checks passed')
