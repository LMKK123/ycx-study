// CloudBase-backed task data layer. All data lives in the `tasks` table
// and uploaded media in the `media` storage bucket.
import { database, MEDIA_BUCKET } from '../lib/cloudbase'
import { requireCurrentUser } from '../lib/auth'
import { toKey, fromKey, addDays } from '../utils/date'
import { trackCloudOperation } from './cloudSync'

// Spaced-repetition memory curve (in days from the origin day).
export const MEMORY_DAYS = [1, 2, 4, 7, 15]
const DAY_OFFSET = { 1: 0, 2: 1, 4: 3, 7: 6, 15: 14 }

function genId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

// Map DB row (snake_case) -> app task (camelCase).
// `media` is the multi-media list; legacy single media_url rows are folded in.
function fromRow(r) {
  let media = Array.isArray(r.media) ? r.media : []
  if (media.length === 0 && r.media_url) {
    media = [{ url: r.media_url, type: r.media_type || 'image' }]
  }
  return {
    id: r.id,
    date: r.date,
    title: r.title,
    note: r.note || '',
    completed: !!r.completed,
    media,
    memoryEnabled: !!r.memory_enabled,
    isReview: !!r.is_review,
    memoryGroupId: r.memory_group_id || null,
    memoryDay: r.memory_day || 1,
    kpId: r.kp_id || null,
    createdAt: r.created_at
  }
}

export async function getTasks(dateKey) {
  const userId = requireCurrentUser()
  const { data, error } = await database
    .from('tasks')
    .select('*')
    .eq('user_id', userId)
    .eq('date', dateKey)
    .order('is_review', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data || []).map(fromRow)
}

export async function addTask(dateKey, { title, note, memoryEnabled, media }) {
  const userId = requireCurrentUser()
  const originId = genId()
  const t = title.trim()
  const n = (note || '').trim()
  // Optional images attached by the admin when publishing the task.
  // Every occurrence of a memory group shares the same pictures.
  const list = Array.isArray(media) ? media : []
  const mediaCol = list.length ? list : null
  const mediaUrl = list[0]?.url || null
  const mediaType = list[0]?.type || null
  let rows = []

  if (memoryEnabled) {
    rows = MEMORY_DAYS.map((day) => {
      const date = toKey(addDays(fromKey(dateKey), DAY_OFFSET[day]))
      return {
        user_id: userId,
        id: day === 1 ? originId : `${originId}-d${day}`,
        date,
        title: t,
        note: n,
        completed: false,
        media: mediaCol,
        media_url: mediaUrl,
        media_type: mediaType,
        memory_enabled: true,
        is_review: day !== 1,
        memory_group_id: originId,
        memory_day: day
      }
    })
  } else {
    rows = [{
      user_id: userId,
      id: originId,
      date: dateKey,
      title: t,
      note: n,
      completed: false,
      media: mediaCol,
      media_url: mediaUrl,
      media_type: mediaType,
      memory_enabled: false,
      is_review: false,
      memory_group_id: null,
      memory_day: 1
    }]
  }

  const { error } = await database.from('tasks').insert(rows)
  if (error) throw error
}

export async function updateTask(id, patch) {
  return trackCloudOperation(requireCurrentUser(), `task:${id}`, () => saveTask(id, patch))
}
async function saveTask(id, patch) {
  const userId = requireCurrentUser()
  const row = {}
  if ('completed' in patch) row.completed = patch.completed
  if ('media' in patch) {
    row.media = patch.media
    // Keep legacy columns in sync so older data/queries stay consistent.
    row.media_url = patch.media?.[0]?.url || null
    row.media_type = patch.media?.[0]?.type || null
  }
  const { error } = await database.from('tasks').update(row).eq('user_id', userId).eq('id', id)
  if (error) throw error
}

// Admin-side content editing. This is especially useful for giving each review
// occurrence its own concrete instructions after the memory plan was created.
export async function updateTaskDetails(id, { title, note }) {
  const userId = requireCurrentUser()
  const row = {}
  if (typeof title === 'string') row.title = title.trim()
  if (typeof note === 'string') row.note = note.trim()
  if (Object.keys(row).length === 0) return
  const { error } = await database.from('tasks').update(row).eq('user_id', userId).eq('id', id)
  if (error) throw error
}

export async function deleteTask(task) {
  const userId = requireCurrentUser()
  // Deleting a memory origin removes the whole review group.
  if (task.memoryEnabled && task.memoryGroupId) {
    const { error } = await database
      .from('tasks')
      .delete()
      .eq('user_id', userId)
      .eq('memory_group_id', task.memoryGroupId)
    if (error) throw error
  } else {
    const { error } = await database.from('tasks').delete().eq('user_id', userId).eq('id', task.id)
    if (error) throw error
  }
}

export async function uploadMedia(taskId, file, index = 0) {
  const userId = requireCurrentUser()
  const type = file.type.startsWith('video') ? 'video' : 'image'
  const ext = (file.name.split('.').pop() || 'dat').toLowerCase()
  const path = `${userId}/${taskId}-${Date.now()}-${index}.${ext}`
  const { error } = await database.storage
    .from(MEDIA_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type })
  if (error) throw error
  const { data } = database.storage.from(MEDIA_BUCKET).getPublicUrl(path)
  return { url: data.publicUrl, type }
}

// Upload several files (images/videos mixed) and return the media list.
export async function uploadMediaFiles(taskId, files) {
  return trackCloudOperation(requireCurrentUser(), `media:${taskId}`, () => uploadFiles(taskId, files))
}
async function uploadFiles(taskId, files) {
  const list = []
  for (let i = 0; i < files.length; i++) {
    list.push(await uploadMedia(taskId, files[i], i))
  }
  return list
}

// Memory overview: group memory-enabled tasks and report completion per day.
export async function getMemoryOverview() {
  const userId = requireCurrentUser()
  const { data, error } = await database
    .from('tasks')
    .select('*')
    .eq('user_id', userId)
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
