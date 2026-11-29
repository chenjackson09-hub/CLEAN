import type { SupabaseClient } from '@supabase/supabase-js'
import { israelToday } from '@/lib/adminAvailability'
import { shortName } from '@/lib/chatFormat'
import { fetchCustomerAreas, type AreaName } from '@/lib/localities/areaNames'

// Cleans a cleaner has just confirmed, so the host can be asked once whether to add each to
// Google Calendar. SERVER ONLY, service-role client, always scoped to this host. Holds the town
// only — never the street address or notes. Fails to an empty list: it is only a suggestion.

export type CalendarOffer = {
  id: string
  status: string
  scheduled_date: string
  scheduled_start: string
  duration_hours: number
  cleaning_type: 'regular' | 'deep' | null
  area: AreaName | null
  cleanerId: string
  cleanerName: string
  hourlyRate: number | null
}

// A confirmation older than this is no longer news.
const RECENT_DAYS = 7

type Row = {
  id: string; cleaner_id: string; scheduled_date: string; scheduled_start: string; duration_hours: number
  status: string; cleaning_type: 'regular' | 'deep' | null
}

export async function fetchCalendarOffers(admin: SupabaseClient, hostId: string, now: Date = new Date()): Promise<CalendarOffer[]> {
  try {
    const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString()
    const { data, error } = await admin
      .from('bookings')
      .select('id, cleaner_id, scheduled_date, scheduled_start, duration_hours, status, cleaning_type')
      .eq('customer_id', hostId)
      .eq('status', 'accepted')
      .gte('scheduled_date', israelToday(now))
      .gte('responded_at', since)
      .order('scheduled_date')
      .limit(5)
    const rows = (data ?? []) as Row[]
    if (error || rows.length === 0) return []

    const ids = Array.from(new Set(rows.map((r) => r.cleaner_id)))
    const [{ data: profiles }, { data: cleaners }, areas] = await Promise.all([
      admin.from('profiles').select('id, full_name').in('id', ids),
      admin.from('cleaners').select('id, hourly_rate').in('id', ids),
      fetchCustomerAreas(admin, [hostId]),
    ])
    const names = new Map(((profiles ?? []) as { id: string; full_name: string | null }[]).map((p) => [p.id, p.full_name ?? '']))
    const rates = new Map(((cleaners ?? []) as { id: string; hourly_rate: number | null }[]).map((c) => [c.id, c.hourly_rate]))

    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      scheduled_date: r.scheduled_date,
      scheduled_start: r.scheduled_start,
      duration_hours: r.duration_hours,
      cleaning_type: r.cleaning_type,
      area: areas.get(hostId) ?? null,
      cleanerId: r.cleaner_id,
      cleanerName: shortName(names.get(r.cleaner_id) ?? ''),
      hourlyRate: rates.get(r.cleaner_id) ?? null,
    }))
  } catch {
    return []
  }
}
