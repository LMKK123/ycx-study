const words = text => String(text || '').match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g) || []
const normalize = text => text.toLowerCase().replaceAll('’', "'")

export const scoreTone = score => !Number.isFinite(score) ? 'unknown' : score >= 80 ? 'good' : score >= 60 ? 'fair' : 'poor'

// Match by occurrence, so repeated words keep their own score. Instructions and
// translations outside the configured assessment text are never graded.
export function scoredPromptParts(stem, assessment) {
  const parts = String(stem).match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*|[^A-Za-z]+/g) || []
  if (!assessment) return parts.map(text => ({ text }))
  const target = words(assessment.text).map(normalize)
  const positions = parts.flatMap((text, index) => /^[A-Za-z]/.test(text) ? [{ text: normalize(text), index }] : [])
  const start = positions.findIndex((_, index) => target.length && target.every((word, offset) => positions[index + offset]?.text === word))
  if (start < 0) return parts.map(text => ({ text }))
  const returned = (assessment.words || []).flatMap(word => words(word.text).map(text => ({ text: normalize(text), score: word.score })))
  let cursor = 0
  const tones = new Map(target.map((text, index) => {
    const found = returned.findIndex((word, i) => i >= cursor && word.text === text)
    const score = found < 0 ? null : returned[found].score
    if (found >= 0) cursor = found + 1
    return [positions[start + index].index, scoreTone(score)]
  }))
  return parts.map((text, index) => ({ text, tone: tones.get(index) }))
}
