import { addDays, isDateStr } from '@/lib/dateMath'

// Days a host is looking for a cleaner (migration 0054). Pure rules shared by the host's
// calendar, the alert job and the save action.

export type DayWatch = {
  date: string // YYYY-MM-DD
  // Days saved together as "flexible days" for one clean; null for a single day.
  group: string | null
  // The host asked to be told when a cleaner becomes free.
  notify: boolean
  // That alert has already gone out (asking again re-arms it).
  notified: boolean
}

export const MAX_DAYS_PER_SAVE = 31
// How far ahead a day can be watched — the same window the schedule shows cleaners for.
export const WATCH_HORIZON_DAYS = 120

// Waiting for an alert.
export const isArmed = (w: DayWatch) => w.notify && !w.notified

// The watches that still matter: not in the past, and not already answered by a confirmed
// clean. One confirmed clean on any day of a flexible set answers the whole set.
export function openWatches<T extends { date: string; group: string | null }>(
  watches: T[],
  confirmed: { date: string; groupId: string | null }[],
  today: string,
): T[] {
  const bookedDays = new Set(confirmed.map((b) => b.date))
  const doneGroups = new Set<string>()
  for (const b of confirmed) if (b.groupId) doneGroups.add(b.groupId)
  for (const w of watches) if (w.group && bookedDays.has(w.date)) doneGroups.add(w.group)
  return watches.filter((w) => w.date >= today && !bookedDays.has(w.date) && !(w.group && doneGroups.has(w.group)))
}

// Untrusted input from the browser: unique, sorted, real dates from today to the horizon.
// Null = reject the whole request.
export function cleanDays(days: unknown, today: string): string[] | null {
  if (!Array.isArray(days) || days.length === 0 || days.length > MAX_DAYS_PER_SAVE) return null
  const last = addDays(today, WATCH_HORIZON_DAYS)
  const out = new Set<string>()
  for (const d of days) {
    if (typeof d !== 'string' || !isDateStr(d) || d < today || d > last) return null
    out.add(d)
  }
  return Array.from(out).sort()
}
