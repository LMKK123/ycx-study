export function summarizeWordRecalls(records) {
  const groups = new Map()
  let total = 0, count = 0
  for (const record of records) {
    if (!record?.wordId || !record.spelling || !Number.isFinite(record.seconds) || record.seconds < 0) continue
    const group = groups.get(record.wordId) || { wordId: record.wordId, spelling: record.spelling, count: 0, total: 0 }
    group.count++; group.total += record.seconds
    groups.set(record.wordId, group)
    total += record.seconds; count++
  }
  return { count, average: count ? total / count : null, words: [...groups.values()].map(group => ({ ...group, average: group.total / group.count })).sort((a, b) => a.spelling.localeCompare(b.spelling)) }
}
