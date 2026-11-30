import { bookingStartMs } from '@/lib/cancellationText'
import { QUIET_FROM_HOUR, isQuietTime, israelDay, israelHour } from '@/lib/push/policy'

// When the two timed reminders are due. Used by the scheduled job (lib/housekeeping.ts) and by
// the page-load backstop (lib/reminders.ts), so both agree. Israel time.

export const EXPIRING_WITHIN_MS = 6 * 60 * 60 * 1000
export const TOMORROW_FROM_HOUR = 18
export const EVENING_WARNING_HOUR = 20

// The longest a warning can come before a request closes (an evening warning for one that
// closes around midday): how far ahead to look for requests.
export const WARNING_LOOK_AHEAD_MS = 19 * 60 * 60 * 1000

// "Your clean is tomorrow" goes out from the evening before.
export const tomorrowReminderDue = (now: Date): boolean => israelHour(now) >= TOMORROW_FROM_HOUR

// A cleaner is warned 6 hours before a request closes. When that moment falls at night, the
// warning moves to 20:00 the evening before.
export function expiryWarningAt(deadlineMs: number): number {
  const usual = new Date(deadlineMs - EXPIRING_WITHIN_MS)
  if (!isQuietTime(usual)) return usual.getTime()
  // After midnight the evening in question is yesterday's.
  const evening = israelHour(usual) >= QUIET_FROM_HOUR ? usual : new Date(usual.getTime() - 12 * 60 * 60 * 1000)
  return bookingStartMs(israelDay(evening), `${EVENING_WARNING_HOUR}:00`)
}

export function expiryWarningDue(deadline: string, now: Date): boolean {
  const closes = new Date(deadline).getTime()
  return closes > now.getTime() && now.getTime() >= expiryWarningAt(closes)
}
