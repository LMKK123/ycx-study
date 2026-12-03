// Object paths keep a small answer from re-uploading the entire study history.
// Arrays are atomic values; missing parents are sent as one subtree.
export function growthChanges(before, after, path = [], changes = []) {
  if (Object.is(before, after)) return changes
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (object(before) && object(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!Object.hasOwn(after, key)) changes.push({ path: [...path, key], remove: true })
      else growthChanges(before[key], after[key], [...path, key], changes)
    }
  } else if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ path, value: after })
  return changes
}

export function markWordEventSynced(state, event) {
  if (!event) return
  const day = state.days[event.log.review_date]
  for (const field of ['wordEvents', 'wordMemoryEvents']) {
    if (day?.[field]?.[event.log.question_id]) day[field][event.log.question_id].synced = true
  }
  if (day?.wordResults?.[event.log.word_id]?.log.id === event.log.id) day.wordResults[event.log.word_id].synced = true
}
