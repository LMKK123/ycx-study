import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = 'https://eyhtewzfkvzcdssrikdr.supabase.co'
const SUPABASE_KEY = 'sb_publishable_tMOZJkqEFFu54Om513-JuQ_W6pvx_is'

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false }
})

export const MEDIA_BUCKET = 'media'
