// Data layer for the master admin console. Account operations go through
// SECURITY DEFINER RPCs that re-verify the admin password on the server,
// so the console never stores credentials between actions.
import { database } from '../lib/cloudbase'

export async function listStudents() {
  const { data, error } = await database.rpc('list_app_users')
  if (error) throw error
  return (data || []).filter((row) => !row.is_admin)
}

// One round of queries for all students: today's task progress, today's
// flower and the cumulative flower count.
export async function getStudentStats(usernames, todayKey) {
  if (!usernames.length) return {}
  const [taskRows, todayFlowers, allFlowers] = await Promise.all([
    database
      .from('tasks')
      .select('user_id, completed')
      .in('user_id', usernames)
      .eq('date', todayKey),
    database
      .from('flowers')
      .select('user_id')
      .in('user_id', usernames)
      .eq('date', todayKey),
    database
      .from('flowers')
      .select('user_id')
      .in('user_id', usernames)
  ])
  if (taskRows.error) throw taskRows.error
  if (todayFlowers.error) throw todayFlowers.error
  if (allFlowers.error) throw allFlowers.error

  const stats = {}
  for (const name of usernames) {
    stats[name] = { total: 0, done: 0, flowerToday: false, flowerTotal: 0 }
  }
  for (const row of taskRows.data || []) {
    const entry = stats[row.user_id]
    if (!entry) continue
    entry.total += 1
    if (row.completed) entry.done += 1
  }
  for (const row of todayFlowers.data || []) {
    if (stats[row.user_id]) stats[row.user_id].flowerToday = true
  }
  for (const row of allFlowers.data || []) {
    if (stats[row.user_id]) stats[row.user_id].flowerTotal += 1
  }
  return stats
}

export async function createStudent(adminUsername, adminPassword, username, password) {
  const { error } = await database.rpc('create_app_user', {
    admin_username: adminUsername,
    admin_password: adminPassword,
    new_username: username,
    new_password: password
  })
  if (error) throw error
}

export async function resetStudentPassword(adminUsername, adminPassword, username, newPassword) {
  const { error } = await database.rpc('set_app_password', {
    admin_username: adminUsername,
    admin_password: adminPassword,
    target_username: username,
    new_password: newPassword
  })
  if (error) throw error
}

export async function deleteStudent(adminUsername, adminPassword, username) {
  const { error } = await database.rpc('delete_app_user', {
    admin_username: adminUsername,
    admin_password: adminPassword,
    target_username: username
  })
  if (error) throw error
}
