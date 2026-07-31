// Supabase data layer for the knowledge-point familiarity tracker.
// Adding a knowledge point schedules KP_DAYS review tasks in the `tasks`
// table (linked via kp_id); each completed task lights up one dot.
import { supabase } from '../lib/supabase'
import { toKey, fromKey, addDays } from '../utils/date'

// Knowledge-point memory curve: 7 reviews to match the 7-dot card.
export const KP_DAYS = [1, 2, 4, 7, 15, 30, 60]
export const KP_TARGET = KP_DAYS.length
const KP_OFFSET = { 1: 0, 2: 1, 4: 3, 7: 6, 15: 14, 30: 29, 60: 59 }

function genId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

// Create the knowledge point plus its 7 scheduled review tasks (starting today).
export async function addKnowledgePoint(title) {
  const t = title.trim()
  if (!t) throw new Error('请输入知识点名称')
  const kpId = genId()
  const startKey = toKey(new Date())

  const { error } = await supabase
    .from('knowledge_points')
    .insert({ id: kpId, title: t })
  if (error) throw error

  const rows = KP_DAYS.map((day) => ({
    id: `${kpId}-kd${day}`,
    date: toKey(addDays(fromKey(startKey), KP_OFFSET[day])),
    title: t,
    note: '',
    completed: false,
    memory_enabled: false,
    is_review: true,
    memory_group_id: null,
    memory_day: day,
    kp_id: kpId
  }))
  const { error: taskErr } = await supabase.from('tasks').insert(rows)
  if (taskErr) {
    // Roll back the orphan point so the card never shows without a schedule.
    await supabase.from('knowledge_points').delete().eq('id', kpId)
    throw taskErr
  }
}

// Points with their per-day review status derived from linked tasks.
export async function getKnowledgePoints() {
  const [{ data: pts, error: e1 }, { data: taskRows, error: e2 }] = await Promise.all([
    supabase.from('knowledge_points').select('*').order('created_at', { ascending: false }),
    supabase.from('tasks').select('*').not('kp_id', 'is', null)
  ])
  if (e1) throw e1
  if (e2) throw e2

  const byKp = new Map()
  for (const r of taskRows || []) {
    if (!byKp.has(r.kp_id)) byKp.set(r.kp_id, {})
    byKp.get(r.kp_id)[r.memory_day] = { completed: !!r.completed, date: r.date }
  }

  return (pts || []).map((p) => {
    const days = byKp.get(p.id) || {}
    const reviewCount = KP_DAYS.filter((d) => days[d] && days[d].completed).length
    const next = KP_DAYS.map((d) => days[d]).find((s) => s && !s.completed)
    return {
      id: p.id,
      title: p.title,
      createdAt: p.created_at,
      days,
      reviewCount,
      nextDate: next ? next.date : null
    }
  })
}

// Remove the point together with all of its scheduled review tasks.
export async function deleteKnowledgePoint(id) {
  const { error: taskErr } = await supabase.from('tasks').delete().eq('kp_id', id)
  if (taskErr) throw taskErr
  const { error } = await supabase.from('knowledge_points').delete().eq('id', id)
  if (error) throw error
}
