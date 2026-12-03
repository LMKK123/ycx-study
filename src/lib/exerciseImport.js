import { translationUnits } from './translation.js'
import { normalizeExerciseType, isChoiceExercise } from './exerciseTypes.js'
import { readAloudMetadataErrors } from './readAloudConfig.js'

export const EXERCISE_IMPORT_EXAMPLE = `【题目】She ___ to school every day.
【A】go
【B】goes
【C】going
【D】gone
【答案】B
【解析】主语 She 是第三人称单数，一般现在时动词用 goes。

【题目】下列哪个数是质数？
【A】9
【B】15
【C】17
【D】21
【答案】C
【解析】17 只有 1 和 17 两个正因数。

【题目】Yesterday he ___ very tired.
【类型】填空
【答案】became
【解析】become 的过去式是 became。`

export const STUDY_WORD_IMPORT_EXAMPLE = `become -> became | 变成、成为
go -> went | 去
see -> saw | 看见
take -> took | 拿、带
have -> had | 有`

export const DAILY_EXERCISE_PACKAGE_KIND = 'daily-exercise-package'

export const EXERCISE_TYPE_EXAMPLES = {
  recording: `【题目】请跟读音标 /æ/，再读出 apple。
【类型】录音题
【解析】先听老师示范，再录下自己的发音。`,
  choice: `【题目】She ___ to school every day.
【类型】选择题
【A】go
【B】goes
【C】going
【答案】B
【解析】主语 She 是第三人称单数，一般现在时用 goes。`,
  sentence_order: `【题目】我超爱跟朋友去电影院。
【类型】句子排序
【词块】I | love | going | to | the | movies | with | friends.
【答案】I | love | going | to | the | movies | with | friends.
【解析】love doing 表示喜欢做某事；with friends 表示和朋友一起。`,
  preposition_match: `【题目】把句子与正确的介词搭配连起来。
【类型】介词搭配
【配对】I'm afraid -> of swimming.
【配对】I'm great -> at speaking English.
【配对】I'm excited -> about singing karaoke.
【解析】be afraid of，be great at，be excited about。`,
  phrase_meaning: `【题目】with friends
【类型】短语释义
【语境】I love going to the movies with friends.
【A】在家
【B】跟朋友一起
【C】独自一人
【答案】B
【解析】with friends 的意思是“跟朋友一起”。`,
  fill: `【题目】Yesterday he ___ very tired.
【类型】填空
【答案】became
【解析】become 的过去式是 became。`
}

export function parseExerciseInput(text) {
  const input = String(text || '').replace(/^\uFEFF/, '').trim()
  if (!input) return []
  if (!/^[\[{]/.test(input)) return parsePastedExercises(input)
  try {
    const data = JSON.parse(input)
    if (!Array.isArray(data) && data.version !== 1) throw new Error('JSON version 必须是 1')
    const rows = Array.isArray(data) ? data : data.questions
    if (!Array.isArray(rows) || !rows.length) throw new Error('questions 必须是非空数组')
    return rows.map((q, index) => ({ ...q, sourceRow: index + 1, questionType: q.type || q.questionType, rawAnswer: q.answer ?? q.rawAnswer,
      options: (q.options || []).map((text, i) => typeof text === 'string' ? { letter: String.fromCharCode(65 + i), text } : text) }))
  } catch (error) { return [{ stem: '', sourceRow: 1, parseError: `JSON 格式错误：${error.message}` }] }
}

export function parseStudyWordPairs(text) {
  return String(text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((rawLine, index) => ({ rawLine: rawLine.trim(), sourceRow: index + 1 }))
    .filter((row) => row.rawLine)
    .map(({ rawLine, sourceRow }) => {
      const line = rawLine.replace(/^(?:\d+)[.、)）]\s*/, '').trim()
      const pipeIndex = line.search(/[|｜]/)
      const englishPart = pipeIndex >= 0 ? line.slice(0, pipeIndex).trim() : line
      const chinese = pipeIndex >= 0 ? line.slice(pipeIndex + 1).trim() : ''
      const arrowMatch = englishPart.match(/^(.*?)\s*(?:->|→|⇒|➜)\s*(.*?)$/)
      const left = arrowMatch?.[1]?.trim() || ''
      const right = arrowMatch?.[2]?.trim() || ''
      const errors = []

      if (!arrowMatch || !left || !right) errors.push('英文变化之间请使用 -> 或 →')
      if (pipeIndex < 0) errors.push('英文后面请用 | 分隔中文释义')
      else if (!chinese) errors.push('缺少中文释义')

      return {
        sourceRow,
        left,
        right,
        chinese,
        errors,
        valid: errors.length === 0
      }
    })
}

function validateStudyCardItem(item, sourceRow) {
  const caption = String(item?.caption || '').trim()
  const wordPairs = (Array.isArray(item?.wordPairs) ? item.wordPairs : []).map((pair) => ({
    ...pair,
    left: String(pair?.left || '').trim(),
    right: String(pair?.right || '').trim(),
    chinese: String(pair?.chinese || '').trim()
  }))
  const errors = []
  if (item?.caption != null && typeof item.caption !== 'string') errors.push('学习提示 caption 必须是文字')
  if (!caption && !wordPairs.length) errors.push('预学卡至少需要学习提示或 1 组单词变化')
  if (item?.wordPairs != null && !Array.isArray(item.wordPairs)) errors.push('wordPairs 必须是数组')
  if (wordPairs.length > 5) errors.push('一张预学卡最多 5 组单词变化')
  if (wordPairs.some((pair) => !pair.left || !pair.right || !pair.chinese)) errors.push('每组单词变化都要填写原形、变化形式和中文释义')
  if (Array.isArray(item?.wordPairs) && item.wordPairs.some(pair => !pair || ['left', 'right', 'chinese'].some(key => typeof pair[key] !== 'string'))) errors.push('单词变化的每个字段都必须是文字')
  errors.push(...readAloudMetadataErrors(item))
  ;(Array.isArray(item?.wordPairs) ? item.wordPairs : []).forEach((pair, index) => errors.push(...readAloudMetadataErrors(pair, `wordPairs[${index}]`)))
  return { ...item, type: 'study_card', itemType: 'study_card', sourceRow, caption, wordPairs, errors, valid: errors.length === 0 }
}

/**
 * Parse the combined file produced by a web AI model. Items stay ordered so a
 * study card can be linked to the next question during import.
 */
export function parseDailyExercisePackage(text) {
  const input = String(text || '').replace(/^\uFEFF/, '').trim()
  if (!input) return { valid: false, title: '', description: '', items: [], questions: [], studyCards: [], errors: ['文件内容为空'] }
  let data
  try { data = JSON.parse(input) }
  catch (error) { return { valid: false, title: '', description: '', items: [], questions: [], studyCards: [], errors: [`JSON 格式错误：${error.message}`] } }
  return validateDailyExercisePackage(data)
}

export function validateDailyExercisePackage(data) {
  const errors = []
  if (!data || Array.isArray(data) || typeof data !== 'object') errors.push('文件根内容必须是对象')
  if (data?.version !== 1) errors.push('version 必须是 1')
  if (data?.kind !== DAILY_EXERCISE_PACKAGE_KIND) errors.push(`kind 必须是 ${DAILY_EXERCISE_PACKAGE_KIND}`)
  const title = String(data?.title || '').trim()
  const description = String(data?.description || '').trim()
  if (typeof data?.title !== 'string') errors.push('模块标题 title 必须是文字')
  if (data?.description != null && typeof data.description !== 'string') errors.push('学习目标 description 必须是文字')
  if (!title) errors.push('缺少模块标题 title')
  if (title.length > 80) errors.push('模块标题不能超过 80 个字符')
  const rawItems = Array.isArray(data?.items) ? data.items : []
  if (!rawItems.length) errors.push('items 必须是非空数组')
  if (rawItems.length > 200) return { valid: false, title, description, items: [], questions: [], studyCards: [], errors: [...errors, '一个练习包最多支持 200 项内容，请拆分文件'] }

  const items = rawItems.map((item, index) => {
    const sourceRow = index + 1
    const itemType = item?.type === 'study_card' ? 'study_card' : 'question'
    if (itemType === 'study_card') return validateStudyCardItem(item, sourceRow)
    const fieldErrors = []
    if (!item || Array.isArray(item) || typeof item !== 'object') fieldErrors.push('每一项必须是题目或预学卡对象')
    const type = item?.type || item?.questionType
    if (!['choice', 'fill', 'sentence_order', 'preposition_match', 'phrase_meaning', 'recording', 'translation'].includes(type)) fieldErrors.push('缺少或不支持的题型 type')
    for (const key of ['stem', 'context', 'explanation', 'answer']) {
      if (item?.[key] != null && typeof item[key] !== 'string') fieldErrors.push(`${key} 必须是文字`)
    }
    fieldErrors.push(...readAloudMetadataErrors(item))
    for (const key of ['stem', 'context', 'explanation', 'answer']) if (typeof item?.[key] === 'string' && item[key].length > (key === 'stem' ? 2000 : 4000)) fieldErrors.push(`${key} 过长`)
    for (const key of ['options', 'tokens', 'answerTokens', 'pairs']) {
      if (item?.[key] != null && !Array.isArray(item[key])) fieldErrors.push(`${key} 必须是数组`)
    }
    for (const key of ['options', 'tokens', 'answerTokens']) {
      if (Array.isArray(item?.[key]) && item[key].some(value => typeof value !== 'string')) fieldErrors.push(`${key} 的每一项必须是文字`)
    }
    if (Array.isArray(item?.pairs) && item.pairs.some(pair => !pair || typeof pair.left !== 'string' || typeof pair.right !== 'string')) fieldErrors.push('配对内容必须是含有 left、right 文字的对象')
    const [question] = validateExerciseRows([{
      ...item,
      sourceRow,
      questionType: type,
      rawAnswer: item?.answer ?? item?.rawAnswer,
      options: (Array.isArray(item?.options) ? item.options : []).map((option, optionIndex) => typeof option === 'string'
        ? { letter: String.fromCharCode(65 + optionIndex), text: option }
        : option)
    }])
    question.errors.push(...fieldErrors)
    return { ...question, itemType: 'question', valid: question.errors.length === 0 }
  })

  const questions = items.filter((item) => item.itemType === 'question')
  const studyCards = items.filter((item) => item.itemType === 'study_card')
  if (!questions.length) errors.push('至少需要 1 道题目')
  const stems = new Set()
  questions.forEach((question) => {
    if (stems.has(question.stem)) {
      question.errors.push('题目重复')
      question.valid = false
    }
    if (question.stem) stems.add(question.stem)
  })
  items.forEach((item, index) => {
    if (item.itemType === 'study_card' && !items.slice(index + 1).some((next) => next.itemType === 'question')) {
      item.errors.push('预学卡后面必须有一道题目')
      item.valid = false
    }
  })
  const invalidItems = items.filter((item) => !item.valid)
  invalidItems.forEach((item) => errors.push(`第 ${item.sourceRow} 项：${item.errors.join('；')}`))
  return {
    version: data?.version,
    kind: data?.kind,
    title,
    description,
    items,
    questions,
    studyCards,
    errors,
    valid: errors.length === 0
  }
}

const QUESTION_LINE = /^(?:(?:\d+)[.、]\s*)?(?:【\s*)?题目(?:\s*】)?\s*[：:]?\s*(.*)$/i
const TYPE_LINE = /^(?:【\s*)?(?:类型|题型)(?:\s*】)?\s*[：:]?\s*(.*)$/i
const OPTION_LINE = /^(?:【\s*([A-E])\s*】|([A-E])[.、)）:：])\s*(.*)$/i
const ANSWER_LINE = /^(?:【\s*)?答案(?:\s*】)?\s*[：:]?\s*(.+)$/i
const EXPLANATION_LINE = /^(?:【\s*)?解析(?:\s*】)?\s*[：:]?\s*(.*)$/i

function newQuestion(sourceRow) {
  return {
    sourceRow,
    stem: '',
    questionType: '',
    options: [],
    rawAnswer: '',
    textAnswer: '',
    correctLetter: '',
    correctIndex: -1,
    explanation: ''
  }
}

function appendText(current, text) {
  const value = String(text || '').trim()
  if (!value) return current
  return current ? `${current}\n${value}` : value
}

export function parsePastedExercises(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)
  const rows = []
  let current = null
  let section = null

  const commit = () => {
    if (!current) return
    current.questionType = normalizeExerciseType(current.questionType, current.questionType || (current.options.length ? 'choice' : 'fill'))
    if (current.questionType === 'fill' || current.questionType === 'sentence_order') {
      current.textAnswer = String(current.rawAnswer || '').trim()
      current.correctLetter = ''
      current.correctIndex = null
    } else {
      current.correctLetter = String(current.rawAnswer || current.correctLetter || '').trim().replace(/[。；;]\s*$/, '').toUpperCase()
      current.correctIndex = current.correctLetter
        ? current.correctLetter.charCodeAt(0) - 65
        : -1
    }
    rows.push(current)
    current = null
    section = null
  }

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim()
    if (!line) return

    const questionMatch = line.match(QUESTION_LINE)
    if (questionMatch) {
      commit()
      current = newQuestion(index + 1)
      current.stem = questionMatch[1].trim()
      section = 'stem'
      return
    }

    if (!current) {
      current = newQuestion(index + 1)
      current.stem = line.replace(/^(?:\d+)[.、]\s*/, '')
      section = 'stem'
      return
    }

    const typeMatch = line.match(TYPE_LINE)
    if (typeMatch) {
      current.questionType = typeMatch[1].trim()
      section = 'type'
      return
    }

    const contentMatch = line.match(/^【(词块|配对|语境)】\s*(.*)$/)
    if (contentMatch) {
      const [, field, value] = contentMatch
      if (field === '词块') current.tokens = value.split(/[|｜]/).map(s => s.trim())
      if (field === '语境') current.context = value.trim()
      if (field === '配对') {
        const parts = value.split(/\s*(?:->|→)\s*/)
        current.pairs = [...(current.pairs || []), { left: parts[0]?.trim() || '', right: parts.length === 2 ? parts[1].trim() : '' }]
      }
      section = field
      return
    }

    const optionMatch = line.match(OPTION_LINE)
    if (optionMatch) {
      const letter = (optionMatch[1] || optionMatch[2]).toUpperCase()
      current.options.push({ letter, text: optionMatch[3].trim() })
      section = 'option'
      return
    }

    const answerMatch = line.match(ANSWER_LINE)
    if (answerMatch) {
      current.rawAnswer = answerMatch[1].trim()
      section = 'answer'
      return
    }

    const explanationMatch = line.match(EXPLANATION_LINE)
    if (explanationMatch) {
      current.explanation = explanationMatch[1].trim()
      section = 'explanation'
      return
    }

    if (section === 'option' && current.options.length) {
      const last = current.options[current.options.length - 1]
      last.text = appendText(last.text, line)
    } else if (section === 'explanation') {
      current.explanation = appendText(current.explanation, line)
    } else if (section !== 'answer') {
      current.stem = appendText(current.stem, line)
    }
  })

  commit()
  return rows
}

export function validateExerciseRows(rows, existingQuestions = []) {
  const existing = new Set(existingQuestions.map((item) => String(item.stem || '').trim()))
  const incoming = new Set()

  return (rows || []).map((row) => {
    const stem = String(row.stem || '').trim()
    const options = (Array.isArray(row.options) ? row.options : [])
      .map((option, i) => ({
        letter: typeof option === 'string' ? String.fromCharCode(65 + i) : String(option?.letter || '').trim().toUpperCase(),
        text: typeof option === 'string' ? option.trim() : String(option?.text || '').trim()
      }))
      .sort((a, b) => a.letter.localeCompare(b.letter))
    const questionType = normalizeExerciseType(row.questionType, row.questionType || (options.length ? 'choice' : 'fill'))
    const choice = isChoiceExercise({ questionType })
    const correctLetter = choice ? String(row.correctLetter || row.rawAnswer || (Number.isInteger(row.correctIndex) ? String.fromCharCode(65 + row.correctIndex) : '')).trim().toUpperCase() : ''
    const correctIndex = choice ? options.findIndex((option) => option.letter === correctLetter) : null
    const textAnswer = questionType === 'fill' ? String(row.textAnswer || row.rawAnswer || '').trim() : ''
    const tokens = Array.isArray(row.tokens) ? row.tokens.map(t => String(t).trim()) : []
    const answerTokens = Array.isArray(row.answerTokens) ? row.answerTokens.map(t => String(t).trim()) : String(row.rawAnswer || row.textAnswer || '').split(/[|｜]/).map(t => t.trim()).filter(Boolean)
    const pairs = Array.isArray(row.pairs) ? row.pairs.map(p => ({ left: String(p?.left || '').trim(), right: String(p?.right || '').trim() })) : []
    const errors = []

    if (row.parseError) errors.push(row.parseError)
    errors.push(...readAloudMetadataErrors(row))
    for (const key of ['stem', 'context', 'explanation']) if (row[key] != null && (typeof row[key] !== 'string' || row[key].length > (key === 'stem' ? 2000 : 4000))) errors.push(`${key} 必须是合理长度的文字`)
    if (!['choice', 'fill', 'sentence_order', 'preposition_match', 'phrase_meaning', 'recording', 'translation'].includes(questionType)) errors.push('不支持的题型')
    if (!stem) errors.push('缺少题目')
    if (questionType === 'translation') {
      try { translationUnits(row) } catch (error) { errors.push(error.message) }
      if (options.length) errors.push('翻译题不需要选项')
    } else if (choice) {
      if (options.length < 2) errors.push('至少需要 2 个选项')
      if (options.length > 5) errors.push('最多支持 5 个选项')
      if (options.some((option) => !option.text)) errors.push('选项内容不能为空')
      if (new Set(options.map((option) => option.letter)).size !== options.length) errors.push('选项字母重复')
      const expectedLetters = options.map((_, index) => String.fromCharCode(65 + index))
      if (options.some((option, index) => option.letter !== expectedLetters[index])) errors.push('选项需从 A 连续排列')
      if (correctIndex < 0) errors.push('答案必须对应一个选项字母')
    } else if (questionType === 'recording') {
      if (options.length) errors.push('录音题不需要选项')
    } else if (questionType === 'fill') {
      if (options.length > 0) errors.push('填空题不需要填写选项')
      if (!textAnswer) errors.push('填空题缺少答案')
    } else if (questionType === 'sentence_order') {
      if (tokens.length < 2 || tokens.length > 30 || tokens.some(t => !t)) errors.push('排序题需要 2–30 个非空词块')
      if (tokens.length !== answerTokens.length || JSON.stringify([...tokens].sort()) !== JSON.stringify([...answerTokens].sort())) errors.push('排序答案必须恰好用完所有词块，重复词块也要保留')
    } else if (questionType === 'preposition_match') {
      if (pairs.length < 2 || pairs.length > 8 || pairs.some(p => !p.left || !p.right)) errors.push('配对题需要 2–8 组完整的左右内容')
      if (new Set(pairs.map(p => p.left)).size !== pairs.length) errors.push('配对题左侧内容不能重复；右侧选项可以重复，供多个左侧内容选择')
    }
    if (existing.has(stem) || incoming.has(stem)) errors.push('题目重复')
    if (stem) incoming.add(stem)

    return {
      ...row,
      stem,
      questionType,
      options: choice ? options.map((option) => option.text) : [],
      correctLetter,
      correctIndex,
      textAnswer,
      tokens,
      answerTokens,
      pairs,
      context: String(row.context || '').trim(),
      explanation: String(row.explanation || '').trim(),
      errors,
      valid: errors.length === 0
    }
  })
}
