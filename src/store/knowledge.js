// CloudBase data layer for the knowledge-point familiarity tracker.
// Progress lives on the knowledge_points row itself (first_day + reviews):
// no daily tasks are created, the memory center shows the next review date
// and lets the user add/remove one review directly.
import { database } from '../lib/cloudbase'
import { requireCurrentUser } from '../lib/auth'
import { toKey, toStudyKey, fromKey, addDays, diffDays } from '../utils/date'

// Knowledge-point memory curve: 7 reviews to match the 7-dot card.
export const KP_DAYS = [1, 2, 4, 7, 15, 30, 60]
export const KP_TARGET = KP_DAYS.length
const KP_OFFSET = { 1: 0, 2: 1, 4: 3, 7: 6, 15: 14, 30: 29, 60: 59 }

function genId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

// startDate is day 1 of the curve: the n-th review lands on
// startDate + firstDay offset + later curve offsets.
// `media` is an optional [{url, type}] list of pictures attached to the point.
export async function addKnowledgePoint(title, firstDay = 1, startDate = null, media = []) {
  const userId = requireCurrentUser()
  const t = title.trim()
  if (!t) throw new Error('请输入知识点名称')
  const day = KP_DAYS.includes(firstDay) ? firstDay : 1
  const start = startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
    ? startDate
    : toStudyKey()
  const list = Array.isArray(media) ? media : []
  const row = { id: genId(), user_id: userId, title: t, first_day: day, reviews: 0, start_date: start }
  // Only send the media column when there is something to attach, so plain
  // inserts keep working even before the media column migration was applied.
  if (list.length) row.media = list
  const { error } = await database
    .from('knowledge_points')
    .insert(row)
  if (error) throw error
}

// Replace the attached media list of a knowledge point.
export async function updateKnowledgeMedia(id, media) {
  const userId = requireCurrentUser()
  const list = Array.isArray(media) ? media : []
  const { error } = await database
    .from('knowledge_points')
    .update({ media: list.length ? list : null })
    .eq('user_id', userId)
    .eq('id', id)
  if (error) throw error
}

// Per-review notes: `details` is an object keyed by curve day
// (1/2/4/7/15/30/60) -> { text, media }.
export async function updateKnowledgeDetails(id, details) {
  const userId = requireCurrentUser()
  const obj = details && typeof details === 'object' ? details : {}
  const { error } = await database
    .from('knowledge_points')
    .update({ details: Object.keys(obj).length ? obj : null })
    .eq('user_id', userId)
    .eq('id', id)
  if (error) throw error
}

// Scheduled review date for the n-th review (1-based) given the first interval.
function scheduleDate(startKey, firstDay, n) {
  const offset = KP_OFFSET[firstDay] + (n > 1 ? KP_OFFSET[KP_DAYS[n - 1]] : 0)
  return toKey(addDays(fromKey(startKey), offset))
}

export async function getKnowledgePoints() {
  const userId = requireCurrentUser()
  await migrateLegacy()

  const { data: pts, error } = await database
    .from('knowledge_points')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw error

  const todayKey = toStudyKey()
  return (pts || []).map((p) => {
    const startKey = p.start_date || toStudyKey(new Date(p.created_at))
    const days = {}
    for (let i = 1; i <= KP_TARGET; i++) {
      days[KP_DAYS[i - 1]] = {
        date: scheduleDate(startKey, p.first_day, i),
        completed: i <= p.reviews
      }
    }
    const full = p.reviews >= KP_TARGET
    const nextDate = full ? null : days[KP_DAYS[p.reviews]].date
    const overdue = nextDate && nextDate < todayKey
      ? diffDays(fromKey(todayKey), fromKey(nextDate))
      : 0
    return {
      id: p.id,
      title: p.title,
      createdAt: p.created_at,
      firstDay: p.first_day,
      reviewCount: p.reviews,
      media: Array.isArray(p.media) ? p.media : [],
      details: p.details && typeof p.details === 'object' ? p.details : {},
      days,
      nextDate,
      overdue,
      full
    }
  })
}

// One-time upgrade: points created before this revamp were driven by kp_id
// tasks in the daily task list. Derive progress from those tasks, then remove
// them so they stop showing up in daily tasks.
async function migrateLegacy() {
  const userId = requireCurrentUser()
  const { data: taskRows, error: tErr } = await database
    .from('tasks')
    .select('kp_id, date, completed')
    .eq('user_id', userId)
    .not('kp_id', 'is', null)
  if (tErr) throw tErr
  if (!taskRows || taskRows.length === 0) return

  const byKp = new Map()
  for (const r of taskRows) {
    if (!byKp.has(r.kp_id)) byKp.set(r.kp_id, { count: 0, start: r.date })
    const agg = byKp.get(r.kp_id)
    if (r.completed) agg.count += 1
    if (r.date < agg.start) agg.start = r.date
  }

  const ids = Array.from(byKp.keys())
  const { data: pts, error: pErr } = await database
    .from('knowledge_points')
    .select('id')
    .eq('user_id', userId)
    .in('id', ids)
  if (pErr) throw pErr

  for (const p of pts || []) {
    const agg = byKp.get(p.id)
    // Pin the schedule start to the first review task's date so the
    // computed review dates stay the same after the upgrade.
    const { error } = await database
      .from('knowledge_points')
      .update({ first_day: 1, reviews: agg.count, start_date: agg.start })
      .eq('user_id', userId)
      .eq('id', p.id)
    if (error) throw error
  }
  const { error: dErr } = await database.from('tasks').delete().eq('user_id', userId).in('kp_id', ids)
  if (dErr) throw dErr
}

// Add (+1) or remove (-1) one review for a point.
export async function adjustReview(id, delta) {
  const userId = requireCurrentUser()
  const { data: row, error } = await database
    .from('knowledge_points')
    .select('reviews')
    .eq('user_id', userId)
    .eq('id', id)
    .single()
  if (error) throw error
  const reviews = Math.min(KP_TARGET, Math.max(0, (row.reviews || 0) + delta))
  const { error: upErr } = await database
    .from('knowledge_points')
    .update({ reviews })
    .eq('user_id', userId)
    .eq('id', id)
  if (upErr) throw upErr
}

export async function deleteKnowledgePoint(id) {
  const userId = requireCurrentUser()
  const { error } = await database.from('knowledge_points').delete().eq('user_id', userId).eq('id', id)
  if (error) throw error
}
