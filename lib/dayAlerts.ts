import type { SupabaseClient } from '@supabase/supabase-js'
import { israelToday } from '@/lib/adminAvailability'
import { cleanersInReach, freeOn, loadCleanerSupply, type FreeRows, type ReachRow } from '@/lib/cleanerReach'
import { addDays } from '@/lib/dateMath'
import { openWatches, WATCH_HORIZON_DAYS } from '@/lib/dayWatches'
import { geocodeAddress } from '@/lib/geocode'
import { hostServiceArea } from '@/lib/localities/serviceArea'
import { notify } from '@/lib/notifications'
import { emailCleanerAvailable } from '@/lib/appEmails'

// "Notify me if a cleaner is free on this day": tells a host (bell + email) when a NEW cleaner
// they could be shown becomes free on a day they asked about. Run by the half-hourly job and
// right after a cleaner adds free time. Each watched day alerts once: whoever marks it first
// sends, so two runs at the same moment can't tell the host twice. One message per host per
// run, listing the days. SERVER ONLY, service-role client.

type WatchRow = { id: string; host_id: string; day: string; flex_group: string | null; notify: boolean; seen_cleaner_ids: string[] | null; notified_at: string | null }
type HostRow = { id: string; status: string | null; address: string | null; lat: number | null; lng: number | null }
type BookingRow = { customer_id: string; cleaner_id: string; scheduled_date: string; status: string; clean_group_id: string | null }

const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false })

// Where this host is, if they can be matched at all (approved, area open, a placeable address).
export async function hostPlace(admin: SupabaseClient, host: HostRow): Promise<{ lat: number; lng: number } | null> {
  if (host.status === 'pending' || host.status === 'rejected') return null
  const address = host.address?.trim()
  if (!address) return null
  if ((await hostServiceArea(admin, host.id)).state === 'closed') return null
  if (host.lat != null && host.lng != null) return { lat: host.lat, lng: host.lng }
  return geocodeAddress(address)
}

// Who is free for this host on each of these days, ignoring the clock.
export function freeForHost(days: string[], place: { lat: number; lng: number }, supply: { cleaners: ReachRow[]; free: FreeRows }): Map<string, string[]> {
  const reach = cleanersInReach(supply.cleaners, place)
  return new Map(days.map((d) => [d, freeOn(d, reach, supply.free)]))
}

// `days` limits the run to those dates (a cleaner just added free time on one). Returns how many
// hosts were told. Throws on a failed read.
export async function sendDayAlerts(admin: SupabaseClient, days?: string[], now: Date = new Date()): Promise<number> {
  const today = israelToday(now)
  let armedQuery = admin.from('host_day_watches').select('host_id').eq('notify', true).is('notified_at', null).gte('day', today)
  if (days) armedQuery = armedQuery.in('day', days)
  const { data: armed, error } = await armedQuery.limit(2000)
  // Also the normal answer before migration 0054 has been applied.
  if (error || !armed || armed.length === 0) return 0
  const hostIds = Array.from(new Set((armed as { host_id: string }[]).map((r) => r.host_id)))

  // Every upcoming watch of those hosts, and their cleans: one confirmed from a flexible set
  // closes it even after that day has passed, so bookings are read from further back.
  const [watchRes, hostRes, bookingRes] = await Promise.all([
    admin.from('host_day_watches').select('id, host_id, day, flex_group, notify, seen_cleaner_ids, notified_at').in('host_id', hostIds).gte('day', today).limit(5000),
    admin.from('customers').select('id, status, address, lat, lng').in('id', hostIds),
    admin.from('bookings').select('customer_id, cleaner_id, scheduled_date, status, clean_group_id').in('customer_id', hostIds).gte('scheduled_date', addDays(today, -WATCH_HORIZON_DAYS)).limit(5000),
  ])
  const failed = watchRes.error ?? hostRes.error ?? bookingRes.error
  if (failed) throw new Error(failed.message)
  const watches = (watchRes.data ?? []) as WatchRow[]
  const bookings = (bookingRes.data ?? []) as BookingRow[]
  const wanted = Array.from(new Set(watches.map((w) => w.day))).filter((d) => !days || days.includes(d))
  const supply = await loadCleanerSupply(admin, wanted)
  const clock = CLOCK.format(now)

  let told = 0
  for (const host of (hostRes.data ?? []) as HostRow[]) {
    const mine = bookings.filter((b) => b.customer_id === host.id)
    const confirmed = mine
      .filter((b) => b.status === 'accepted' || b.status === 'completed')
      .map((b) => ({ date: b.scheduled_date, groupId: b.clean_group_id }))
    const due = openWatches(
      watches.filter((w) => w.host_id === host.id).map((w) => ({ ...w, date: w.day, group: w.flex_group })),
      confirmed,
      today,
    ).filter((w) => w.notify && !w.notified_at && wanted.includes(w.date))
    if (due.length === 0) continue
    const place = await hostPlace(admin, host)
    if (!place) continue
    const reach = cleanersInReach(supply.cleaners, place)

    const ready = due.filter((w) => {
      // A cleaner this host already asked (or booked, or was turned down by) that day isn't news.
      const known = new Set([
        ...(w.seen_cleaner_ids ?? []),
        ...mine.filter((b) => b.scheduled_date === w.date).map((b) => b.cleaner_id),
      ])
      return freeOn(w.date, reach, supply.free, w.date === today ? clock : undefined).some((id) => !known.has(id))
    })
    if (ready.length === 0) continue

    // Claim first, then tell: only the run that marks a watch may send about it.
    const { data: claimed, error: claimError } = await admin
      .from('host_day_watches')
      .update({ notified_at: now.toISOString() })
      .in('id', ready.map((w) => w.id))
      .is('notified_at', null)
      .select('day')
    if (claimError) throw new Error(claimError.message)
    const dates = ((claimed ?? []) as { day: string }[]).map((r) => r.day).sort()
    if (dates.length === 0) continue
    told++
    await notify(admin, {
      userId: host.id,
      kind: 'cleaner_available',
      data: { date: dates[0], more: dates.length - 1 },
      href: `/browse?day=${dates[0]}`,
    })
    await emailCleanerAvailable(admin, { hostId: host.id, dates })
  }
  return told
}
