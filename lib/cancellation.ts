import type { SupabaseClient } from '@supabase/supabase-js'
import { releaseBookingTime } from '@/lib/availability'
import { notify, profileNames, type NotificationKind } from '@/lib/notifications'
import { shortName } from '@/lib/chatFormat'
import { clearSettledRequestNotifications } from '@/lib/notificationCleanup'
import { sanitizeCancelInput, type CancelInput } from '@/lib/cancellationText'

// Server only. The reasons and date maths live in lib/cancellationText.ts.

// ── The cancellation itself ────────────────────────────────────────────────
export type CancelFailure = {
  ok: false
  code: 'invalid' | 'not_found' | 'already_cancelled' | 'not_cancellable' | 'failed'
  error: string
}
export type CancelSuccess = {
  ok: true
  role: 'host' | 'cleaner'
  wasConfirmed: boolean
  booking: { id: string; customer_id: string; cleaner_id: string; scheduled_date: string; scheduled_start: string }
}

type BookingRow = {
  id: string
  customer_id: string
  cleaner_id: string
  status: string
  scheduled_date: string
  scheduled_start: string
  duration_hours: number
}

// Cancels one booking on behalf of `actorId` (taken from the session by the
// caller — never from the client). Works with the service-role client because
// it writes the other person's rows (availability, notifications); who may
// cancel is therefore decided here, not by RLS:
//   • only the booking's own host or cleaner;
//   • a host may cancel a pending request or a confirmed clean, a cleaner only
//     a confirmed clean (a pending request is declined, not cancelled);
//   • completed / declined / already-cancelled bookings are left alone.
// The status change is a single guarded update ("only if it is still the status
// I read"), so of two simultaneous cancels — or a cancel racing a completion —
// exactly one wins and only the winner runs the follow-ups (release the cleaner's
// time, notify). Everything after it is idempotent.
export async function cancelBookingCore(
  admin: SupabaseClient,
  opts: { bookingId: string; actorId: string; input?: CancelInput },
): Promise<CancelSuccess | CancelFailure> {
  const { bookingId, actorId } = opts
  if (!bookingId || !actorId) return { ok: false, code: 'invalid', error: 'Invalid request.' }

  const { data: booking } = await admin
    .from('bookings')
    .select('id, customer_id, cleaner_id, status, scheduled_date, scheduled_start, duration_hours')
    .eq('id', bookingId)
    .maybeSingle<BookingRow>()
  // The same answer for "no such booking" and "not yours": never confirm that an id exists.
  if (!booking || (booking.customer_id !== actorId && booking.cleaner_id !== actorId)) {
    return { ok: false, code: 'not_found', error: 'Booking not found.' }
  }
  const role: 'host' | 'cleaner' = booking.customer_id === actorId ? 'host' : 'cleaner'

  if (booking.status === 'cancelled') {
    return { ok: false, code: 'already_cancelled', error: 'This cleaning was already cancelled.' }
  }
  const allowed = role === 'host' ? ['pending', 'accepted'] : ['accepted']
  if (!allowed.includes(booking.status)) {
    return { ok: false, code: 'not_cancellable', error: 'This booking can no longer be cancelled.' }
  }
  const wasConfirmed = booking.status === 'accepted'
  const { reason, message } = sanitizeCancelInput(opts.input)

  // The guarded status change (+ who/when/why). If the metadata columns aren't
  // there yet (migration 0036 not applied) fall back to just the status so
  // cancelling never stops working because of a missing migration.
  const base = { status: 'cancelled', ...(role === 'cleaner' ? { cleaner_ack_cancelled: true } : {}) }
  const full = {
    ...base,
    cancelled_by: role,
    cancelled_at: new Date().toISOString(),
    cancellation_reason: reason,
    cancellation_message: message,
    cancelled_from_status: booking.status,
  }
  let res = await admin.from('bookings').update(full).eq('id', bookingId).eq('status', booking.status).select('id')
  if (res.error && /column|schema cache/i.test(res.error.message)) {
    res = await admin.from('bookings').update(base).eq('id', bookingId).eq('status', booking.status).select('id')
  }
  if (res.error) return { ok: false, code: 'failed', error: res.error.message }

  if (!res.data || res.data.length === 0) {
    // Lost the race: someone else changed it between our read and our write.
    const { data: now } = await admin.from('bookings').select('status').eq('id', bookingId).maybeSingle<{ status: string }>()
    return now?.status === 'cancelled'
      ? { ok: false, code: 'already_cancelled', error: 'This cleaning was already cancelled.' }
      : { ok: false, code: 'not_cancellable', error: 'This booking can no longer be cancelled.' }
  }

  // ── Winner only from here ────────────────────────────────────────────────
  if (wasConfirmed) {
    // The booking's own consumed slot (migration 0035) — read apart so a missing column can't break this.
    const { data: slot } = await admin
      .from('bookings')
      .select('slot_start, slot_end')
      .eq('id', bookingId)
      .maybeSingle<{ slot_start: string | null; slot_end: string | null }>()
    const release = () => releaseBookingTime(admin, { ...booking, slot_start: slot?.slot_start, slot_end: slot?.slot_end })
    try {
      await release()
    } catch (e) {
      try {
        await release() // one retry: the booking is already cancelled, so make sure the time comes back
      } catch (e2) {
        console.error('cancel: could not release the cleaner time', bookingId, e, e2)
      }
    }
  }

  try {
    const names = await profileNames(admin, [booking.customer_id, booking.cleaner_id])
    const hostName = names.get(booking.customer_id) ?? ''
    const cleanerName = names.get(booking.cleaner_id) ?? ''
    const time = booking.scheduled_start.slice(0, 5)
    if (role === 'host') {
      const kind: NotificationKind = wasConfirmed ? 'booking_cancelled_by_host' : 'request_cancelled_by_host'
      await notify(admin, {
        userId: booking.cleaner_id,
        kind,
        actorId,
        bookingId,
        data: { name: hostName, date: booking.scheduled_date, time },
        href: wasConfirmed ? `/cleaner/chat/${booking.customer_id}` : '/cleaner/requests',
        once: true,
      })
    } else {
      await notify(admin, {
        userId: booking.customer_id,
        kind: 'booking_cancelled_by_cleaner',
        actorId,
        bookingId,
        data: { name: shortName(cleanerName), date: booking.scheduled_date, time },
        href: `/chat/${booking.cleaner_id}`,
        once: true,
      })
    }
  } catch (e) {
    console.error('cancel: notification failed', e)
  }
  // The cleaner's "new request" entries about this host are settled now (if nothing else is pending).
  await clearSettledRequestNotifications(admin, [{ cleanerId: booking.cleaner_id, hostId: booking.customer_id }])

  return {
    ok: true,
    role,
    wasConfirmed,
    booking: {
      id: booking.id,
      customer_id: booking.customer_id,
      cleaner_id: booking.cleaner_id,
      scheduled_date: booking.scheduled_date,
      scheduled_start: booking.scheduled_start,
    },
  }
}
