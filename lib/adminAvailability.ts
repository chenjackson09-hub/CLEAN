import { addDays, isDateStr, toDateStr, weekdayOf } from '@/lib/dateMath'
import { shortName } from '@/lib/chatFormat'
import type { AreaName } from '@/lib/localities/areaNames'
import { openWatches } from '@/lib/dayWatches'

// The rules behind the read-only admin Availability Calendar (/admin/availability).
// Pure: no database and no clock, so every rule here is unit-tested.
//
// Only CLEANERS can add availability. A host has none, so a host's entry means "this host
// asked for this day" (a waiting request or a confirmed clean) or "this host saved this day
// while looking for a cleaner", and is always labelled that way.
// Dates are plain YYYY-MM-DD strings and times plain HH:MM, exactly as stored.

export type PersonRole = 'cleaner' | 'host'
export type RoleFilter = 'all' | PersonRole
export type AdminView = 'calendar' | 'missing'

// cleaner: free | booked. host: requested | confirmed | waiting (looking, nobody asked yet).
export type EntryState = 'free' | 'booked' | 'requested' | 'confirmed' | 'waiting'

export type Person = {
  id: string
  role: PersonRole
  name: string
  avatarUrl: string | null
  approval: 'approved' | 'pending' | 'rejected' | 'suspended'
  town: AreaName | null
  joinedAt: string | null // YYYY-MM-DD
}

export type Block = {
  personId: string
  date: string
  state: EntryState
  start: string // HH:MM
  // Only set when the app really stores an end (a free slot, or the slot a booking used).
  end: string | null
  // A booking's estimated length. Never turned into an end time on screen.
  hours: number | null
  note: string | null
  weekly: boolean
}

export type SlotRow = { cleaner_id: string; date: string; start_time: string; end_time: string; note?: string | null }
export type WeeklyRow = { cleaner_id: string; day_of_week: number; start_time: string; end_time: string }
export type BookingRow = {
  customer_id: string
  cleaner_id: string
  scheduled_date: string
  scheduled_start: string
  duration_hours: number | string | null
  status: string
  response_deadline: string | null
  slot_start?: string | null
  slot_end?: string | null
  clean_group_id?: string | null
}
// A day a host saved while looking for a cleaner (migration 0054).
export type WatchRow = { host_id: string; day: string; flex_group: string | null }

export const MAX_NAMES_PER_DAY = 3

/* ------------------------------------------------------------------ dates */


export { addDays, isDateStr }

export function isMonthStr(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && isDateStr(`${value}-01`)
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  return toDateStr(new Date(Date.UTC(y, m - 1 + delta, 1))).slice(0, 7)
}

export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: addDays(`${shiftMonth(month, 1)}-01`, -1) }
}

// Weeks of a month, Sunday first; null pads the days that belong to other months.
export function monthWeeks(month: string): (string | null)[][] {
  const { from, to } = monthRange(month)
  const cells: (string | null)[] = Array(weekdayOf(from)).fill(null)
  for (let date = from; date <= to; date = addDays(date, 1)) cells.push(date)
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

export function israelToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(now)
}

/* ----------------------------------------------------------------- blocks */

const hhmm = (t: string) => t.slice(0, 5)

function hoursOf(value: number | string | null): number | null {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

const CONFIRMED = ['accepted', 'completed']

// A request nobody answered in time is dead even before the app has marked it declined.
export function isLiveRequest(b: Pick<BookingRow, 'status' | 'response_deadline'>, now: number): boolean {
  if (b.status !== 'pending') return false
  return !b.response_deadline || new Date(b.response_deadline).getTime() > now
}

// Everything to show between `from` and `to` (inclusive). Cancelled, declined and expired
// requests never appear.
export function buildBlocks(input: {
  from: string
  to: string
  now: number
  slots: SlotRow[]
  weekly: WeeklyRow[]
  bookings: BookingRow[]
  watches?: WatchRow[]
}): Block[] {
  const { from, to, now } = input
  const out: Block[] = []
  const inRange = (date: string) => date >= from && date <= to

  for (const s of input.slots) {
    if (!s.date || !inRange(s.date)) continue
    out.push({ personId: s.cleaner_id, date: s.date, state: 'free', start: hhmm(s.start_time), end: hhmm(s.end_time), hours: null, note: s.note?.trim() || null, weekly: false })
  }

  // Old repeating slots: no screen creates them any more, but hosts still see them.
  if (input.weekly.length > 0) {
    for (let date = from; date <= to; date = addDays(date, 1)) {
      const day = weekdayOf(date)
      for (const w of input.weekly) {
        if (w.day_of_week !== day) continue
        out.push({ personId: w.cleaner_id, date, state: 'free', start: hhmm(w.start_time), end: hhmm(w.end_time), hours: null, note: null, weekly: true })
      }
    }
  }

  for (const b of input.bookings) {
    if (!inRange(b.scheduled_date)) continue
    const confirmed = CONFIRMED.includes(b.status)
    if (!confirmed && !isLiveRequest(b, now)) continue
    const hours = hoursOf(b.duration_hours)

    if (confirmed) {
      // The slot a booking used is real stored data; without it only the start is known.
      const slot = b.slot_start && b.slot_end ? { start: hhmm(b.slot_start), end: hhmm(b.slot_end) } : null
      out.push({ personId: b.cleaner_id, date: b.scheduled_date, state: 'booked', start: slot?.start ?? hhmm(b.scheduled_start), end: slot?.end ?? null, hours, note: null, weekly: false })
    }
    // The host's side never says which cleaner was asked.
    out.push({ personId: b.customer_id, date: b.scheduled_date, state: confirmed ? 'confirmed' : 'requested', start: hhmm(b.scheduled_start), end: null, hours, note: null, weekly: false })
  }

  // A day the host is looking on. Only upcoming ones, and not when the host already shows
  // that day (asked or confirmed) or a confirmed clean answered their flexible days. It has
  // no time of its own: 06:00–22:00 only places the bar on the timeline and is never printed.
  for (const w of openLooking(input.watches ?? [], input.bookings, israelToday(new Date(now)))) {
    if (!inRange(w.date) || out.some((b) => b.personId === w.hostId && b.date === w.date)) continue
    out.push({ personId: w.hostId, date: w.date, state: 'waiting', start: '06:00', end: null, hours: null, note: null, weekly: false })
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
}

// The saved days that are still unanswered, per host.
export function openLooking(watches: WatchRow[], bookings: BookingRow[], today: string): { hostId: string; date: string }[] {
  const byHost = new Map<string, { date: string; group: string | null }[]>()
  for (const w of watches) byHost.set(w.host_id, [...(byHost.get(w.host_id) ?? []), { date: w.day, group: w.flex_group }])
  return Array.from(byHost.entries()).flatMap(([hostId, list]) => {
    const confirmed = bookings
      .filter((b) => b.customer_id === hostId && CONFIRMED.includes(b.status))
      .map((b) => ({ date: b.scheduled_date, groupId: b.clean_group_id ?? null }))
    return openWatches(list, confirmed, today).map((w) => ({ hostId, date: w.date }))
  })
}

/* ------------------------------------------------------------------ names */

// "First L.", with the town added when two people on the page would look the same.
export function displayNames(people: Person[], lang: 'en' | 'he', fallback: string): Map<string, string> {
  const base = new Map(people.map((p) => [p.id, shortName(p.name.trim()) || fallback]))
  const seen = new Map<string, number>()
  base.forEach((n) => seen.set(n, (seen.get(n) ?? 0) + 1))
  return new Map(
    people.map((p) => {
      const n = base.get(p.id) as string
      const town = p.town ? p.town[lang] : null
      return [p.id, (seen.get(n) ?? 0) > 1 && town ? `${n} · ${town}` : n]
    }),
  )
}

export function matchesFilters(person: Person, role: RoleFilter, query: string): boolean {
  if (role !== 'all' && person.role !== role) return false
  const q = query.trim().toLowerCase()
  if (!q) return true
  return person.name.toLowerCase().includes(q) || shortName(person.name.trim()).toLowerCase().includes(q)
}

/* ------------------------------------------------------------------ month */

// One entry per person per day. A cleaner with any free time left shows as free; "booked"
// means nothing is left. A host with a confirmed clean shows as confirmed.
export type DayEntry = { person: Person; state: EntryState; blocks: Block[] }

export function entriesByDate(blocks: Block[], people: Map<string, Person>): Map<string, DayEntry[]> {
  const grouped = new Map<string, Map<string, Block[]>>()
  for (const b of blocks) {
    if (!people.has(b.personId)) continue
    const day = grouped.get(b.date) ?? new Map<string, Block[]>()
    day.set(b.personId, [...(day.get(b.personId) ?? []), b])
    grouped.set(b.date, day)
  }
  const out = new Map<string, DayEntry[]>()
  grouped.forEach((day, date) => {
    const entries: DayEntry[] = []
    day.forEach((list, personId) => {
      const person = people.get(personId) as Person
      const state: EntryState =
        person.role === 'cleaner'
          ? list.some((b) => b.state === 'free') ? 'free' : 'booked'
          : list.some((b) => b.state === 'confirmed') ? 'confirmed'
          : list.some((b) => b.state === 'requested') ? 'requested' : 'waiting'
      entries.push({ person, state, blocks: list })
    })
    entries.sort(
      (a, b) =>
        (a.person.role === b.person.role ? 0 : a.person.role === 'cleaner' ? -1 : 1) ||
        a.person.name.localeCompare(b.person.name) ||
        a.person.id.localeCompare(b.person.id),
    )
    out.set(date, entries)
  })
  return out
}

// Which names fit in a day tile. A crowded day always keeps at least one of each role.
export function visibleEntries(entries: DayEntry[], max = MAX_NAMES_PER_DAY) {
  const cleaners = entries.filter((e) => e.person.role === 'cleaner')
  const hosts = entries.filter((e) => e.person.role === 'host')
  let shown = entries
  if (entries.length > max) {
    const hostCount = hosts.length === 0 ? 0 : Math.min(hosts.length, Math.max(1, max - cleaners.length))
    shown = [...cleaners.slice(0, max - hostCount), ...hosts.slice(0, hostCount)]
  }
  return { shown, hidden: entries.length - shown.length, cleaners: cleaners.length, hosts: hosts.length }
}

/* --------------------------------------------------------------- timeline */

export const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

// Where a block ends on the time axis. For a booking without a stored end this is only the
// bar's width (from the estimate); it is never printed.
export function blockEndMinutes(b: Block): number {
  const start = toMinutes(b.start)
  const end = b.end ? toMinutes(b.end) : start + Math.round((b.hours ?? 1) * 60)
  return Math.min(Math.max(end, start + 15), 24 * 60)
}

// 06:00–22:00, widened when something stored falls outside it.
export function timelineHours(blocks: Block[]): { first: number; last: number } {
  let first = 6
  let last = 22
  for (const b of blocks) {
    first = Math.min(first, Math.floor(toMinutes(b.start) / 60))
    last = Math.max(last, Math.ceil(blockEndMinutes(b) / 60))
  }
  return { first, last }
}

// Overlapping blocks go on separate lines so none hides another.
export function intoLanes(blocks: Block[]): Block[][] {
  const lanes: Block[][] = []
  for (const b of [...blocks].sort((a, c) => a.start.localeCompare(c.start))) {
    const lane = lanes.find((l) => blockEndMinutes(l[l.length - 1]) <= toMinutes(b.start))
    if (lane) lane.push(b)
    else lanes.push([b])
  }
  return lanes
}

/* ------------------------------------------------- without upcoming dates */

export type MissingStatus = 'none' | 'noUpcoming'
export type MissingRow = { person: Person; status: MissingStatus; lastDate: string | null }

// People with nothing today or later. A booked cleaner is not "without dates".
export function upcomingPersonIds(input: {
  today: string
  now: number
  slots: { cleaner_id: string; date: string }[]
  weekly: { cleaner_id: string }[]
  bookings: BookingRow[]
  watches?: WatchRow[]
}): Set<string> {
  const out = new Set<string>()
  for (const s of input.slots) if (s.date >= input.today) out.add(s.cleaner_id)
  for (const w of input.weekly) out.add(w.cleaner_id)
  for (const b of input.bookings) {
    if (b.scheduled_date < input.today) continue
    if (CONFIRMED.includes(b.status)) {
      out.add(b.cleaner_id)
      out.add(b.customer_id)
    } else if (isLiveRequest(b, input.now)) out.add(b.customer_id)
  }
  for (const w of openLooking(input.watches ?? [], input.bookings, input.today)) out.add(w.hostId)
  return out
}

// `past` holds the records before today for the people listed. "none" means nothing is on
// record at all — NOT that they never added anything (a deleted slot leaves no trace).
export function missingRows(input: {
  today: string
  people: Person[]
  upcoming: Set<string>
  pastSlots: { cleaner_id: string; date: string }[]
  // Every booking these people have, in any state.
  bookings: BookingRow[]
}): MissingRow[] {
  const rows = input.people
    .filter((p) => !input.upcoming.has(p.id))
    .map((person): MissingRow => {
      const dates: string[] = []
      let hasRecord = false
      if (person.role === 'cleaner') {
        for (const s of input.pastSlots) if (s.cleaner_id === person.id) { hasRecord = true; dates.push(s.date) }
        for (const b of input.bookings) if (b.cleaner_id === person.id && CONFIRMED.includes(b.status)) { hasRecord = true; dates.push(b.scheduled_date) }
      } else {
        for (const b of input.bookings) {
          if (b.customer_id !== person.id) continue
          hasRecord = true
          if (b.status === 'pending' || CONFIRMED.includes(b.status)) dates.push(b.scheduled_date)
        }
      }
      const past = dates.filter((d) => d < input.today).sort()
      return { person, status: hasRecord ? 'noUpcoming' : 'none', lastDate: past.length ? past[past.length - 1] : null }
    })
  // Newest sign-ups first.
  return rows.sort((a, b) => (b.person.joinedAt ?? '').localeCompare(a.person.joinedAt ?? '') || a.person.name.localeCompare(b.person.name))
}

// A host's usual weekdays (stored as 'sun'…'sat') spelled out, in week order.
export function weekdayDays(days: string[], names: string[]): string {
  return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
    .map((key, i) => (days.includes(key) ? names[i] : null))
    .filter(Boolean)
    .join(', ')
}

/* ------------------------------------------------------------ address bar */

export type CalendarParams = {
  month: string
  day: string | null
  role: RoleFilter
  q: string
  view: AdminView
  user: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (value: string) => UUID.test(value)
export const QUERY_MAX = 60

// Everything in the address bar is untrusted; anything odd falls back to a safe default.
export function parseParams(raw: Record<string, string | string[] | undefined>, today: string): CalendarParams {
  const one = (key: string) => {
    const v = raw[key]
    return (Array.isArray(v) ? v[0] : v) ?? ''
  }
  const day = isDateStr(one('day')) ? one('day') : null
  const month = day ? day.slice(0, 7) : isMonthStr(one('month')) ? one('month') : today.slice(0, 7)
  const role = one('role')
  return {
    month,
    day,
    role: role === 'cleaner' || role === 'host' ? role : 'all',
    q: one('q').slice(0, QUERY_MAX),
    view: one('view') === 'missing' ? 'missing' : 'calendar',
    user: isUuid(one('user')) ? one('user') : null,
  }
}

export function calendarHref(p: CalendarParams, today: string): string {
  const q = new URLSearchParams()
  if (p.view === 'missing') q.set('view', 'missing')
  // A day implies its month. The month is kept on the second tab so "Calendar" returns to it.
  if (p.view === 'calendar' && p.day) q.set('day', p.day)
  else if (p.month !== today.slice(0, 7)) q.set('month', p.month)
  if (p.role !== 'all') q.set('role', p.role)
  if (p.q) q.set('q', p.q)
  if (p.user) q.set('user', p.user)
  const s = q.toString()
  return s ? `/admin/availability?${s}` : '/admin/availability'
}
