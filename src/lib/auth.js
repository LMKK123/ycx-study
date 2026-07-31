// Password verification is done on the backend via a Supabase RPC.
// The real password (hash) lives in a table the anon key cannot read;
// only the verify_password() function (SECURITY DEFINER) can check it,
// so no password ever ships in the frontend bundle.
import { supabase } from './supabase'

export async function verifyPassword(password) {
  const { data, error } = await supabase.rpc('verify_password', {
    candidate: password ?? ''
  })
  if (error) throw error
  return data === true
}
