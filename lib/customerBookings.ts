import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { BookingResult } from '@/lib/types/booking'
import type { CustomerHomeInfo } from '@/lib/bookingSummary'
import { closedReasonFor } from '@/lib/hostCalendar'
import { fetchCleanerAreas, fetchCustomerAreas } from '@/lib/localities/areaNames'
import { extractArea } from '@/lib/bookingArea'

// Shared by /bookings and /home so the two pages' booking data can't drift —
// same query, same cleaner-profile join, same rating lookup, same "expired
// pending request reads as declined" mapping.
export async function fetchCustomerBookingResults(userId: string): Promise<BookingResult[]> {
  const supabase = await createClient()

  const { data: rawBookings } = await supabase
    .from('bookings')
    .select('id, service_type, scheduled_date, scheduled_start, duration_hours, duration_flexible, address, notes, status, response_deadline, responded_at, cleaner_id, cleaner_modified, customer_ack_inactive, cleaning_type, extras, pets_present, host_present, created_at')
    .eq('customer_id', userId)
    .order('created_at', { ascending: false })

  // Migration-0033 columns, read in their own query so an un-applied
  // migration can never break the bookings pages (the result just comes back
  // empty and no notices/reasons show).
  const { data: scheduleRows } = await supabase
    .from('bookings')
    .select('id, status_reason, availability_notice')
    .eq('customer_id', userId)
  const scheduleMap = new Map((scheduleRows ?? []).map(r => [r.id as string, r]))

  // Migration-0036 cancellation record, likewise isolated.
  type CancelRow = {
    id: string
    cancelled_by: 'host' | 'cleaner' | null
    cancelled_at: string | null
    cancellation_reason: string | null
    cancellation_message: string | null
    cancelled_from_status: 'pending' | 'accepted' | null
  }
  const { data: cancelRows } = await supabase
    .from('bookings')
    .select('id, cancelled_by, cancelled_at, cancellation_reason, cancellation_message, cancelled_from_status')
    .eq('customer_id', userId)
    .eq('status', 'cancelled')
  const cancelMap = new Map(((cancelRows ?? []) as CancelRow[]).map(r => [r.id, r]))

  const now = Date.now()

  // The customer's own ratings (rater_id = user.id), keyed by the CLEAN (booking)
  // they were left for — each completed clean is rated on its own. RLS lets a
  // rater read their own rows.
  const { data: myRatings } = await supabase
    .from('ratings')
    .select('booking_id, score')
    .eq('rater_id', userId)
  const ratingMap = Object.fromEntries((myRatings ?? []).map(r => [r.booking_id, r.score]))
  // The written part is read on its own so a missing column can never cost the stars.
  const { data: myReviews } = await supabase.from('ratings').select('booking_id, review_text').eq('rater_id', userId)
  const reviewMap = Object.fromEntries((myReviews ?? []).map(r => [r.booking_id, r.review_text as string | null]))

  // The customer's own home/pet snapshot, for every booking's "Your home"/
  // "Pets" rows in the shared BookingRequestSummary (see lib/bookingSummary.ts)
  // — it's the same one row regardless of which booking is being viewed.
  const { data: homeRow } = await supabase
    .from('customers')
    .select('dwelling_type, bedrooms, num_rooms, bathrooms, pet_types, num_pets')
    .eq('id', userId)
    .single<CustomerHomeInfo>()

  const cleanerIds = Array.from(new Set((rawBookings ?? []).map(b => b.cleaner_id)))

  // Read cleaner profiles + rate with the service-role client: RLS prevents a
  // customer's session from reading other users' `profiles`/`cleaners` rows,
  // so the session client would return nothing and every booking would fall
  // back to the literal "Cleaner".
  const admin = createAdminClient()
  // The host's own town (general area only) for the calendar button — best-effort.
  const hostArea = (await fetchCustomerAreas(admin, [userId])).get(userId) ?? null
  const [{ data: cleanerProfiles }, { data: cleanerRows }] = cleanerIds.length > 0
    ? await Promise.all([
        admin.from('profiles').select('id, full_name, avatar_url').in('id', cleanerIds),
        admin.from('cleaners').select('id, hourly_rate, address').in('id', cleanerIds),
      ])
    : [{ data: [] }, { data: [] }]

  const profileMap = Object.fromEntries((cleanerProfiles ?? []).map(p => [p.id, p]))
  const rateMap = Object.fromEntries((cleanerRows ?? []).map(c => [c.id, c.hourly_rate]))
  // Only the area part of a cleaner's address goes to the host, never the whole line.
  const cleanerAddressMap = Object.fromEntries((cleanerRows ?? []).map(c => [c.id, extractArea(c.address ?? '')]))
  const cleanerAreaMap = await fetchCleanerAreas(admin, cleanerIds)

  return (rawBookings ?? []).map(b => {
    const cleaner = profileMap[b.cleaner_id]
    // A pending request past its 24h response deadline is effectively declined —
    // surface that to the customer instead of leaving it "pending" forever.
    const expired = b.status === 'pending' && new Date(b.response_deadline).getTime() < now
    return {
      id: b.id,
      cleaner_id: b.cleaner_id,
      cleaner_name: cleaner?.full_name ?? 'Cleaner',
      cleaner_avatar_url: cleaner?.avatar_url ?? null,
      service_type: b.service_type as 'residential' | 'commercial',
      scheduled_date: b.scheduled_date,
      scheduled_start: b.scheduled_start,
      duration_hours: b.duration_hours,
      duration_flexible: b.duration_flexible ?? false,
      address: b.address,
      notes: b.notes ?? undefined,
      status: (expired ? 'declined' : b.status) as 'pending' | 'accepted' | 'declined' | 'completed' | 'cancelled',
      cleaner_modified: b.cleaner_modified ?? false,
      customer_ack_inactive: b.customer_ack_inactive ?? false,
      my_rating: ratingMap[b.id] ?? null,
      my_review_text: reviewMap[b.id] ?? null,
      cleaning_type: b.cleaning_type,
      extras: b.extras ?? [],
      pets_present: b.pets_present,
      host_present: b.host_present,
      hourly_rate: rateMap[b.cleaner_id] ?? null,
      home_info: homeRow ?? null,
      area: hostArea,
      created_at: b.created_at,
      response_deadline: b.response_deadline ?? null,
      cleaner_address: cleanerAreaMap.has(b.cleaner_id) ? null : cleanerAddressMap[b.cleaner_id] ?? null,
      cleaner_area: cleanerAreaMap.get(b.cleaner_id) ?? null,
      status_reason: (scheduleMap.get(b.id)?.status_reason ?? null) as 'cleaner_unavailable' | null,
      availability_notice: scheduleMap.get(b.id)?.availability_notice ?? null,
      cancelled_by: cancelMap.get(b.id)?.cancelled_by ?? null,
      cancelled_at: cancelMap.get(b.id)?.cancelled_at ?? null,
      cancellation_reason: cancelMap.get(b.id)?.cancellation_reason ?? null,
      cancellation_message: cancelMap.get(b.id)?.cancellation_message ?? null,
      cancelled_from_status: cancelMap.get(b.id)?.cancelled_from_status ?? null,
      closed_reason: closedReasonFor({
        status: b.status,
        pendingExpired: expired,
        respondedAt: b.responded_at,
        responseDeadline: b.response_deadline,
        cancelledBy: cancelMap.get(b.id)?.cancelled_by ?? null,
        statusReason: scheduleMap.get(b.id)?.status_reason ?? null,
      }),
    } satisfies BookingResult
  })
}
