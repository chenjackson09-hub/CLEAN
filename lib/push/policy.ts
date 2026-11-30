import { bookingStartMs } from '@/lib/cancellationText'
import type { NotificationKind } from '@/lib/notifications'
import type { PushCategory } from './categories'

// Which bell entries also go to the phone, and the rules for each. Pure.
// Any kind not listed here stays in the bell only.

export type PushBooking = {
  id: string
  status: string
  response_deadline: string | null
  scheduled_date: string
  scheduled_start: string
}

type Expiry =
  | 'deadline' // when the request closes
  | 'start' // when the clean starts
  | 'eve' // when the day before the clean ends ("tomorrow" is no longer true)
  | 'day' // 24 hours
  | 'watched-day' // end of the day asked about, at most 24 hours
  | 'three-days'

export type PushRule = {
  category: PushCategory | null // null: only the main switch applies
  urgency: 'high' | 'normal'
  holdAtNight: boolean // an automatic nudge: waits until morning
  aboutBooking: boolean // suspended or rejected accounts don't get these
  stillTrueWhile?: string[] // booking statuses in which the message is still true
  expires: Expiry
  atMostEveryMinutes?: number // per tag (see tagFor)
}

const rule = (r: Partial<PushRule> & Pick<PushRule, 'category' | 'expires'>): PushRule => ({
  urgency: 'high',
  holdAtNight: false,
  aboutBooking: true,
  ...r,
})

const RULES: Partial<Record<NotificationKind, PushRule>> = {
  request_received: rule({ category: 'requests', expires: 'deadline', stillTrueWhile: ['pending'] }),
  host_kept_request: rule({ category: 'requests', expires: 'deadline', stillTrueWhile: ['pending'] }),
  request_accepted: rule({ category: 'answers', expires: 'day', stillTrueWhile: ['accepted', 'completed'] }),
  request_declined: rule({ category: 'answers', expires: 'day', stillTrueWhile: ['declined'] }),
  request_expired: rule({ category: 'answers', expires: 'day', stillTrueWhile: ['declined'], holdAtNight: true }),
  request_cleaner_unavailable: rule({ category: 'cancellations', expires: 'day', stillTrueWhile: ['cancelled'] }),
  booking_cancelled_by_cleaner: rule({ category: 'cancellations', expires: 'start', stillTrueWhile: ['cancelled'] }),
  booking_cancelled_by_host: rule({ category: 'cancellations', expires: 'start', stillTrueWhile: ['cancelled'] }),
  availability_changed: rule({ category: 'changes', expires: 'deadline', stillTrueWhile: ['pending'], atMostEveryMinutes: 60 }),
  chat_message: rule({ category: 'messages', expires: 'day', atMostEveryMinutes: 10 }),
  request_expiring: rule({ category: 'reminders', expires: 'deadline', stillTrueWhile: ['pending'], holdAtNight: true }),
  clean_tomorrow: rule({ category: 'reminders', expires: 'eve', stillTrueWhile: ['accepted'], holdAtNight: true, urgency: 'normal' }),
  cleaner_available: rule({ category: null, expires: 'watched-day', holdAtNight: true, aboutBooking: false }),
  account_approved: rule({ category: null, expires: 'three-days', aboutBooking: false, atMostEveryMinutes: 24 * 60 }),
  account_rejected: rule({ category: null, expires: 'three-days', aboutBooking: false, atMostEveryMinutes: 24 * 60, urgency: 'normal' }),
  area_opened: rule({ category: null, expires: 'three-days', holdAtNight: true, aboutBooking: false, urgency: 'normal' }),
}

export function pushRule(kind: string): PushRule | null {
  return Object.prototype.hasOwnProperty.call(RULES, kind) ? RULES[kind as NotificationKind]! : null
}

// After this many chat pushes to one device in an hour, further chat pushes pause.
export const HOURLY_LIMIT = 20

// ── Night hours (Israel time) ──────────────────────────────────────────────
export const QUIET_FROM_HOUR = 22
export const QUIET_TO_HOUR = 7

const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' })
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' })

export const israelHour = (at: Date): number => Number(CLOCK.format(at))
export const israelDay = (at: Date): string => DAY.format(at)

export function isQuietTime(at: Date): boolean {
  const hour = israelHour(at)
  return hour >= QUIET_FROM_HOUR || hour < QUIET_TO_HOUR
}

// The next 07:00 in Israel, as a moment (summer time included).
export function quietEndsAt(at: Date): Date {
  // Late in the evening, "the next 07:00" is tomorrow's (12 hours on is always tomorrow).
  const day = israelHour(at) < QUIET_TO_HOUR ? israelDay(at) : israelDay(new Date(at.getTime() + 12 * 60 * 60 * 1000))
  return new Date(bookingStartMs(day, `0${QUIET_TO_HOUR}:00`))
}

// The moment after which a message is no longer worth sending.
export function expiresAtMs(
  rule: PushRule,
  entry: { created_at: string; data: Record<string, unknown> | null },
  booking: PushBooking | null,
): number {
  const created = new Date(entry.created_at).getTime()
  const day = created + 24 * 60 * 60 * 1000
  switch (rule.expires) {
    case 'deadline':
      return booking?.response_deadline ? new Date(booking.response_deadline).getTime() : day
    case 'start':
      return booking ? bookingStartMs(booking.scheduled_date, booking.scheduled_start) : day
    case 'eve':
      return booking ? bookingStartMs(booking.scheduled_date, '00:00') : day
    case 'watched-day': {
      const date = typeof entry.data?.date === 'string' ? entry.data.date : null
      return date ? Math.min(day, bookingStartMs(date, '23:59')) : day
    }
    case 'three-days':
      return created + 3 * 24 * 60 * 60 * 1000
    default:
      return day
  }
}

// What "the same thing again" means, for the limits.
export function tagFor(entry: { kind: string; booking_id: string | null; data: Record<string, unknown> | null }): string {
  if (entry.kind === 'chat_message') return `chat:${String(entry.data?.conversation ?? '')}`
  if (entry.kind === 'availability_changed') return `changed:${entry.booking_id ?? ''}`
  return entry.kind
}
