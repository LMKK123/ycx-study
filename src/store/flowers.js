// CloudBase data layer for the red-flower reward module.
// One row per calendar day in the `flowers` table means that day earned a flower.
import { database } from '../lib/cloudbase'
import { requireCurrentUser } from '../lib/auth'

// Whether the given day (YYYY-MM-DD) has been awarded a flower.
export async function getFlower(dateKey) {
  const userId = requireCurrentUser()
  const { data, error } = await database
    .from('flowers')
    .select('date')
    .eq('user_id', userId)
    .eq('date', dateKey)
    .maybeSingle()
  if (error) throw error
  return !!data
}

// Award a flower for the given day (idempotent).
export async function awardFlower(dateKey) {
  const userId = requireCurrentUser()
  const { error } = await database
    .from('flowers')
    .upsert({ user_id: userId, date: dateKey }, { onConflict: 'user_id,date' })
  if (error) throw error
}

// Take back the flower for the given day.
export async function revokeFlower(dateKey) {
  const userId = requireCurrentUser()
  const { error } = await database.from('flowers').delete().eq('user_id', userId).eq('date', dateKey)
  if (error) throw error
}
