import { buildRecognitionChoice } from './twoPassWords.js'
import { wordExamples } from '../data/wordExamples.js'
import { QUESTION_TYPES } from './sketchPlanStrategy.js'

// 多题型选项生成器：选中文类题型完全交给现有 buildRecognitionChoice
// （保留 15%“没有正确答案”和哈希排序）；选英文 / 选图类题型强制 4 选 1 必有正解。
const normalize = text => String(text || '').replace(/\s+/g, '').replace(/^(?:n|v|adj|adv|prep|pron|conj|num|art|int)\./i, '')
const terms = text => String(text || '').split(/[，,。；;、/]/).map(normalize).filter(Boolean)
const lower = text => String(text || '').trim().toLowerCase()
const same = (a, b) => (!!a.id && a.id === b.id) || lower(a.spelling) === lower(b.spelling)

// 与 buildRecognitionChoice 相同的确定性洗牌，刷新后选项顺序不变。
function seededShuffle(list, seed) {
  let hash = 2166136261
  for (const char of String(seed)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0
  if (!hash) hash = 1
  const random = () => { hash ^= hash << 13; hash ^= hash >>> 17; hash ^= hash << 5; return (hash >>> 0) / 4294967296 }
  const result = [...list]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

const uniqueWords = words => [...new Map(words.filter(word => word?.spelling && word?.chinese).map(word => [word.id || lower(word.spelling), word])).values()]

// 内置词库兜底：与本组释义重叠的词已经排除，短组也能凑齐 3 个干扰项。
let exampleWords
function exampleDistractors() {
  exampleWords ||= Object.entries(wordExamples).map(([spelling, example]) => ({
    id: `example:${spelling}`, spelling, chinese: example.definitions[0], phonetic: ''
  }))
  return exampleWords
}

export function choiceWordPool(groupWords = [], fallbackWords = []) {
  return uniqueWords([...groupWords, ...fallbackWords])
}

// 可用于 CN_TO_IMG 的画作数（含当前词）；不足 4 张时策略层降级为 IMG_TO_EN。
export function countSketchOptions(pool, sketchMap, targetWord) {
  return pool.filter(word => word.id === targetWord.id || sketchMap?.[word.id]).length
}

/**
 * 构建任意题型的 4 个选项
 * @param {object} params
 * @param {string} params.questionId 题目 ID（确定性排序种子）
 * @param {string} params.questionType QUESTION_TYPES 之一
 * @param {object} params.targetWord 目标词 { id, spelling, chinese, phonetic }
 * @param {Array} [params.groupWords] 本组词
 * @param {Array} [params.fallbackWords] 额外词池
 * @param {Record<string,string>} [params.sketchMap] { [wordId]: sketchDataUrl }
 */
export function buildSketchAwareChoice({ questionId, questionType, targetWord, groupWords = [], fallbackWords = [], sketchMap = {} }) {
  if (questionType === QUESTION_TYPES.EN_TO_CN || questionType === QUESTION_TYPES.EN_IMG_TO_CN) {
    return { questionType, ...buildRecognitionChoice(targetWord, groupWords, questionId) }
  }

  const pool = choiceWordPool(groupWords, fallbackWords)
  if (questionType === QUESTION_TYPES.CN_TO_IMG) {
    // 必须从已有画作的其他词里抽 3 个干扰项，选项值记录 wordId。
    const sketched = pool.filter(word => !same(word, targetWord) && sketchMap?.[word.id])
    const distractors = seededShuffle(sketched, `${questionId}:img-dist`).slice(0, 3)
    if (distractors.length < 3) return buildSketchAwareChoice({ questionId, questionType: QUESTION_TYPES.IMG_TO_EN, targetWord, groupWords, fallbackWords, sketchMap })
    const options = seededShuffle([targetWord, ...distractors], `${questionId}:img-order`).map(word => word.id)
    return { questionType, options, correctIndex: options.indexOf(targetWord.id), noneIsCorrect: false, promptType: questionType }
  }

  // 选英文（IMG_TO_EN / CN_TO_EN）：排除同拼写和中文释义重叠的词，避免“海洋”既是 ocean 也是 sea。
  const answerTerms = new Set(terms(targetWord.chinese))
  const seen = new Set([lower(targetWord.spelling)])
  const usable = word => {
    const spelling = lower(word.spelling)
    if (seen.has(spelling) || terms(word.chinese).some(term => answerTerms.has(term))) return false
    seen.add(spelling)
    return true
  }
  const candidates = pool.filter(word => !same(word, targetWord) && usable(word))
  const distractors = [...seededShuffle(candidates.filter(word => groupWords.includes(word)), `${questionId}:txt-dist`),
    ...seededShuffle(candidates.filter(word => !groupWords.includes(word)), `${questionId}:txt-far`)].slice(0, 3)
  if (distractors.length < 3) {
    for (const word of seededShuffle(exampleDistractors(), `${questionId}:txt-example`)) {
      if (distractors.length >= 3) break
      if (usable(word)) distractors.push(word)
    }
  }
  const options = seededShuffle([targetWord.spelling, ...distractors.map(word => word.spelling)], `${questionId}:txt-order`)
  return { questionType, options, correctIndex: options.indexOf(targetWord.spelling), noneIsCorrect: false, promptType: questionType }
}

// 界面展示用：把题目里的字符串选项还原成可渲染的选项（选图题通过 sketchMap 取画）。
// 画作不写进题目对象，题目对象会进入本地作答队列。
export function presentChoiceOptions(question, { sketchMap = {}, words = [] } = {}) {
  const byId = new Map(words.map(word => [word.id, word]))
  const bySpelling = new Map(words.map(word => [lower(word.spelling), word]))
  return (question.options || []).map((option, index) => {
    if (question.questionType === QUESTION_TYPES.CN_TO_IMG) {
      const word = byId.get(option)
      return { id: option, wordId: option, label: word?.spelling || '', imageUrl: sketchMap[option] || '', subLabel: word?.phonetic || '', isCorrect: index === question.correctIndex }
    }
    if (question.questionType === QUESTION_TYPES.IMG_TO_EN || question.questionType === QUESTION_TYPES.CN_TO_EN) {
      const word = bySpelling.get(lower(option))
      return { id: `option-${index}`, wordId: word?.id, label: option, subLabel: word?.phonetic || '', isCorrect: index === question.correctIndex }
    }
    return { id: `option-${index}`, label: option, isCorrect: index === question.correctIndex }
  })
}
