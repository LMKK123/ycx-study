// Supabase data layer for the red-flower reward module.
// One row per calendar day in the `flowers` table means that day earned a flower.
import { supabase } from '../lib/supabase'

// Whether the given day (YYYY-MM-DD) has been awarded a flower.
export async function getFlower(dateKey) {
  const { data, error } = await supabase
    .from('flowers')
    .select('date')
    .eq('date', dateKey)
    .maybeSingle()
  if (error) throw error
  return !!data
}

// Award a flower for the given day (idempotent).
export async function awardFlower(dateKey) {
  const { error } = await supabase
    .from('flowers')
    .upsert({ date: dateKey }, { onConflict: 'date' })
  if (error) throw error
}

// Take back the flower for the given day.
export async function revokeFlower(dateKey) {
  const { error } = await supabase.from('flowers').delete().eq('date', dateKey)
  if (error) throw error
}
