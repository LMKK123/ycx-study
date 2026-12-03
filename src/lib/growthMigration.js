// Legacy browsers may contain an entire unsynced profile. Preserve cloud
// settings, but select learning snapshots by actual answer time.
function fillMissing(cloud, local) {
  if (cloud === undefined) return structuredClone(local)
  if (!cloud || !local || typeof cloud !== 'object' || typeof local !== 'object' || Array.isArray(cloud) || Array.isArray(local)) return structuredClone(cloud)
  const merged = structuredClone(cloud)
  for (const [key, value] of Object.entries(local)) merged[key] = fillMissing(cloud[key], value)
  return merged
}

export function mergeLegacyGrowth(cloud, local) {
  local = structuredClone(local)
  const time = value => Date.parse(value || '') || 0
  for (const [field, timestamp] of [['wordMemory', card => card.last_answer_at || card.last_review], ['wordKnowledge', k => k.lastAnsweredAt]]) {
    for (const [id, value] of Object.entries(local[field] || {})) {
      if (cloud.wordKnowledgeResetAt?.[id] && time(timestamp(value)) <= time(cloud.wordKnowledgeResetAt[id])) delete local[field][id]
    }
  }
  for (const day of Object.values(local.days || {})) {
    for (const [id, progress] of Object.entries(day.wordProgress || {})) {
      if (!progress.attempts && !progress.passed && !day.wordResults?.[id]
        && !Object.values(day.wordAnswers || {}).some(a => a.wordId === id && a.selectedIndex != null)) delete day.wordProgress[id]
    }
    for (const [id, answer] of Object.entries(day.wordAnswers || {})) if (answer.selectedIndex == null) delete day.wordAnswers[id]
  }
  const merged = fillMissing(cloud, local)
  const preferLatest = (target, remote, incoming, timestamp) => {
    for (const [id, value] of Object.entries(incoming || {})) {
      if (time(timestamp(value)) > (remote?.[id] ? time(timestamp(remote[id])) : 0)) target[id] = structuredClone(value)
      else if (remote?.[id]) target[id] = structuredClone(remote[id])
    }
  }
  for (const [date, day] of Object.entries(local.days || {})) {
    const target = merged.days[date], remote = cloud.days?.[date]
    if (day.wordAnswers) {
      target.wordAnswers ||= {}
      for (const [id, answer] of Object.entries(day.wordAnswers)) {
        // A question is answered once. Unanswered cached placeholders cannot
        // hide a real answer, and a second device cannot change that answer.
        if (remote?.wordAnswers?.[id]?.selectedIndex == null) target.wordAnswers[id] = structuredClone(answer)
        else target.wordAnswers[id] = structuredClone(remote.wordAnswers[id])
      }
    }
    if (day.wordProgress) preferLatest(target.wordProgress, remote?.wordProgress, day.wordProgress, p => p.lastAnsweredAt)
    if (day.wordResults) preferLatest(target.wordResults, remote?.wordResults, day.wordResults, e => e.log?.answered_at || e.state?.last_review_at)
  }
  if (local.wordMemory) preferLatest(merged.wordMemory, cloud.wordMemory, local.wordMemory, card => card.last_answer_at || card.last_review)
  if (local.wordKnowledge) preferLatest(merged.wordKnowledge, cloud.wordKnowledge, local.wordKnowledge, k => k.lastAnsweredAt)
  const draws = [], ids = new Set(), tickets = new Set(), rejected = {}
  for (const [origin, entries] of [['cloud', cloud.draws || []], ['local', local.draws || []]]) {
    for (const draw of entries) {
      if (ids.has(draw.id)) continue
      const ticket = draw.date && draw.source ? `${draw.date}:${draw.source}` : null
      if (ticket && tickets.has(ticket)) {
        if (origin === 'local') rejected[draw.itemId] = (rejected[draw.itemId] || 0) + 1
        continue
      }
      ids.add(draw.id)
      if (ticket) tickets.add(ticket)
      draws.push(structuredClone(draw))
    }
  }
  merged.draws = draws.sort((a, b) => (b.at || '').localeCompare(a.at || ''))
  const counts = {}
  for (const draw of draws) counts[draw.itemId] = (counts[draw.itemId] || 0) + 1
  merged.inventory = {}
  for (const id of new Set([...Object.keys(cloud.inventory || {}), ...Object.keys(local.inventory || {}), ...Object.keys(counts)])) {
    merged.inventory[id] = Math.max(cloud.inventory?.[id] || 0, (local.inventory?.[id] || 0) - (rejected[id] || 0), counts[id] || 0)
  }
  merged.days ||= {}
  for (const [date, day] of Object.entries(local.days || {})) {
    for (const [id, reward] of Object.entries(day.rewards || {})) {
      const target = merged.days[date].rewards[id]
      if (reward.used && !target.used) target.used = reward.used
    }
  }
  for (const draw of draws) {
    if (!draw.date || !draw.source) continue
    const day = merged.days[draw.date] ||= {}
    day.rewards ||= {}
    day.rewards[draw.source] = { ...day.rewards[draw.source], used: draw.id }
  }
  merged.lights = { ...cloud.lights }
  for (const [id, level] of Object.entries(local.lights || {})) merged.lights[id] = Math.max(merged.lights[id] || 0, Math.min(level, 2, Math.max(0, (merged.inventory[id] || 0) - 1)))
  merged.slots = { ...cloud.slots }
  for (const [slot, id] of Object.entries(local.slots || {})) {
    if (!(slot in merged.slots) && !Object.values(merged.slots).includes(id) && merged.inventory[id] > 0) merged.slots[slot] = id
  }
  merged.units = [...(cloud.units || [])]
  for (const unit of local.units || []) if (!merged.units.some(item => item.id === unit.id)) merged.units.push(structuredClone(unit))
  return merged
}

export async function migrationId(data) {
  // Canonical keys make the receipt stable across serializations and retries.
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(data)))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
}
