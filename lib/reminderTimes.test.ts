import { expiryWarningAt, expiryWarningDue, tomorrowReminderDue, WARNING_LOOK_AHEAD_MS } from './reminderTimes'

const iso = (ms: number) => new Date(ms).toISOString()

describe('"your clean is tomorrow"', () => {
  it('is due from 18:00 Israel time until midnight', () => {
    expect(tomorrowReminderDue(new Date('2026-11-30T15:59:00Z'))).toBe(false) // 17:59
    expect(tomorrowReminderDue(new Date('2026-11-30T16:00:00Z'))).toBe(true) // 18:00
    expect(tomorrowReminderDue(new Date('2026-11-30T21:59:00Z'))).toBe(true) // 23:59
    expect(tomorrowReminderDue(new Date('2026-11-30T22:00:00Z'))).toBe(false) // 00:00
    expect(tomorrowReminderDue(new Date('2026-07-10T15:00:00Z'))).toBe(true) // 18:00 in summer
  })
})

describe('"a request closes soon"', () => {
  it('is due six hours before closing in the daytime', () => {
    // closes 18:00, warned at 12:00
    expect(iso(expiryWarningAt(Date.parse('2026-12-01T16:00:00Z')))).toBe('2026-12-01T10:00:00.000Z')
  })

  it('moves to 20:00 the evening before when six hours before is at night', () => {
    // closes 10:00 (04:00 would be the usual time)
    expect(iso(expiryWarningAt(Date.parse('2026-12-01T08:00:00Z')))).toBe('2026-11-30T18:00:00.000Z')
    // closes 04:30 (22:30 would be the usual time)
    expect(iso(expiryWarningAt(Date.parse('2026-12-01T02:30:00Z')))).toBe('2026-11-30T18:00:00.000Z')
    // closes 12:59, the latest this happens
    expect(iso(expiryWarningAt(Date.parse('2026-12-01T10:59:00Z')))).toBe('2026-11-30T18:00:00.000Z')
    // closes 13:00: usual time 07:00
    expect(iso(expiryWarningAt(Date.parse('2026-12-01T11:00:00Z')))).toBe('2026-12-01T05:00:00.000Z')
  })

  it('is always within the look-ahead, around the clock and across both clock changes', () => {
    for (const from of ['2026-03-25T00:00:00Z', '2026-10-23T00:00:00Z', '2026-11-30T00:00:00Z']) {
      for (let i = 0; i < 24 * 4 * 5; i++) {
        const closes = Date.parse(from) + i * 15 * 60 * 1000
        const lead = closes - expiryWarningAt(closes)
        expect(lead).toBeGreaterThanOrEqual(6 * 60 * 60 * 1000)
        expect(lead).toBeLessThan(WARNING_LOOK_AHEAD_MS)
      }
    }
  })

  it('is not due early, or once the request has closed', () => {
    const deadline = '2026-12-01T16:00:00Z'
    expect(expiryWarningDue(deadline, new Date('2026-12-01T09:59:00Z'))).toBe(false)
    expect(expiryWarningDue(deadline, new Date('2026-12-01T10:00:00Z'))).toBe(true)
    expect(expiryWarningDue(deadline, new Date('2026-12-01T16:00:00Z'))).toBe(false)
  })
})
