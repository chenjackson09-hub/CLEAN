import { cleanDays, isArmed, openWatches } from './dayWatches'

const w = (date: string, group: string | null = null) => ({ date, group, notify: true, notified: false })

describe('openWatches', () => {
  const today = '2026-10-10'

  it('drops past days and days that already have a confirmed clean', () => {
    const list = openWatches([w('2026-10-09'), w('2026-10-10'), w('2026-10-12')], [{ date: '2026-10-12', groupId: null }], today)
    expect(list.map((x) => x.date)).toEqual(['2026-10-10'])
  })

  it('closes a whole flexible set once one of its days is booked, even one already past', () => {
    const watches = [w('2026-10-08', 'g'), w('2026-10-14', 'g'), w('2026-10-15', 'g'), w('2026-10-16')]
    expect(openWatches(watches, [{ date: '2026-10-08', groupId: null }], today).map((x) => x.date)).toEqual(['2026-10-16'])
    // …or when the booking carries the set's id
    expect(openWatches(watches, [{ date: '2026-11-01', groupId: 'g' }], today).map((x) => x.date)).toEqual(['2026-10-16'])
  })

  it('is waiting only while asked and not yet told', () => {
    expect(isArmed(w('2026-10-12'))).toBe(true)
    expect(isArmed({ ...w('2026-10-12'), notified: true })).toBe(false)
    expect(isArmed({ ...w('2026-10-12'), notify: false })).toBe(false)
  })
})

describe('cleanDays', () => {
  const today = '2026-10-10'
  it('returns unique sorted days', () => {
    expect(cleanDays(['2026-10-12', '2026-10-10', '2026-10-12'], today)).toEqual(['2026-10-10', '2026-10-12'])
  })
  it('rejects past, far future, malformed, empty and oversized input', () => {
    for (const bad of [['2026-10-09'], ['2027-10-10'], ['2026-13-01'], ['x'], [], 'nope', Array(40).fill('2026-10-12')]) {
      expect(cleanDays(bad, today)).toBeNull()
    }
  })
})
