'use server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { israelToday, isUuid } from '@/lib/adminAvailability'
import { cleanDays } from '@/lib/dayWatches'
import { loadCleanerSupply } from '@/lib/cleanerReach'
import { freeForHost, hostPlace } from '@/lib/dayAlerts'

// A host saving days they're looking for a cleaner on, and asking to be told when one is free.
// The host always comes from the session; the browser only says which days.

type Result = { success: true } | { error: 'needs_consent' | 'invalid' | 'failed' }

async function currentHost() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('customers')
    .select('id, status, address, lat, lng, day_alerts_ok_at')
    .eq('id', user.id)
    .maybeSingle<{ id: string; status: string | null; address: string | null; lat: number | null; lng: number | null; day_alerts_ok_at: string | null }>()
  if (error || !data) return null
  return { admin, host: data }
}

export async function saveDayWatch(input: {
  days: string[]
  // Set when the days are one flexible set.
  group?: string | null
  notify: boolean
  // The host has just allowed notifications.
  consent?: boolean
}): Promise<Result> {
  const days = cleanDays(input?.days, israelToday())
  const group = input?.group ?? null
  if (!days || (group !== null && (typeof group !== 'string' || !isUuid(group)))) return { error: 'invalid' }
  const notify = input.notify === true

  try {
    const found = await currentHost()
    if (!found) return { error: 'failed' }
    const { admin, host } = found

    if (notify && !host.day_alerts_ok_at) {
      if (input.consent !== true) return { error: 'needs_consent' }
      const { error } = await admin.from('customers').update({ day_alerts_ok_at: new Date().toISOString() }).eq('id', host.id)
      if (error) throw new Error(error.message)
    }

    // The cleaners already free on these days: the host can see them, so they aren't news.
    // Worked out here, never taken from the browser.
    let seen = new Map<string, string[]>()
    if (notify) {
      const place = await hostPlace(admin, host)
      if (place) seen = freeForHost(days, place, await loadCleanerSupply(admin, days))
    }

    // Just saving days must not switch off a notification the host already turned on.
    const kept = new Map<string, { seen_cleaner_ids: string[] | null; notified_at: string | null }>()
    if (!notify) {
      const { data, error } = await admin
        .from('host_day_watches')
        .select('day, seen_cleaner_ids, notified_at')
        .eq('host_id', host.id)
        .eq('notify', true)
        .in('day', days)
      if (error) throw new Error(error.message)
      for (const row of data ?? []) kept.set(row.day, row)
    }

    const { error } = await admin.from('host_day_watches').upsert(
      days.map((day) => {
        const old = kept.get(day)
        return {
          host_id: host.id,
          day,
          flex_group: group,
          notify: notify || !!old,
          seen_cleaner_ids: old?.seen_cleaner_ids ?? seen.get(day) ?? [],
          notified_at: old?.notified_at ?? null,
        }
      }),
      { onConflict: 'host_id,day' },
    )
    if (error) throw new Error(error.message)
    return { success: true }
  } catch (e) {
    console.error('saveDayWatch failed', e)
    return { error: 'failed' }
  }
}

// "Stop notifications" (a flexible set stays saved; a single day is forgotten) and
// "Remove saved days". Only ever touches the signed-in host's own rows.
export async function clearDayWatch(input: { date?: string; group?: string | null; remove: boolean }): Promise<Result> {
  const group = input?.group ?? null
  const date = input?.date
  if (group !== null ? typeof group !== 'string' || !isUuid(group) : typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: 'invalid' }
  }
  try {
    const found = await currentHost()
    if (!found) return { error: 'failed' }
    const { admin, host } = found
    const remove = input.remove === true || group === null
    const query = remove
      ? admin.from('host_day_watches').delete()
      : admin.from('host_day_watches').update({ notify: false })
    const scoped = query.eq('host_id', host.id)
    const { error } = await (group !== null ? scoped.eq('flex_group', group) : scoped.eq('day', date as string))
    if (error) throw new Error(error.message)
    return { success: true }
  } catch (e) {
    console.error('clearDayWatch failed', e)
    return { error: 'failed' }
  }
}
