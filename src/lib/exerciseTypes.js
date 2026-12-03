import { parseTranslation } from './translation.js'
// Public authoring model. Keep storage compatibility inside this file only.
export const EXERCISE_TYPES = {
  translation: { label: '句子翻译', instruction: '把这句话翻译成中文。表达出所有关键词的意思，再检查句子大意。' },
  choice: { label: '选择题', instruction: '选择正确的答案。' },
  sentence_order: { label: '句子排序', instruction: '点击单词块，组成完整的句子。' },
  preposition_match: { label: '左右互选', instruction: '点击左侧内容，再选择右侧选项。' },
  phrase_meaning: { label: '短语释义', instruction: '选择短语的正确含义。' },
  fill: { label: '填空题', instruction: '填写正确的答案。' },
  recording: { label: '录音题', instruction: '听老师示范后，点击录音，录完可试听或重新录制，再点击下一个。' }
}

export function normalizeExerciseType(value, fallback = 'choice') {
  const aliases = { 选择: 'choice', 选择题: 'choice', 单选: 'choice', 排序: 'sentence_order', 句子排序: 'sentence_order', 配对: 'preposition_match', 左右互选: 'preposition_match', 介词搭配: 'preposition_match', 短语: 'phrase_meaning', 短语释义: 'phrase_meaning', 填空: 'fill', 填空题: 'fill' }
  if (['翻译', '翻译题', '句子翻译'].includes(value)) return 'translation'
  if (['录音', '录音题', '音标跟读'].includes(value)) return 'recording'
  return aliases[value] || (EXERCISE_TYPES[value] ? value : fallback)
}

export const isTextExercise = q => ['fill', 'sentence_order', 'preposition_match', 'recording', 'translation'].includes(q?.questionType)
export const isChoiceExercise = q => ['choice', 'phrase_meaning'].includes(q?.questionType)
export const normalizeExerciseText = value => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')

// Repeated right-hand text represents one reusable option, including in old drafts.
export function isExerciseMatchCorrect(q, left, right) {
  return Number.isInteger(right) && right >= 0 && right < (q.pairs?.length || 0)
    && q.pairs[left]?.right === q.pairs[right].right
}

export function exerciseCorrectText(q) {
  if (q.questionType === 'translation') return q.translation?.reference || ''
  if (q.questionType === 'recording') return '录音提交后完成，发音由老师回听确认。'
  if (q.questionType === 'sentence_order') return (q.answerTokens || []).join(' ')
  if (q.questionType === 'preposition_match') return (q.pairs || []).map(p => `${p.left} → ${p.right}`).join('；')
  if (q.questionType === 'fill') return String(q.textAnswer || '').split('|').join(' 或 ')
  return q.options?.[q.correctIndex] || ''
}

export function evaluateExerciseAnswer(q, answer) {
  if (q.questionType === 'translation') {
    const result = parseTranslation(answer)
    if (!result) throw new Error('翻译尚未完成 AI 评分，请重试')
    return { correct: result.passed, text: answer }
  }
  // Completion only; this is not automated pronunciation grading.
  if (q.questionType === 'recording') {
    const recording = parseExerciseRecording(answer)
    return { correct: !!recording, text: recording ? String(answer) : '' }
  }
  if (q.questionType === 'sentence_order') {
    const indices = Array.isArray(answer) ? answer : []
    const tokens = indices.map(i => q.tokens?.[i])
    const complete = indices.length === q.tokens?.length && new Set(indices).size === indices.length && indices.every(i => Number.isInteger(i) && i >= 0 && i < q.tokens.length)
    return { correct: complete && tokens.length === q.answerTokens.length && tokens.every((t, i) => normalizeExerciseText(t) === normalizeExerciseText(q.answerTokens[i])), text: tokens.filter(t => t != null).join(' ') }
  }
  if (q.questionType === 'preposition_match') {
    const indices = Array.isArray(answer) ? answer : []
    const complete = indices.length === q.pairs?.length && Array.from(indices).every(i => Number.isInteger(i) && i >= 0 && i < q.pairs.length)
    return { correct: complete && indices.every((right, left) => isExerciseMatchCorrect(q, left, right)), text: q.pairs.map((p, i) => `${p.left} → ${q.pairs[indices[i]]?.right || '未配对'}`).join('；') }
  }
  if (q.questionType === 'fill') return { correct: String(q.textAnswer || '').split('|').map(normalizeExerciseText).includes(normalizeExerciseText(answer)), text: String(answer ?? '').trim() }
  return { correct: Number.isInteger(answer) && answer >= 0 && answer < (q.options?.length || 0) && answer === q.correctIndex, text: '' }
}

// Existing databases constrain question_type to choice/fill. A versioned payload
// in text_answer allows rich content on both backends without a schema upgrade.
const CONTENT_PREFIX = '@exercise-content/v1:'
import { hasReadAloudMetadata } from './readAloudConfig.js'
export function encodeExerciseContent(q) {
  const rich = ['sentence_order', 'preposition_match', 'phrase_meaning', 'recording', 'translation'].includes(q.questionType)
  const metadata = hasReadAloudMetadata(q)
  const payload = { version: 1, type: q.questionType, tokens: q.tokens, answerTokens: q.answerTokens, pairs: q.pairs, context: q.context || '' }
  if (q.questionType === 'translation') payload.translation = q.translation
  if (q.questionType === 'fill' && metadata) payload.textAnswer = q.textAnswer || ''
  if (metadata) {
    if (q.readAloud !== undefined) payload.readAloud = q.readAloud
    if (q.autoPlay !== undefined) payload.autoPlay = q.autoPlay
    if (q.instruction !== undefined) payload.instruction = q.instruction
    if (q.pronunciationWord !== undefined) payload.pronunciationWord = q.pronunciationWord
  }
  return {
    question_type: isTextExercise(q) ? 'fill' : 'choice',
    options: isChoiceExercise(q) ? q.options : [],
    correct_option: isChoiceExercise(q) ? q.correctIndex : null,
    text_answer: rich || metadata ? CONTENT_PREFIX + JSON.stringify(payload) : q.textAnswer || null
  }
}

export function decodeExerciseContent(row) {
  const base = { questionType: row.question_type === 'fill' ? 'fill' : 'choice', options: Array.isArray(row.options) ? row.options : [], correctIndex: row.correct_option, textAnswer: row.text_answer || '' }
  if (!String(row.text_answer || '').startsWith(CONTENT_PREFIX)) return base
  let content
  try { content = JSON.parse(row.text_answer.slice(CONTENT_PREFIX.length)) }
  catch { throw new Error('题目内容损坏，请在题库中重新导入。') }
  if (content.version !== 1 || !['choice', 'fill', 'sentence_order', 'preposition_match', 'phrase_meaning', 'recording', 'translation'].includes(content.type)) throw new Error('题目格式版本不支持，请更新应用。')
  return { ...base, questionType: content.type, ...(content.translation ? { translation: content.translation } : {}), tokens: content.tokens || [], answerTokens: content.answerTokens || [], pairs: content.pairs || [], context: content.context || '', textAnswer: content.type === 'fill' ? (content.textAnswer || base.textAnswer || '') : '', ...Object.fromEntries(['readAloud','autoPlay','instruction','pronunciationWord'].filter(key => content[key] !== undefined).map(key => [key, content[key]])) }
}

export const RECORDING_PREFIX = '@exercise-recording/v1:'
export function parseExerciseRecording(value) {
  if (typeof value !== 'string' || !value.startsWith(RECORDING_PREFIX)) return null
  try {
    const data = JSON.parse(value.slice(RECORDING_PREFIX.length))
    const url = new URL(data.url)
    if (url.protocol !== 'https:' || !Number.isFinite(data.duration) || data.duration <= 0 || data.duration > 180) return null
    return { url: url.href, duration: data.duration }
  } catch { return null }
}

export function exerciseModuleProgress(questions) {
  const modules = new Map()
  // Retries are observations of the same question, not additional questions.
  for (const q of questions) {
    const key = q.setId || 'default'
    if (!modules.has(key)) modules.set(key, { id: key, name: q.setName || '练习模块', questions: new Map() })
    modules.get(key).questions.set(q.id, q)
  }
  return [...modules.values()].map(m => ({ id: m.id, name: m.name, total: m.questions.size, completed: [...m.questions.values()].filter(q => q.exerciseProgress?.passed).length }))
}
