import { pushRule, isQuietTime, quietEndsAt, expiresAtMs, tagFor } from './policy'

const bellOnly = [
  'request_cancelled_by_host',
  'request_taken',
  'clean_completed',
  'rating_received',
  'cindy_verified',
  'choose_area',
  'complete_host_profile',
]
const pushed = [
  'request_received',
  'request_accepted',
  'request_declined',
  'request_expired',
  'request_cleaner_unavailable',
  'availability_changed',
  'host_kept_request',
  'booking_cancelled_by_cleaner',
  'booking_cancelled_by_host',
  'chat_message',
  'request_expiring',
  'clean_tomorrow',
  'cleaner_available',
  'account_approved',
  'account_rejected',
  'area_opened',
]

describe('which events go to the phone', () => {
  it('pushes exactly the approved sixteen', () => {
    for (const kind of pushed) expect(pushRule(kind)).not.toBeNull()
    expect(pushed).toHaveLength(16)
    for (const kind of [...bellOnly, 'something_new', 'toString']) expect(pushRule(kind)).toBeNull()
  })

  it('holds only automatic nudges at night; what a person just did goes at once', () => {
    expect(pushed.filter((k) => pushRule(k)!.holdAtNight).sort()).toEqual(
      ['area_opened', 'clean_tomorrow', 'cleaner_available', 'request_expired', 'request_expiring'].sort(),
    )
  })
})

describe('night hours, Israel time', () => {
  it('is quiet from 22:00 to 07:00 in winter', () => {
    expect(isQuietTime(new Date('2026-11-30T19:59:00Z'))).toBe(false) // 21:59
    expect(isQuietTime(new Date('2026-11-30T20:00:00Z'))).toBe(true) // 22:00
    expect(isQuietTime(new Date('2026-12-01T04:59:00Z'))).toBe(true) // 06:59
    expect(isQuietTime(new Date('2026-12-01T05:00:00Z'))).toBe(false) // 07:00
  })

  it('ends at the next 07:00, before and after midnight, winter and summer', () => {
    expect(quietEndsAt(new Date('2026-11-30T20:30:00Z')).toISOString()).toBe('2026-12-01T05:00:00.000Z')
    expect(quietEndsAt(new Date('2026-12-01T01:00:00Z')).toISOString()).toBe('2026-12-01T05:00:00.000Z')
    expect(quietEndsAt(new Date('2026-07-10T20:30:00Z')).toISOString()).toBe('2026-07-11T04:00:00.000Z')
    // the evening before the clocks go forward (a 23-hour day follows)
    expect(quietEndsAt(new Date('2026-03-26T21:30:00Z')).toISOString()).toBe('2026-03-27T04:00:00.000Z')
  })
})

describe('when a message stops being worth sending', () => {
  const entry = { created_at: '2026-11-30T10:00:00Z', data: { date: '2026-11-30' } }
  const booking = { id: 'b', status: 'pending', response_deadline: '2026-12-01T09:00:00Z', scheduled_date: '2026-12-03', scheduled_start: '09:00:00' }

  it('follows the request deadline, the start of the clean, or the day asked about', () => {
    expect(expiresAtMs(pushRule('request_received')!, entry, booking)).toBe(Date.parse('2026-12-01T09:00:00Z'))
    expect(expiresAtMs(pushRule('booking_cancelled_by_host')!, entry, booking)).toBe(Date.parse('2026-12-03T07:00:00Z'))
    // "tomorrow" stops being true at midnight, so a night-held reminder is dropped
    expect(expiresAtMs(pushRule('clean_tomorrow')!, entry, booking)).toBe(Date.parse('2026-12-02T22:00:00Z'))
    expect(expiresAtMs(pushRule('request_accepted')!, entry, booking)).toBe(Date.parse('2026-12-01T10:00:00Z'))
    expect(expiresAtMs(pushRule('cleaner_available')!, entry, null)).toBe(Date.parse('2026-11-30T21:59:00Z'))
    expect(expiresAtMs(pushRule('area_opened')!, entry, null)).toBe(Date.parse('2026-12-03T10:00:00Z'))
  })

  it('groups limits per chat and per changed request', () => {
    expect(tagFor({ kind: 'chat_message', booking_id: null, data: { conversation: 'c1' } })).toBe('chat:c1')
    expect(tagFor({ kind: 'availability_changed', booking_id: 'b1', data: null })).toBe('changed:b1')
    expect(tagFor({ kind: 'account_approved', booking_id: null, data: null })).toBe('account_approved')
  })
})
