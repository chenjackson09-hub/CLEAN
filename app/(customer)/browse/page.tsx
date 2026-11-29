import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentUser } from '@/lib/supabase/server'
import { HostCalendar } from './HostCalendar'
import { WaitlistNotice } from './WaitlistNotice'
import { ComingSoonBanner } from './ComingSoonNotice'
import { fetchCindyVerified } from '@/lib/cindyVerified'
import { fetchExperienceRanges } from '@/lib/experience'
import { onlyListed } from '@/lib/listing'
import { hostServiceArea } from '@/lib/localities/serviceArea'
import { sortCleaners } from '@/lib/cleanerSearch'
import { isDateStr } from '@/lib/dateMath'
import { israelToday } from '@/lib/adminAvailability'
import { WATCH_HORIZON_DAYS } from '@/lib/dayWatches'
import { geocodeAddress } from '@/lib/geocode'
import { cleanersInReach } from '@/lib/cleanerReach'
import { fetchHostDayAlerts } from '@/lib/hostDayAlerts'
import { extractArea } from '@/lib/bookingArea'
import { fetchCleanerAreas } from '@/lib/localities/areaNames'
import type { CleanerResult } from '@/lib/types/cleaner'
import { closedReasonFor, type DayAvailEntry, type HostBooking, type HostBookingStatus, type RebookInfo } from '@/lib/hostCalendar'

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// The host's schedule: one calendar showing, per day, the host's own booked
// cleans and requests plus how many cleaners are free, with a sheet per day to
// see who's booked / asked / free and to send requests. This page only gathers
// the data; HostCalendar owns the interaction.
export default async function BrowsePage(props: { searchParams?: Promise<{ rebook?: string; day?: string }> }) {
  const searchParams = await props.searchParams;
  const admin = createAdminClient()

  // The customer's location comes from their profile, not a search field — we
  // read the address they saved (and its geocoded coords) on /profile.
  const user = await getCurrentUser()
  const { data: customer } = user
    ? await admin
        .from('customers')
        .select('address, lat, lng')
        .eq('id', user.id)
        .single<{ address: string | null; lat: number | null; lng: number | null }>()
    : { data: null }

  // Approval gate, queried separately from the address/lat/lng fetch above so
  // that a stale schema cache or not-yet-run migration on this one column
  // can't take down the address lookup too. Fail OPEN: only gate when we
  // positively know the customer isn't approved — anything else (query
  // error, no row, column missing) falls through to normal browsing so an
  // infra hiccup here can never lock out an already-working customer.
  const { data: statusRow } = user
    ? await admin.from('customers').select('status').eq('id', user.id).single<{ status: string | null }>()
    : { data: null }
  const isPendingApproval = statusRow?.status === 'pending' || statusRow?.status === 'rejected'

  if (user && isPendingApproval) {
    const { data: profile } = await admin.from('profiles').select('full_name').eq('id', user.id).single()
    const firstName = (profile?.full_name ?? '').trim().split(' ')[0] ?? ''
    return (
      <div className="max-w-3xl mx-auto">
        <WaitlistNotice name={firstName} />
      </div>
    )
  }

  // Service-area gate: the app only operates in communities an admin has opened.
  // Decided from the host's chosen locality (fails open — see hostServiceArea).
  // A host in a closed area still sees their own calendar and bookings (so nothing
  // they already arranged disappears); they just can't find cleaners or request new
  // cleans — the search below is skipped and createBooking refuses too.
  const area = user ? await hostServiceArea(admin, user.id) : ({ state: 'open' } as const)
  const areaClosed = area.state === 'closed'

  // Today in Israel, not on the server's clock — the same date the save actions check against.
  const todayStr = israelToday()
  const [ty, tm, td] = todayStr.split('-').map(Number)
  const today = new Date(ty, tm - 1, td)

  // ── The host's own bookings (pending / accepted / past), for the day markers ──
  const since = new Date(today)
  since.setDate(since.getDate() - WATCH_HORIZON_DAYS)
  const { data: bookingRows } = user
    ? await admin
        .from('bookings')
        .select('id, cleaner_id, scheduled_date, scheduled_start, duration_hours, status, response_deadline, responded_at, clean_group_id')
        .eq('customer_id', user.id)
        .gte('scheduled_date', ymd(since))
        .order('scheduled_date')
        .limit(400)
        .returns<{
          id: string; cleaner_id: string; scheduled_date: string; scheduled_start: string; duration_hours: number
          status: HostBookingStatus; response_deadline: string; responded_at: string | null; clean_group_id: string | null
        }[]>()
    : { data: null }
  // The block a booking consumed (migration 0035) is read on its own so a not-yet-
  // applied migration can never take the calendar down — it just shows start times.
  const { data: slotRows } = user
    ? await admin
        .from('bookings')
        .select('id, slot_start, slot_end')
        .eq('customer_id', user.id)
        .gte('scheduled_date', ymd(since))
        .returns<{ id: string; slot_start: string | null; slot_end: string | null }[]>()
    : { data: null }
  // Why a request was closed (status_reason 0033, cancelled_by 0036) — read on its
  // own so a missing column just means a less specific reason.
  const { data: reasonRows } = user
    ? await admin
        .from('bookings')
        .select('id, status_reason, cancelled_by')
        .eq('customer_id', user.id)
        .in('status', ['declined', 'cancelled'])
        .gte('scheduled_date', ymd(since))
        .returns<{ id: string; status_reason: string | null; cancelled_by: 'host' | 'cleaner' | null }[]>()
    : { data: null }
  const reasonById = new Map((reasonRows ?? []).map(r => [r.id, r]))
  const slotById = new Map((slotRows ?? []).map(r => [r.id, r]))
  const bookingCleanerIds = Array.from(new Set((bookingRows ?? []).map(b => b.cleaner_id)))
  const { data: bookingCleanerProfiles } = bookingCleanerIds.length
    ? await admin.from('profiles').select('id, full_name').in('id', bookingCleanerIds)
    : { data: [] as { id: string; full_name: string | null }[] }
  const bookingNameById = new Map((bookingCleanerProfiles ?? []).map(p => [p.id, p.full_name ?? 'Cleaner']))
  const now = Date.now()
  const myBookings: HostBooking[] = (bookingRows ?? []).map(b => ({
    id: b.id,
    date: b.scheduled_date,
    start: b.scheduled_start.slice(0, 5),
    durationHours: b.duration_hours,
    // A pending request past its 24h deadline is effectively declined.
    status: b.status === 'pending' && new Date(b.response_deadline).getTime() < now ? 'declined' : b.status,
    cleanerId: b.cleaner_id,
    cleanerName: bookingNameById.get(b.cleaner_id) ?? 'Cleaner',
    groupId: b.clean_group_id,
    slotStart: slotById.get(b.id)?.slot_start ?? null,
    slotEnd: slotById.get(b.id)?.slot_end ?? null,
    closedReason: closedReasonFor({
      status: b.status,
      pendingExpired: b.status === 'pending' && new Date(b.response_deadline).getTime() < now,
      respondedAt: b.responded_at,
      responseDeadline: b.response_deadline,
      cancelledBy: reasonById.get(b.id)?.cancelled_by ?? null,
      statusReason: reasonById.get(b.id)?.status_reason ?? null,
    }),
  }))

  // "Find another cleaner": reopen one of the host's own cancelled requests. Read
  // on its own (admin client, scoped to this host) so it can never break the page.
  let rebook: RebookInfo | undefined
  if (user && searchParams?.rebook) {
    const { data: old } = await admin
      .from('bookings')
      .select('id, cleaner_id, scheduled_date, scheduled_start, duration_hours, address, notes, cleaning_type, extras, pets_present, host_present')
      .eq('id', searchParams.rebook)
      .eq('customer_id', user.id)
      .eq('status', 'cancelled')
      .maybeSingle<{
        id: string; cleaner_id: string; scheduled_date: string; scheduled_start: string; duration_hours: number
        address: string | null; notes: string | null; cleaning_type: 'regular' | 'deep' | null
        extras: string[] | null; pets_present: boolean | null; host_present: boolean | null
      }>()
    if (old) {
      const { data: who } = await admin.from('profiles').select('full_name').eq('id', old.cleaner_id).maybeSingle<{ full_name: string | null }>()
      rebook = {
        bookingId: old.id,
        date: old.scheduled_date,
        cleanerId: old.cleaner_id,
        cleanerName: who?.full_name ?? '',
        address: old.address,
        duration: old.duration_hours,
        prefill: {
          startTime: old.scheduled_start.slice(0, 5),
          notes: old.notes ?? '',
          cleaningType: old.cleaning_type ?? undefined,
          extras: old.extras ?? [],
          petsPresent: old.pets_present,
          hostPresent: old.host_present,
        },
      }
    }
  }

  const locationQuery = customer?.address?.trim() ?? ''
  // The customer has a usable location when they've saved an address.
  const hasLocation = !!locationQuery

  let cleaners: CleanerResult[] = []
  const dayAvail: Record<string, DayAvailEntry[]> = {}
  // True when the saved address can't be resolved to coordinates — distinct from
  // "resolved fine but no cleaner covers it".
  let locationError = false

  if (hasLocation && !areaClosed) {
    // Window: today through ~4 months out. Weekly availability repeats by weekday
    // so it needs no date range; only specific-date rows are range-bounded.
    const HEAT_DAYS = 120
    const end = new Date(today)
    end.setDate(end.getDate() + HEAT_DAYS)

    // Use admin client so RLS doesn't block reading availability or cleaners.
    const [{ data: weeklyRows }, { data: cleanerRows }] = await Promise.all([
      admin
        .from('cleaner_weekly_availability')
        .select('cleaner_id, day_of_week, start_time, end_time')
        .limit(500),
      admin
        .from('cleaners')
        .select('id, address, bio, service_types, hourly_rate, years_experience, languages, location, service_radius_km, rating_avg, rating_count, min_hours, max_hours')
        .eq('status', 'approved')
        .limit(500),
    ])

    // Hosts only see a cleaner who is "listed": a photo and a rate (and, below, a day to book).
    let base = await onlyListed(admin, cleanerRows ?? [])

    // Location filter: keep only cleaners whose service radius covers the
    // customer's location. A cleaner with no saved location can't be shown to
    // cover it, so they're excluded. Prefer the coords saved with the profile
    // address; geocode only as a fallback (e.g. a row saved before geocoding ran).
    let distanceById = new Map<string, number>()
    const customerLoc =
      customer?.lat != null && customer?.lng != null
        ? { lat: customer.lat, lng: customer.lng }
        : await geocodeAddress(locationQuery)
    if (!customerLoc) {
      base = []
      locationError = true
    } else {
      distanceById = cleanersInReach(base, customerLoc)
      base = base.filter(c => distanceById.has(c.id))
    }
    const inRange = new Set(base.map(c => c.id))

    if (inRange.size > 0) {
      const ids = Array.from(inRange)
      const [{ data: dateRows }, { data: profileRows }] = await Promise.all([
        admin
          .from('cleaner_availability')
          .select('cleaner_id, date, start_time, end_time')
          .in('cleaner_id', ids)
          .gte('date', todayStr)
          .lte('date', ymd(end))
          .limit(5000),
        admin.from('profiles').select('id, full_name, avatar_url').in('id', ids),
      ])
      const profileMap = new Map((profileRows ?? []).map(p => [p.id, p]))
      const verified = await fetchCindyVerified(admin, 'cleaners', ids)
      const experienceRanges = await fetchExperienceRanges(admin, ids)
      const towns = await fetchCleanerAreas(admin, ids)

      // Every in-range cleaner once (nearest first); a day's list just points at them.
      cleaners = sortCleaners(
        base.map(c => {
          const p = profileMap.get(c.id)
          return {
            id: c.id,
            full_name: p?.full_name ?? 'Cleaner',
            avatar_url: p?.avatar_url ?? null,
            bio: c.bio ?? '',
            service_types: (c.service_types ?? []) as string[],
            hourly_rate: c.hourly_rate ?? 0,
            years_experience: c.years_experience ?? 0,
            languages: (c.languages ?? []) as string[],
            area: towns.get(c.id)?.he ?? extractArea((c as { address?: string | null }).address ?? '') ?? undefined,
            area_en: towns.get(c.id)?.en,
            distance_km: distanceById.get(c.id) ?? 0,
            rating_avg: (c as { rating_avg?: number | null }).rating_avg ?? null,
            rating_count: (c as { rating_count?: number }).rating_count ?? 0,
            min_hours: (c as { min_hours?: number | null }).min_hours ?? null,
            max_hours: (c as { max_hours?: number | null }).max_hours ?? null,
            cindy_verified: verified.has(c.id),
            experience_range: experienceRanges.get(c.id) ?? null,
          } satisfies CleanerResult
        }),
        'distance_asc',
      )

      // cleaner → weekday / date → slots
      const weeklyMap = new Map<string, Map<number, { start: string; end: string }[]>>()
      for (const row of weeklyRows ?? []) {
        if (!inRange.has(row.cleaner_id)) continue
        const m = weeklyMap.get(row.cleaner_id) ?? new Map()
        m.set(row.day_of_week, [...(m.get(row.day_of_week) ?? []), { start: row.start_time.slice(0, 5), end: row.end_time.slice(0, 5) }])
        weeklyMap.set(row.cleaner_id, m)
      }
      const dateMap = new Map<string, Map<string, { start: string; end: string }[]>>()
      for (const row of dateRows ?? []) {
        const m = dateMap.get(row.cleaner_id) ?? new Map()
        m.set(row.date, [...(m.get(row.date) ?? []), { start: row.start_time.slice(0, 5), end: row.end_time.slice(0, 5) }])
        dateMap.set(row.cleaner_id, m)
      }

      for (let i = 0; i <= HEAT_DAYS; i++) {
        const d = new Date(today)
        d.setDate(d.getDate() + i)
        const ds = ymd(d)
        const entries: DayAvailEntry[] = []
        for (const c of cleaners) {
          const raw = [...(weeklyMap.get(c.id)?.get(d.getDay()) ?? []), ...(dateMap.get(c.id)?.get(ds) ?? [])]
          if (raw.length === 0) continue
          // De-dup (weekly + specific-date can overlap) and sort for a stable label.
          const seen = new Set<string>()
          const slots = raw
            .filter(s => {
              const k = `${s.start}-${s.end}`
              if (seen.has(k)) return false
              seen.add(k)
              return true
            })
            .sort((a, b) => a.start.localeCompare(b.start))
          entries.push({ id: c.id, slots })
        }
        if (entries.length > 0) dayAvail[ds] = entries
      }
    }
  }

  // The days the host saved or asked to be told about. Null before migration 0054, and then
  // the calendar simply doesn't offer notifications.
  const alerts = user ? await fetchHostDayAlerts(admin, user.id, todayStr) : null
  // An alert's link opens the day it is about.
  const openDay = searchParams?.day && isDateStr(searchParams.day) && searchParams.day >= todayStr ? searchParams.day : undefined

  return (
    // A fixed-height column (the viewport minus the header) so the whole month,
    // its key and the controls fit on screen with no scrolling.
    <div className="max-w-3xl mx-auto flex flex-col h-[calc(100dvh-8rem-var(--sab))] min-h-[28rem]">
      {area.state === 'closed' && <ComingSoonBanner nameHe={area.nameHe} nameEn={area.nameEn} />}
      <HostCalendar
        areaClosed={areaClosed}
        todayStr={todayStr}
        hasLocation={hasLocation}
        locationError={locationError}
        location={locationQuery}
        cleaners={cleaners}
        dayAvail={dayAvail}
        bookings={myBookings}
        rebook={rebook}
        alerts={alerts}
        openDay={openDay}
      />
    </div>
  )
}
