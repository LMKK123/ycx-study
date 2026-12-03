import { createEmptyCard, fsrs, Rating, State } from 'ts-fsrs'
import { wordContext } from '../data/wordContexts.js'
import { wordExamples } from '../data/wordExamples.js'
import { addDays, fromKey, toKey, toStudyKey } from '../utils/date.js'
import { WORD_MAX_INTERVAL_DAYS } from './wordMemoryPolicy.js'

export const WORD_MEMORY_VERSION = 'fsrs-6-daily-pass-v2'
const scheduler = fsrs({ request_retention: 0.9, maximum_interval: WORD_MAX_INTERVAL_DAYS, enable_fuzz: false, enable_short_term: false })
const observationScheduler = fsrs({ request_retention: 0.9, maximum_interval: WORD_MAX_INTERVAL_DAYS, enable_fuzz: false, enable_short_term: true })
export const BKT_WORD_MEMORY_VERSION = 'fsrs-6-bkt-observations-v3'
const stabilityToHalflife = 1 / -Math.log2(0.9)
export const isCloze = q => String(q?.id || '').startsWith('cloze-')
export const SENTENCE_CHOICE_TYPE = 'chinese_sentence_english_choice'
export const RECOGNITION_NONE_OPTION = '没有正确答案'
export const RECOGNITION_NONE_RATE = 0.15

export function buildRecognitionChoice(word, allWords = [], seed = word.id || word.spelling) {
  const answer = String(word.chinese || '').trim()
  if (!answer) throw new Error('单词缺少中文释义，请补充后重试。')
  let hash = 2166136261
  for (const char of String(seed)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0
  if (!hash) hash = 1
  const random = () => {
    hash ^= hash << 13; hash ^= hash >>> 17; hash ^= hash << 5
    return (hash >>> 0) / 4294967296
  }
  const shuffle = list => {
    const result = [...list]
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[result[i], result[j]] = [result[j], result[i]]
    }
    return result
  }
  const normalize = text => text.replace(/\s+/g, '').replace(/^(?:n|v|adj|adv|prep|pron|conj|num|art|int)\./i, '')
  const terms = text => text.split(/[，,。；;、/]/).map(normalize).filter(Boolean)
  const answerTerms = new Set(terms(answer))
  const seen = new Set([normalize(answer), normalize(RECOGNITION_NONE_OPTION)])
  const usable = meanings => meanings.map(text => String(text || '').trim()).filter(text => {
    const key = normalize(text)
    if (!key || seen.has(key) || terms(text).some(term => answerTerms.has(term))) return false
    seen.add(key)
    return true
  })
  // Exhaust this daily group's meanings before using fallback definitions for
  // short groups or groups with duplicate/overlapping meanings.
  const groupMeanings = usable(allWords.filter(other => other !== word && (!word.id || other.id !== word.id)).map(other => other.chinese))
  const distractors = shuffle(groupMeanings).slice(0, 3)
  if (distractors.length < 3) {
    distractors.push(...shuffle(usable(Object.values(wordExamples).map(example => example.definitions[0]))).slice(0, 3 - distractors.length))
  }
  const noneIsCorrect = random() < RECOGNITION_NONE_RATE
  const ordinary = noneIsCorrect ? distractors : [answer, ...distractors.slice(0, 2)]
  const options = shuffle([...ordinary, RECOGNITION_NONE_OPTION])
  return { options, correctIndex: options.indexOf(noneIsCorrect ? RECOGNITION_NONE_OPTION : answer), noneIsCorrect, promptType: 'english_word_chinese_choice' }
}

export function clozeContext(word) {
  const context = wordContext(word)
  if (!context) return null
  const escaped = String(word.spelling || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!escaped) return null
  const pattern = new RegExp(`(?<![a-zA-Z])${escaped}(?![a-zA-Z])`, 'gi')
  if (!pattern.test(context.sentence)) return null
  return { ...context, parts: context.sentence.split(pattern), englishTarget: context.sentence.match(pattern)[0] }
}

export function sentenceChoiceContext(word) {
  const context = clozeContext(word)
  const target = context?.translationTarget || context?.meaning
  const translation = context?.translation || ''
  const start = Number.isInteger(context?.translationStart) ? context.translationStart : translation.indexOf(target)
  if (!context || context.parts.length !== 2 || !target || start < 0 || translation.slice(start, start + target.length) !== target) {
    // Old custom examples may have English only. Prefer the complete built-in
    // bilingual example until the custom translation has been supplied.
    return word?.example ? sentenceChoiceContext({ ...word, example: '' }) : null
  }
  return { ...context, answerMeaning: target, translationParts: [translation.slice(0, start), translation.slice(start + target.length)] }
}

export function buildSentenceChoice(word, allWords = [], seed = word.id || word.spelling) {
  const context = sentenceChoiceContext(word)
  const answer = String(word.spelling || '').trim()
  if (!answer) throw new Error('单词缺少英文拼写，请补充后重试。')
  const terms = value => String(value || '').replace(/（[^）]*）|\([^)]*\)/g, '').split(/[；;，,]/).map(s => s.trim().replace(/的$/, '')).filter(Boolean)
  const correctTerms = [...terms(word.chinese), ...terms(context?.meaning), ...terms(context?.answerMeaning)]
  let hash = 2166136261
  for (const char of String(seed)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0
  const random = () => { hash ^= hash << 13; hash ^= hash >>> 17; hash ^= hash << 5; return (hash >>> 0) / 4294967296 }
  const shuffle = list => {
    const result = [...list]
    for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [result[i], result[j]] = [result[j], result[i]] }
    return result
  }
  const pool = [...allWords, ...Object.entries(wordExamples).map(([spelling, e]) => ({ spelling, chinese: e.definitions.join('；'), partOfSpeech: e.partOfSpeech, choiceMeaning: e.translationTarget }))]
  const usable = pool.filter(other => other.spelling?.toLowerCase() !== word.spelling?.toLowerCase()).map(other => ({
    text: String(other.spelling || '').trim(), pos: other.partOfSpeech,
    aliases: [...terms(other.chinese), ...terms(other.choiceMeaning)]
  })).filter(other => /^[a-z][a-z\s'-]*$/i.test(other.text) && !other.aliases.some(term => correctTerms.some(right => term.includes(right) || right.includes(term))))
  const pos = word.partOfSpeech || wordExamples[word.spelling?.toLowerCase()]?.partOfSpeech
  const ordered = [...shuffle(usable.filter(o => o.pos === pos)), ...shuffle(usable.filter(o => o.pos !== pos))]
  const unique = new Map(ordered.map(o => [o.text.toLowerCase(), o.text]))
  const distractors = [...unique.values()].filter(text => text.toLowerCase() !== answer.toLowerCase()).slice(0, 3)
  if (distractors.length !== 3) throw new Error('英文选项不足，请补充词库后重试。')
  const options = shuffle([answer, ...distractors])
  return { options, correctIndex: options.indexOf(answer), sentenceContext: context, promptType: SENTENCE_CHOICE_TYPE }
}

// Both probes form ONE daily observation. A corrected second probe must never
// overwrite a failed first retrieval with a "remembered" rating.
export function scheduleTwoPassWord(savedCard, legacy, firstCorrect, secondCorrect, now = new Date()) {
  const rating = firstCorrect && secondCorrect ? Rating.Good : Rating.Again
  let card = savedCard ? { ...savedCard, due: new Date(savedCard.due), last_review: savedCard.last_review ? new Date(savedCard.last_review) : undefined } : createEmptyCard(now)
  if (!savedCard && legacy?.last_review_at) {
    card = { ...card, state: State.Review, stability: Math.max(.1, Number(legacy.halflife_days || 1) / stabilityToHalflife),
      difficulty: Math.min(10, Math.max(1, String(legacy.algorithm_version || '').startsWith('fsrs-') ? Number(legacy.difficulty || 5) : 1 + (Number(legacy.difficulty || 5) - 1) * 9 / 17)),
      reps: Number(legacy.review_count || 0), lapses: Number(legacy.lapse_count || 0), last_review: new Date(legacy.last_review_at) }
  }
  const result = scheduler.next(card, now, rating)
  const days = rating === Rating.Again || card.state === State.New ? 1 : Math.max(1, Math.min(WORD_MAX_INTERVAL_DAYS, result.card.scheduled_days))
  const nextDate = toKey(addDays(fromKey(toStudyKey(now)), days))
  result.card.scheduled_days = days
  result.card.due = addDays(fromKey(toStudyKey(now)), days)
  result.card.due.setHours(4)
  return {
    card: JSON.parse(JSON.stringify(result.card)), rating,
    state: { learner_id: legacy.learner_id, word_id: legacy.word_id, status: 'review',
      difficulty: result.card.difficulty, halflife_days: result.card.stability * stabilityToHalflife,
      last_review_at: now.toISOString(), next_review_date: nextDate,
      review_count: Number(legacy.review_count || 0) + 1,
      lapse_count: Number(legacy.lapse_count || 0) + (rating === Rating.Again ? 1 : 0),
      first_learned_at: legacy.first_learned_at || now.toISOString(), algorithm_version: WORD_MEMORY_VERSION, updated_at: now.toISOString() }
  }
}

// Each independent answer is a real FSRS observation. Same-day stability uses
// the library's short-term model; reaching BKT's threshold adds no extra award.
// Database review/lapse counts remain counts of study days, not repeated probes.
export function scheduleWordObservation(savedCard, previous, correct, errorsToday, now = new Date()) {
  let card = savedCard ? { ...savedCard, due: new Date(savedCard.due), last_review: savedCard.last_review ? new Date(savedCard.last_review) : undefined } : createEmptyCard(now)
  if (!savedCard && previous?.last_review_at) {
    card = { ...card, state: State.Review, stability: Math.max(.1, Number(previous.halflife_days || 1) / stabilityToHalflife),
      difficulty: Math.min(10, Math.max(1, String(previous.algorithm_version || '').startsWith('fsrs-') ? Number(previous.difficulty || 5) : 1 + (Number(previous.difficulty || 5) - 1) * 9 / 17)),
      reps: Number(previous.review_count || 0), lapses: Number(previous.lapse_count || 0), last_review: new Date(previous.last_review_at) }
  }
  const rating = correct ? Rating.Good : Rating.Again
  const result = observationScheduler.next(card, now, rating)
  const firstToday = !previous.last_review_at || toStudyKey(previous.last_review_at) !== toStudyKey(now)
  const firstLearningDay = !previous.first_learned_at || toStudyKey(previous.first_learned_at) === toStudyKey(now)
  const days = errorsToday > 0 || firstLearningDay || card.state === State.New ? 1 : Math.max(1, Math.min(WORD_MAX_INTERVAL_DAYS, result.card.scheduled_days))
  const due = addDays(fromKey(toStudyKey(now)), days)
  due.setHours(4)
  result.card.scheduled_days = days
  result.card.due = due
  return { card: JSON.parse(JSON.stringify(result.card)), rating, state: {
    ...previous, learner_id: previous.learner_id, word_id: previous.word_id, status: 'review',
    difficulty: result.card.difficulty, halflife_days: result.card.stability * stabilityToHalflife,
    last_review_at: now.toISOString(), next_review_date: toKey(due),
    review_count: Number(previous.review_count || 0) + (firstToday ? 1 : 0),
    lapse_count: Number(previous.lapse_count || 0) + (!correct && errorsToday === 1 ? 1 : 0),
    first_learned_at: previous.first_learned_at || now.toISOString(),
    algorithm_version: BKT_WORD_MEMORY_VERSION, updated_at: now.toISOString()
  } }
}
