import type { SupabaseClient } from '@supabase/supabase-js'
import { arePushKeys, isAllowedPushEndpoint } from './endpoints'
import { knownCategories, type PushCategory } from './categories'

// Device registrations and push choices in the database. SERVER ONLY, service-role client.
// Every function takes the account from the caller's session, never from the browser.

export const MAX_DEVICES = 10

export type BrowserSubscription = { endpoint: string; keys: { p256dh: string; auth: string } }

// Registers this browser for this account. A browser already registered to another account
// moves to this one. Returns the row id, or null if it was refused or could not be saved.
export async function saveDevice(
  admin: SupabaseClient,
  userId: string,
  subscription: BrowserSubscription,
  lang: 'en' | 'he',
): Promise<string | null> {
  const { endpoint, keys } = subscription ?? {}
  if (!isAllowedPushEndpoint(endpoint) || !arePushKeys(keys?.p256dh, keys?.auth)) return null
  const { data, error } = await admin
    .from('push_subscriptions')
    .upsert(
      { user_id: userId, endpoint, p256dh: keys.p256dh, auth: keys.auth, lang: lang === 'en' ? 'en' : 'he', updated_at: new Date().toISOString() },
      { onConflict: 'endpoint' },
    )
    .select('id')
    .single<{ id: string }>()
  if (error || !data) {
    console.error('push: could not save a device', error?.message)
    return null
  }
  // Keep only the newest registrations.
  const { data: mine } = await admin
    .from('push_subscriptions')
    .select('id')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  const extra = (mine ?? []).slice(MAX_DEVICES).map((row) => row.id as string)
  if (extra.length > 0) await admin.from('push_subscriptions').delete().in('id', extra)
  return data.id
}

export async function removeDevice(admin: SupabaseClient, userId: string, by: { id: string } | { endpoint: string }): Promise<void> {
  const query = admin.from('push_subscriptions').delete().eq('user_id', userId)
  const { error } = await ('id' in by ? query.eq('id', by.id) : query.eq('endpoint', by.endpoint))
  if (error) console.error('push: could not remove a device', error.message)
}

export async function removeAllDevices(admin: SupabaseClient, userId: string): Promise<void> {
  const { error } = await admin.from('push_subscriptions').delete().eq('user_id', userId)
  if (error) console.error('push: could not remove devices', error.message)
}

// Is this browser registered to this account? A registration left over from someone else
// is removed, so their messages stop arriving on a device they no longer use.
export async function claimCheck(
  admin: SupabaseClient,
  userId: string,
  endpoint: string,
  lang: 'en' | 'he',
): Promise<{ id: string } | null> {
  const { data } = await admin
    .from('push_subscriptions')
    .select('id, user_id')
    .eq('endpoint', endpoint)
    .maybeSingle<{ id: string; user_id: string }>()
  if (!data) return null
  if (data.user_id !== userId) {
    await admin.from('push_subscriptions').delete().eq('id', data.id)
    return null
  }
  await admin.from('push_subscriptions').update({ lang: lang === 'en' ? 'en' : 'he' }).eq('id', data.id)
  return { id: data.id }
}

// This account's own registration of one browser, with what is needed to send to it.
export async function findDevice(
  admin: SupabaseClient,
  userId: string,
  endpoint: string,
): Promise<{ id: string; endpoint: string; p256dh: string; auth: string } | null> {
  const { data } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', userId)
    .eq('endpoint', endpoint)
    .maybeSingle<{ id: string; endpoint: string; p256dh: string; auth: string }>()
  return data ?? null
}

export type PushPreferences = { enabled: boolean; disabled: PushCategory[] }

// No row = everything on. null = could not be read (for example the migration isn't applied).
export async function loadPreferences(admin: SupabaseClient, userId: string): Promise<PushPreferences | null> {
  const { data, error } = await admin
    .from('notification_preferences')
    .select('push_enabled, disabled_categories')
    .eq('user_id', userId)
    .maybeSingle<{ push_enabled: boolean; disabled_categories: string[] | null }>()
  if (error) return null
  return { enabled: data?.push_enabled ?? true, disabled: knownCategories(data?.disabled_categories) }
}

export async function storePreferences(admin: SupabaseClient, userId: string, changes: Partial<PushPreferences>): Promise<boolean> {
  const current = await loadPreferences(admin, userId)
  if (!current) return false
  const next = { ...current, ...changes }
  const { error } = await admin.from('notification_preferences').upsert(
    {
      user_id: userId,
      push_enabled: next.enabled !== false,
      disabled_categories: knownCategories(next.disabled),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  )
  if (error) console.error('push: could not save preferences', error.message)
  return !error
}
