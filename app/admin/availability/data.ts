import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdmin } from '@/app/admin/requireAdmin'
import { fetchCleanerAreas, fetchCustomerAreas } from '@/lib/localities/areaNames'
import { fetchUnfinishedIds } from '@/lib/onboarding/unfinished'
import {
  addDays, buildBlocks, israelToday, missingRows, monthRange, upcomingPersonIds,
  type Block, type BookingRow, type MissingRow, type Person, type PersonRole, type SlotRow, type WatchRow, type WeeklyRow,
} from '@/lib/adminAvailability'

// All database reads behind /admin/availability. READ-ONLY: nothing here writes.
// Every exported loader checks for an admin itself before using the service-role client.
// Only names, pictures, role, approval, town and sign-up date are read about a person —
// never an email, phone number, street address or booking notes.

export class NotAdminError extends Error {
  constructor() {
    super('Not authorised')
    this.name = 'NotAdminError'
  }
}

async function adminClient(): Promise<SupabaseClient> {
  if (!(await isAdmin())) throw new NotAdminError()
  return createAdminClient()
}

const PAGE = 1000
const CHUNK = 200

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

// Reads every row, 1000 at a time. A failed read throws: an empty calendar must never be
// shown when the truth is "we couldn't load it".
async function readAll<T>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const out: T[] = []
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await page(start, start + PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if ((data ?? []).length < PAGE) return out
  }
}

async function inChunks<T>(ids: string[], read: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...(await read(ids.slice(i, i + CHUNK))))
  return out
}

const BOOKING_COLUMNS = 'id, customer_id, cleaner_id, scheduled_date, scheduled_start, duration_hours, status, response_deadline, slot_start, slot_end, clean_group_id'
const SHOWN_STATUSES = ['pending', 'accepted', 'completed']

// The days hosts saved while looking for a cleaner. A database without migration 0054 has
// no such table, which is the one failure that means "none"; anything else throws.
async function readWatches(admin: SupabaseClient, from: string, to: string, hostId?: string): Promise<WatchRow[]> {
  const out: WatchRow[] = []
  for (let start = 0; ; start += PAGE) {
    let query = admin.from('host_day_watches').select('id, host_id, day, flex_group').gte('day', from).lte('day', to)
    if (hostId) query = query.eq('host_id', hostId)
    const { data, error } = await query.order('id').range(start, start + PAGE - 1)
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') return []
      throw new Error(error.message)
    }
    out.push(...((data ?? []) as WatchRow[]))
    if ((data ?? []).length < PAGE) return out
  }
}

// A clean confirmed from a flexible set answers the whole set, even when its day is outside
// the dates being read — so those cleans are fetched as well. Nothing outside the range is
// ever drawn.
async function answeringBookings(admin: SupabaseClient, watches: WatchRow[], from: string, to: string): Promise<BookingRow[]> {
  const groups = Array.from(new Set(watches.flatMap((w) => (w.flex_group ? [w.flex_group] : []))))
  const rows = await inChunks(groups, (chunk) =>
    readAll<BookingRow>((a, b) =>
      admin.from('bookings').select(BOOKING_COLUMNS).in('clean_group_id', chunk).in('status', ['accepted', 'completed']).order('id').range(a, b),
    ),
  )
  return rows.filter((r) => r.scheduled_date < from || r.scheduled_date > to)
}

type RoleRow = { id: string; status: string | null }

// Turns cleaners/customers rows into people. `listedOnly` leaves out suspended, rejected and
// unfinished sign-ups (the calendar and the missing list).
async function toPeople(admin: SupabaseClient, cleaners: RoleRow[], hosts: RoleRow[], listedOnly: boolean): Promise<Person[]> {
  const unfinished = listedOnly ? await fetchUnfinishedIds(admin) : new Set<string>()
  const keep = (r: RoleRow) => !listedOnly || (!unfinished.has(r.id) && ['approved', 'pending'].includes(r.status ?? 'approved'))
  const rows: (RoleRow & { role: PersonRole })[] = [
    ...cleaners.filter(keep).map((r) => ({ ...r, role: 'cleaner' as const })),
    ...hosts.filter(keep).map((r) => ({ ...r, role: 'host' as const })),
  ]
  if (rows.length === 0) return []

  const ids = rows.map((r) => r.id)
  const [profiles, cleanerAreas, hostAreas] = await Promise.all([
    inChunks(ids, (chunk) =>
      readAll<{ id: string; full_name: string | null; avatar_url: string | null; created_at: string | null }>((a, b) =>
        admin.from('profiles').select('id, full_name, avatar_url, created_at').in('id', chunk).order('id').range(a, b),
      ),
    ),
    fetchCleanerAreas(admin, rows.filter((r) => r.role === 'cleaner').map((r) => r.id)),
    fetchCustomerAreas(admin, rows.filter((r) => r.role === 'host').map((r) => r.id)),
  ])
  const byId = new Map(profiles.map((p) => [p.id, p]))

  return rows.map((r) => {
    const profile = byId.get(r.id)
    return {
      id: r.id,
      role: r.role,
      name: profile?.full_name ?? '',
      avatarUrl: profile?.avatar_url ?? null,
      approval: (r.status ?? 'approved') as Person['approval'],
      town: (r.role === 'cleaner' ? cleanerAreas : hostAreas).get(r.id) ?? null,
      joinedAt: profile?.created_at ? israelToday(new Date(profile.created_at)) : null,
    }
  })
}

async function allListedPeople(admin: SupabaseClient): Promise<Person[]> {
  const [cleaners, hosts] = await Promise.all([
    readAll<RoleRow>((a, b) => admin.from('cleaners').select('id, status').order('id').range(a, b)),
    readAll<RoleRow>((a, b) => admin.from('customers').select('id, status').order('id').range(a, b)),
  ])
  return toPeople(admin, cleaners, hosts, true)
}

async function upcomingRecords(admin: SupabaseClient, today: string) {
  const [slots, weekly, bookings, watches] = await Promise.all([
    readAll<{ cleaner_id: string; date: string }>((a, b) =>
      admin.from('cleaner_availability').select('id, cleaner_id, date').gte('date', today).order('id').range(a, b),
    ),
    readAll<WeeklyRow>((a, b) =>
      admin.from('cleaner_weekly_availability').select('id, cleaner_id, day_of_week, start_time, end_time').order('id').range(a, b),
    ),
    readAll<BookingRow>((a, b) =>
      admin.from('bookings').select(BOOKING_COLUMNS).gte('scheduled_date', today).in('status', SHOWN_STATUSES).order('id').range(a, b),
    ),
    readWatches(admin, today, '2999-12-31'),
  ])
  const answered = await answeringBookings(admin, watches, today, '2999-12-31')
  return { slots, weekly, bookings: [...bookings, ...answered], watches }
}

export type MissingCounts = Record<PersonRole, number>

// How many people of each role have nothing coming up (the number on the second tab).
export async function loadMissingCounts(today: string): Promise<MissingCounts> {
  const admin = await adminClient()
  const [people, records] = await Promise.all([allListedPeople(admin), upcomingRecords(admin, today)])
  const upcoming = upcomingPersonIds({ today, now: Date.now(), ...records })
  const counts: MissingCounts = { cleaner: 0, host: 0 }
  for (const p of people) if (!upcoming.has(p.id)) counts[p.role] += 1
  return counts
}

export async function loadMissing(today: string): Promise<MissingRow[]> {
  const admin = await adminClient()
  const [people, records] = await Promise.all([allListedPeople(admin), upcomingRecords(admin, today)])
  const upcoming = upcomingPersonIds({ today, now: Date.now(), ...records })
  const missing = people.filter((p) => !upcoming.has(p.id))

  // History is read only for the people on this list.
  const cleanerIds = missing.filter((p) => p.role === 'cleaner').map((p) => p.id)
  const hostIds = missing.filter((p) => p.role === 'host').map((p) => p.id)
  const [pastSlots, cleanerBookings, hostBookings] = await Promise.all([
    inChunks(cleanerIds, (chunk) =>
      readAll<{ cleaner_id: string; date: string }>((a, b) =>
        admin.from('cleaner_availability').select('id, cleaner_id, date').in('cleaner_id', chunk).lt('date', today).order('id').range(a, b),
      ),
    ),
    inChunks(cleanerIds, (chunk) =>
      readAll<BookingRow>((a, b) => admin.from('bookings').select(BOOKING_COLUMNS).in('cleaner_id', chunk).order('id').range(a, b)),
    ),
    inChunks(hostIds, (chunk) =>
      readAll<BookingRow>((a, b) => admin.from('bookings').select(BOOKING_COLUMNS).in('customer_id', chunk).order('id').range(a, b)),
    ),
  ])

  return missingRows({
    today,
    people: missing,
    upcoming,
    pastSlots,
    // A booking can come back from both queries; the rules only ask "is there one".
    bookings: [...cleanerBookings, ...hostBookings],
  })
}

export type RangeData = { people: Person[]; blocks: Block[] }

// Only what falls between `from` and `to`, and only the people who appear in it.
export async function loadRange(from: string, to: string): Promise<RangeData> {
  const admin = await adminClient()
  const [slots, weekly, bookings, watches] = await Promise.all([
    readAll<SlotRow>((a, b) =>
      admin.from('cleaner_availability').select('id, cleaner_id, date, start_time, end_time').gte('date', from).lte('date', to).order('id').range(a, b),
    ),
    readAll<WeeklyRow>((a, b) =>
      admin.from('cleaner_weekly_availability').select('id, cleaner_id, day_of_week, start_time, end_time').order('id').range(a, b),
    ),
    readAll<BookingRow>((a, b) =>
      admin.from('bookings').select(BOOKING_COLUMNS).gte('scheduled_date', from).lte('scheduled_date', to).in('status', SHOWN_STATUSES).order('id').range(a, b),
    ),
    readWatches(admin, from, to),
  ])
  const answered = await answeringBookings(admin, watches, from, to)
  const blocks = buildBlocks({ from, to, now: Date.now(), slots, weekly, bookings: [...bookings, ...answered], watches })

  const ids = Array.from(new Set(blocks.map((b) => b.personId)))
  const roleRows = (table: 'cleaners' | 'customers') =>
    inChunks(ids, (chunk) => readAll<RoleRow>((a, b) => admin.from(table).select('id, status').in('id', chunk).order('id').range(a, b)))
  const [cleaners, hosts] = await Promise.all([roleRows('cleaners'), roleRows('customers')])
  const people = await toPeople(admin, cleaners, hosts, true)
  const listed = new Set(people.map((p) => p.id))
  return { people, blocks: blocks.filter((b) => listed.has(b.personId)) }
}

export type UsualDays = { days: string[]; flexible: boolean; hours: number | null }

export type PersonAvailability = {
  person: Person
  month: string
  monthBlocks: Block[]
  upcoming: Block[]
  status: 'upcoming' | 'noUpcoming' | 'none'
  usual: UsualDays | null
}

// How far ahead the person panel lists dates.
const UPCOMING_DAYS = 366

// One person's own dates: the month on screen plus what is coming up. Includes the notes a
// cleaner wrote on a slot (shown nowhere else in this feature). Null = no such host/cleaner.
export async function loadPerson(userId: string, month: string): Promise<PersonAvailability | null> {
  const admin = await adminClient()
  const roleRow = async (table: 'cleaners' | 'customers') => {
    const { data, error } = await admin.from(table).select('id, status').eq('id', userId).maybeSingle()
    if (error) throw new Error(error.message)
    return data as RoleRow | null
  }
  const [cleaner, host] = await Promise.all([roleRow('cleaners'), roleRow('customers')])
  if (!cleaner && !host) return null
  // A cleaner account can have a stray host row; the cleaner side is the real one.
  const [person] = await toPeople(admin, cleaner ? [cleaner] : [], !cleaner && host ? [host] : [], false)
  const isCleaner = person.role === 'cleaner'
  const today = israelToday()
  const range = monthRange(month)
  const horizon = addDays(today, UPCOMING_DAYS)
  const column = isCleaner ? 'cleaner_id' : 'customer_id'

  const read = async (from: string, to: string) => {
    const [slots, weekly, bookings, watches] = await Promise.all([
      isCleaner
        ? readAll<SlotRow>((a, b) =>
            admin.from('cleaner_availability').select('id, cleaner_id, date, start_time, end_time, note').eq('cleaner_id', userId).gte('date', from).lte('date', to).order('id').range(a, b),
          )
        : Promise.resolve([] as SlotRow[]),
      isCleaner
        ? readAll<WeeklyRow>((a, b) =>
            admin.from('cleaner_weekly_availability').select('id, cleaner_id, day_of_week, start_time, end_time').eq('cleaner_id', userId).order('id').range(a, b),
          )
        : Promise.resolve([] as WeeklyRow[]),
      readAll<BookingRow>((a, b) =>
        admin.from('bookings').select(BOOKING_COLUMNS).eq(column, userId).gte('scheduled_date', from).lte('scheduled_date', to).in('status', SHOWN_STATUSES).order('id').range(a, b),
      ),
      isCleaner ? Promise.resolve([] as WatchRow[]) : readWatches(admin, from, to, userId),
    ])
    const answered = await answeringBookings(admin, watches, from, to)
    return buildBlocks({ from, to, now: Date.now(), slots, weekly, bookings: [...bookings, ...answered], watches }).filter((b) => b.personId === userId)
  }

  const [monthBlocks, upcoming] = await Promise.all([read(range.from, range.to), read(today, horizon)])

  let status: PersonAvailability['status'] = 'upcoming'
  if (upcoming.length === 0) {
    const [anyBooking, anySlot] = await Promise.all([
      admin.from('bookings').select('id').eq(column, userId).in('status', isCleaner ? ['accepted', 'completed'] : ['pending', 'accepted', 'completed', 'declined', 'cancelled']).limit(1),
      isCleaner ? admin.from('cleaner_availability').select('id').eq('cleaner_id', userId).limit(1) : Promise.resolve({ data: [], error: null }),
    ])
    if (anyBooking.error || anySlot.error) throw new Error((anyBooking.error ?? anySlot.error)!.message)
    status = (anyBooking.data?.length ?? 0) + (anySlot.data?.length ?? 0) > 0 ? 'noUpcoming' : 'none'
  }

  let usual: UsualDays | null = null
  if (!isCleaner) {
    // Separate and optional: a database without migration 0045 just shows nothing here.
    const { data } = await admin.from('customers').select('preferred_days, days_flexible, typical_hours').eq('id', userId).maybeSingle()
    const row = data as { preferred_days: string[] | null; days_flexible: boolean | null; typical_hours: number | string | null } | null
    if (row && ((row.preferred_days?.length ?? 0) > 0 || row.days_flexible || row.typical_hours)) {
      usual = { days: row.preferred_days ?? [], flexible: !!row.days_flexible, hours: row.typical_hours ? Number(row.typical_hours) : null }
    }
  }

  return { person, month, monthBlocks, upcoming, status, usual }
}
