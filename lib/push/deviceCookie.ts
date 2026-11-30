import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { removeDevice } from './devices'

// Remembers which registration belongs to this browser, so signing out can remove exactly
// this device and leave the person's other devices alone. SERVER ONLY.

const COOKIE = 'cindy_push_device'

// Writing a cookie makes the open page refresh itself, so only write when something changes.
export async function rememberDevice(id: string): Promise<void> {
  const jar = await cookies()
  if (jar.get(COOKIE)?.value === id) return
  jar.set(COOKIE, id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  })
}

export async function forgetDeviceCookie(): Promise<void> {
  const jar = await cookies()
  if (jar.get(COOKIE)) jar.delete(COOKIE)
}

// Called while signing out, before the session ends. Does nothing on a device that never
// turned push on, and never stops the sign-out.
export async function forgetThisDevice(getUserId: () => Promise<string | null | undefined>): Promise<void> {
  try {
    const jar = await cookies()
    const id = jar.get(COOKIE)?.value
    if (!id) return
    const userId = await getUserId()
    if (userId) await removeDevice(createAdminClient(), userId, { id })
    jar.delete(COOKIE)
  } catch (e) {
    console.error('push: could not forget this device on sign-out', e)
  }
}
