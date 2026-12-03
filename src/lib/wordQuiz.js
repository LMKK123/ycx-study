export const NONE_OF_THE_ABOVE = '以上都没有'
export const NONE_CORRECT_RATE = 0.15

function cleanDefinition(value) {
  return String(value || '')
    .trim()
    .replace(/^\s*(n|v|adj|adv|prep|pron|conj|num|art|int)\.?\s*/i, '')
    .replace(/[\s，,。；;、/（）()\[\]]+/g, '')
    .toLowerCase()
}

function definitionParts(value) {
  return String(value || '')
    .split(/[，,。；;、/]/)
    .map(cleanDefinition)
    .filter((part) => part.length >= 2)
}

function isAmbiguous(candidate, correct) {
  const a = cleanDefinition(candidate)
  const b = cleanDefinition(correct)
  if (!a || !b || a === b) return true
  const aParts = definitionParts(candidate)
  const bParts = new Set(definitionParts(correct))
  return aParts.some((part) => bParts.has(part))
}

function shuffle(list, random = Math.random) {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function buildQuestionOptions(word, pool, random = Math.random) {
  const correct = String(word?.chinese || '').trim()
  if (!correct) throw new Error(`单词 ${word?.spelling || ''} 缺少中文释义`)

  const seen = new Set()
  const preferred = []
  const rest = []
  for (const candidate of pool || []) {
    const chinese = String(candidate?.chinese || '').trim()
    const key = cleanDefinition(chinese)
    if (!key || seen.has(key) || candidate.id === word.id || isAmbiguous(chinese, correct)) continue
    seen.add(key)
    if (
      word.partOfSpeech &&
      candidate.partOfSpeech &&
      candidate.partOfSpeech.toLowerCase() === word.partOfSpeech.toLowerCase()
    ) preferred.push(chinese)
    else rest.push(chinese)
  }

  const distractors = shuffle([...shuffle(preferred, random), ...shuffle(rest, random)], random)
  if (distractors.length < 4) {
    throw new Error('有效中文释义不足 5 个，请先导入更多不同释义的单词')
  }

  const noneIsCorrect = random() < NONE_CORRECT_RATE
  let ordinary
  let correctIndex
  if (noneIsCorrect) {
    ordinary = distractors.slice(0, 4)
    correctIndex = 4
  } else {
    ordinary = shuffle([correct, ...distractors.slice(0, 3)], random)
    correctIndex = ordinary.indexOf(correct)
  }

  return {
    options: [...ordinary, NONE_OF_THE_ABOVE],
    correctIndex,
    noneIsCorrect
  }
}

