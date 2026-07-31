// Supabase-backed task data layer. All data lives in the `tasks` table
// and uploaded media in the `media` storage bucket.
import { supabase, MEDIA_BUCKET } from '../lib/supabase'
import { toKey, fromKey, addDays } from '../utils/date'

// Spaced-repetition memory curve (in days from the origin day).
export const MEMORY_DAYS = [1, 2, 4, 7, 15]
const DAY_OFFSET = { 1: 0, 2: 1, 4: 3, 7: 6, 15: 14 }

function genId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

// Map DB row (snake_case) -> app task (camelCase).
function fromRow(r) {
  return {
    id: r.id,
    date: r.date,
    title: r.title,
    note: r.note || '',
    completed: !!r.completed,
    mediaUrl: r.media_url || null,
    mediaType: r.media_type || null,
    memoryEnabled: !!r.memory_enabled,
    isReview: !!r.is_review,
    memoryGroupId: r.memory_group_id || null,
    memoryDay: r.memory_day || 1,
    kpId: r.kp_id || null,
    createdAt: r.created_at
  }
}

export async function getTasks(dateKey) {
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('date', dateKey)
    .order('is_review', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data || []).map(fromRow)
}

export async function addTask(dateKey, { title, note, memoryEnabled }) {
  const originId = genId()
  const t = title.trim()
  const n = (note || '').trim()
  let rows = []

  if (memoryEnabled) {
    rows = MEMORY_DAYS.map((day) => {
      const date = toKey(addDays(fromKey(dateKey), DAY_OFFSET[day]))
      return {
        id: day === 1 ? originId : `${originId}-d${day}`,
        date,
        title: t,
        note: n,
        completed: false,
        memory_enabled: true,
        is_review: day !== 1,
        memory_group_id: originId,
        memory_day: day
      }
    })
  } else {
    rows = [{
      id: originId,
      date: dateKey,
      title: t,
      note: n,
      completed: false,
      memory_enabled: false,
      is_review: false,
      memory_group_id: null,
      memory_day: 1
    }]
  }

  const { error } = await supabase.from('tasks').insert(rows)
  if (error) throw error
}

export async function updateTask(id, patch) {
  const row = {}
  if ('completed' in patch) row.completed = patch.completed
  if ('mediaUrl' in patch) row.media_url = patch.mediaUrl
  if ('mediaType' in patch) row.media_type = patch.mediaType
  const { error } = await supabase.from('tasks').update(row).eq('id', id)
  if (error) throw error
}

// Admin-side content editing. This is especially useful for giving each review
// occurrence its own concrete instructions after the memory plan was created.
export async function updateTaskDetails(id, { title, note }) {
  const row = {}
  if (typeof title === 'string') row.title = title.trim()
  if (typeof note === 'string') row.note = note.trim()
  if (Object.keys(row).length === 0) return
  const { error } = await supabase.from('tasks').update(row).eq('id', id)
  if (error) throw error
}

export async function deleteTask(task) {
  // Deleting a memory origin removes the whole review group.
  if (task.memoryEnabled && task.memoryGroupId) {
    const { error } = await supabase
      .from('tasks')
      .delete()
      .eq('memory_group_id', task.memoryGroupId)
    if (error) throw error
  } else {
    const { error } = await supabase.from('tasks').delete().eq('id', task.id)
    if (error) throw error
  }
}

export async function uploadMedia(taskId, file) {
  const type = file.type.startsWith('video') ? 'video' : 'image'
  const ext = (file.name.split('.').pop() || 'dat').toLowerCase()
  const path = `${taskId}-${Date.now()}.${ext}`
  const { error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type })
  if (error) throw error
  const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path)
  return { url: data.publicUrl, type }
}

// Memory overview: group memory-enabled tasks and report completion per day.
export async function getMemoryOverview() {
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('memory_enabled', true)
    .order('created_at', { ascending: true })
  if (error) throw error
  const rows = (data || []).map(fromRow)

  const groups = new Map()
  for (const r of rows) {
    const gid = r.memoryGroupId || r.id
    if (!groups.has(gid)) {
      groups.set(gid, { groupId: gid, title: '', startDate: null, days: {} })
    }
    const g = groups.get(gid)
    g.days[r.memoryDay] = { completed: r.completed, date: r.date }
    if (r.memoryDay === 1) {
      g.title = r.title
      g.startDate = r.date
    }
    if (!g.title) g.title = r.title
  }
  return Array.from(groups.values())
}
