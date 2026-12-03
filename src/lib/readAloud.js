import { browserStorage } from './browserStorage.js'
import { getCurrentUser } from './auth.js'
import { EXERCISE_TYPES, exerciseCorrectText } from './exerciseTypes.js'
import { playYoudaoSegment } from './youdaoAudio.js'

let active = null
let activated = false
const listeners = new Set()
let snapshot = { playing: false, owner: null, enabled: false, activated: false, error: '', resultOwner: null, results: [] }
const preference = () => 'study-readaloud-autoplay-v1:' + (getCurrentUser() || 'guest')
function publish(patch) { snapshot = { ...snapshot, ...patch }; listeners.forEach(fn => fn()) }
export const subscribeReadAloud = fn => { listeners.add(fn); return () => listeners.delete(fn) }
export const readAloudSnapshot = () => snapshot
export function refreshReadAloudPreference() { publish({ enabled: browserStorage.getItem(preference()) === 'true', activated }) }
export async function setReadAloudAutoPlay(enabled) {
  const previous = snapshot.enabled
  if (enabled) { activated = true; publish({ activated: true }) }
  publish({ enabled })
  if (!enabled) stopReadAloud()
  try { await browserStorage.setItem(preference(), String(enabled)) }
  catch (error) { publish({ enabled: previous }); throw error }
}
export function stopReadAloud(owner) {
  if (owner && active?.owner !== owner) return
  active?.controller.abort()
  active = null
  publish({ playing: false, owner: null })
}

// All entry points share this coordinator and the same Youdao resolver.
export async function playReadAloud(segments, owner, { automatic = false, activate = true } = {}) {
  // A saved enabled preference authorizes an attempt after reopening the page.
  // Let the browser enforce its media policy and report any rejection below.
  if (automatic && !snapshot.enabled) return
  if (!automatic && activate) { activated = true; publish({ activated: true }) }
  stopReadAloud()
  const controller = new AbortController(), current = { owner, controller }
  const results = []
  active = current
  publish({ playing: true, owner, error: '', resultOwner: owner, results: [] })
  try {
    for (const segment of segments) {
      if (controller.signal.aborted) break
      try {
        const audio = await playYoudaoSegment(segment, controller.signal)
        results.push({ key: segment.key, label: segment.label || segment.text, ...audio })
      } catch (error) {
        if (controller.signal.aborted) break
        results.push({ key: segment.key, label: segment.label || segment.text,
          error: error.name === 'NotAllowedError' ? '浏览器阻止了播放，请点击播放按钮后重试' : '暂无朗读音频' })
        // A missing segment must not prevent the remaining permitted segments.
      }
      if (active === current) publish({ results: [...results], error: results.filter(row => row.error).map(row => `${row.label}：${row.error}`).join('；') })
    }
  } finally {
    if (active === current) { active = null; publish({ playing: false, owner: null }) }
  }
  return { results, error: results.find(row => row.error)?.error || '', cancelled: controller.signal.aborted }
}

const isEnglish = text => /^[A-Za-z][A-Za-z\s.,!?;:'’"()\-]*$/.test(text) && /[a-z]/i.test(text)
export const canAssessSegment = segment => isEnglish(segment.word || segment.spokenText || segment.text)
export const pronunciationCategory = text => /^[a-z]+(?:['’-][a-z]+)*[.!?]?$/i.test(text.trim()) ? 'read_word' : 'read_sentence'
const autoSelected = (config, key) => config === true || (Array.isArray(config) && config.includes(key))
function configuredSegments(item, defaults) {
  if (item.readAloud === false) return []
  const rows = item.readAloud?.segments ?? defaults
  return rows.map(row => ({ ...row, label: row.label || row.key, auto: autoSelected(item.autoPlay, row.key) }))
}
function phoneticSafe(segment, fallbackWord) {
  if (segment.word) return segment
  if (!/\/[^/\n]+\/|[\u0250-\u02af\u02c8\u02cc\u02d0]/.test(segment.text)) return segment
  const spokenText = segment.text.replace(/\/[^/\n]+\//g, '').replace(/[\u0250-\u02af\u02c8\u02cc\u02d0]/g, '').trim()
  const words = spokenText.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || []
  const word = fallbackWord || (words.length === 1 ? words[0] : '')
  return word ? { ...segment, word } : spokenText ? { ...segment, spokenText } : null
}
export function readAloudSegments(item) {
  const add = (key, text, label, extra = {}) => text ? { key, text: String(text), label, ...extra } : null
  if (item.itemType === 'study_card' || item.type === 'study_card') {
    const pairs = (item.wordPairs || []).flatMap((pair, index) => {
      const word = pair.pronunciationWord || pair.left
      return configuredSegments(pair, [
        add('left', pair.left, '原形'), add('right', pair.right, '变化形式'),
        add('phonetic', pair.phonetic, '音标', { word }), add('chinese', pair.chinese, '中文', { lang: 'zh-CN' })
      ].filter(Boolean)).map(row => phoneticSafe(row, word)).filter(Boolean).map(row => ({ ...row, key: `pair${index}.${row.key}`, label: `${pair.left} · ${row.label}` }))
    })
    const rows = configuredSegments(item, [add('caption', item.caption, '学习提示'), ...pairs].filter(Boolean)).map(row => phoneticSafe(row)).filter(Boolean)
    // Without a card-level override, per-word autoplay remains meaningful.
    if (item.autoPlay == null && item.readAloud == null) return rows.map(row => ({ ...row, auto: pairs.find(p => p.key === row.key)?.auto || false }))
    return rows
  }
  if (item.questionType === 'recording') {
    // Explicit JSON segments take precedence over mixed-language legacy prompts.
    const text = item.pronunciationWord || (item.stem || '').replace(/\/[^/\n]+\//g, '').match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g)?.join(' ')
    return configuredSegments(item, text ? [add('stem', text, '示范', { lang: 'en-US' })] : [])
      .map(segment => phoneticSafe(segment, item.pronunciationWord)).filter(Boolean)
  }
  const definition = EXERCISE_TYPES[item.questionType] || EXERCISE_TYPES.choice
  const defaults = [
    add('stem', item.stem, '题干', item.pronunciationWord ? { word: item.pronunciationWord } : {}),
    add('instruction', item.instruction || definition.instruction, '提示'), add('context', item.context, '例句'),
    ...(item.options || []).map((text, index) => add(`option${index}`, text, `选项 ${String.fromCharCode(65 + index)}`)),
    ...(item.tokens || []).map((text, index) => add(`token${index}`, text, `词块 ${index + 1}`)),
    ...(item.pairs || []).flatMap((p, index) => [add(`left${index}`, p.left, `配对左 ${index + 1}`), add(`right${index}`, p.right, `配对右 ${index + 1}`)]),
    item.questionType !== 'recording' && add('answer', exerciseCorrectText(item), '答案'), add('explanation', item.explanation, '解析')
  ].filter(Boolean)
  return configuredSegments(item, defaults).map(segment => phoneticSafe(segment, item.pronunciationWord)).filter(Boolean)
}
