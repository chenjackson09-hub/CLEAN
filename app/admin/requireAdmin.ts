import { createClient, getCurrentUser } from '@/lib/supabase/server'

// Server-side check that the signed-in person is an admin. Call it before any service-role
// read: middleware and the admin layout guard the PAGES, this guards the DATA. Fails closed.
export async function isAdmin(): Promise<boolean> {
  const user = await getCurrentUser()
  if (!user) return false
  const supabase = await createClient()
  const { data: profile, error } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  return !error && profile?.role === 'admin'
}
