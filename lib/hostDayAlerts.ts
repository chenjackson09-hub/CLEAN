import type { SupabaseClient } from '@supabase/supabase-js'
import type { DayWatch } from '@/lib/dayWatches'

export type HostDayAlerts = {
  watches: DayWatch[]
  // The host has already allowed these notifications.
  allowed: boolean
}

// The host's saved days, for their calendar. Null when they can't be read (e.g. before
// migration 0054): the calendar then works as before, without any notify buttons.
export async function fetchHostDayAlerts(admin: SupabaseClient, hostId: string, today: string): Promise<HostDayAlerts | null> {
  try {
    const [watchRes, hostRes] = await Promise.all([
      admin.from('host_day_watches').select('day, flex_group, notify, notified_at').eq('host_id', hostId).gte('day', today).order('day').limit(500),
      admin.from('customers').select('day_alerts_ok_at').eq('id', hostId).maybeSingle<{ day_alerts_ok_at: string | null }>(),
    ])
    if (watchRes.error || hostRes.error || !hostRes.data) return null
    const rows = (watchRes.data ?? []) as { day: string; flex_group: string | null; notify: boolean; notified_at: string | null }[]
    return {
      watches: rows.map((r) => ({ date: r.day, group: r.flex_group, notify: r.notify, notified: !!r.notified_at })),
      allowed: !!hostRes.data.day_alerts_ok_at,
    }
  } catch {
    return null
  }
}
