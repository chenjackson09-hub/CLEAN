import type { SupabaseClient } from '@supabase/supabase-js'
import { parsePoint, distanceKm } from '@/lib/geo'
import { estimateRoadKm } from '@/lib/roadDistance'
import { onlyListed } from '@/lib/listing'
import { weekdayOf } from '@/lib/dateMath'

// Which cleaners a host can be shown, and who is free on which day. The schedule page and the
// "notify me" alerts both use these, so an alert can never name a day the schedule shows empty.

type Located = { id: string; location?: unknown; service_radius_km?: number | null }

// id -> estimated road km, for the cleaners whose travel radius covers the host. A cleaner with
// no saved location can't be shown to cover it, so they're left out.
export function cleanersInReach(cleaners: Located[], host: { lat: number; lng: number }): Map<string, number> {
  const out = new Map<string, number>()
  for (const c of cleaners) {
    const point = parsePoint(c.location)
    if (!point) continue
    // Estimated road distance (straight line × a detour factor), compared with the cleaner's
    // "km I'll travel" — the number they set on their profile.
    const dist = estimateRoadKm(distanceKm(host, point))
    if (dist > (c.service_radius_km ?? 10)) continue
    out.set(c.id, dist)
  }
  return out
}

export type ReachRow = Located & { hourly_rate?: number | null }
export type FreeRows = {
  weekly: { cleaner_id: string; day_of_week: number; end_time: string }[]
  dated: { cleaner_id: string; date: string; end_time: string }[]
}

// The approved, listed cleaners and their free time on the given days. Throws if a read fails.
export async function loadCleanerSupply(admin: SupabaseClient, days: string[]): Promise<{ cleaners: ReachRow[]; free: FreeRows }> {
  const { data: rows, error } = await admin
    .from('cleaners')
    .select('id, hourly_rate, location, service_radius_km')
    .eq('status', 'approved')
    .limit(500)
  if (error) throw new Error(error.message)
  const cleaners = await onlyListed(admin, (rows ?? []) as ReachRow[])
  if (cleaners.length === 0 || days.length === 0) return { cleaners, free: { weekly: [], dated: [] } }
  const ids = cleaners.map((c) => c.id)
  const [weekly, dated] = await Promise.all([
    admin.from('cleaner_weekly_availability').select('cleaner_id, day_of_week, end_time').in('cleaner_id', ids).limit(2000),
    admin.from('cleaner_availability').select('cleaner_id, date, end_time').in('cleaner_id', ids).in('date', days).limit(5000),
  ])
  if (weekly.error || dated.error) throw new Error((weekly.error ?? dated.error)!.message)
  return { cleaners, free: { weekly: weekly.data ?? [], dated: dated.data ?? [] } }
}

// The cleaners (of those in reach) with free time on one day. `notBefore` (HH:MM) drops slots
// that have already ended — used for today.
export function freeOn(day: string, inReach: Map<string, number>, free: FreeRows, notBefore?: string): string[] {
  const weekday = weekdayOf(day)
  const live = (end: string) => !notBefore || end.slice(0, 5) > notBefore
  const out = new Set<string>()
  for (const w of free.weekly) if (w.day_of_week === weekday && inReach.has(w.cleaner_id) && live(w.end_time)) out.add(w.cleaner_id)
  for (const d of free.dated) if (d.date === day && inReach.has(d.cleaner_id) && live(d.end_time)) out.add(d.cleaner_id)
  return Array.from(out)
}
