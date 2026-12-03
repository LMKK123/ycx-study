export const exerciseBlankMarkers = /_{3,}|（\s*）|\(\s*\)|[□＿]+/g

// Pipes separate accepted alternatives, never separate blanks. Show one complete
// accepted answer; retain all its words when a blank expects a phrase.
export function exerciseFillAnswers(question) {
  const count = [...String(question.stem || '').matchAll(exerciseBlankMarkers)].length
  const answer = String(question.textAnswer || '').split('|').map(value => value.trim()).find(Boolean) || ''
  if (count <= 1) return [answer]
  const words = answer.split(/\s+/)
  return Array.from({ length: count }, (_, index) => index === count - 1 ? words.slice(index).join(' ') : words[index] || '')
}
