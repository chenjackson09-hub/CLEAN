import {
  addDays, buildBlocks, calendarHref, displayNames, entriesByDate, intoLanes, isDateStr, israelToday, matchesFilters,
  missingRows, monthRange, monthWeeks, parseParams, shiftMonth, timelineHours, upcomingPersonIds, visibleEntries, weekdayDays,
  type Block, type BookingRow, type Person,
} from './adminAvailability'

const NOW = new Date('2026-12-02T10:00:00Z').getTime()
const TODAY = '2026-12-02'

const person = (id: string, role: Person['role'], name: string, extra: Partial<Person> = {}): Person => ({
  id, role, name, avatarUrl: null, approval: 'approved', town: null, joinedAt: '2026-11-01', ...extra,
})

const booking = (extra: Partial<BookingRow> = {}): BookingRow => ({
  customer_id: 'h1', cleaner_id: 'c1', scheduled_date: '2026-12-04', scheduled_start: '09:00:00', duration_hours: 3,
  status: 'pending', response_deadline: '2026-12-03T10:00:00Z', ...extra,
})

const build = (input: Partial<Parameters<typeof buildBlocks>[0]>) =>
  buildBlocks({ from: '2026-12-01', to: '2026-12-31', now: NOW, slots: [], weekly: [], bookings: [], ...input })

describe('dates', () => {
  it('rejects dates that do not exist', () => {
    expect(isDateStr('2026-02-28')).toBe(true)
    expect(isDateStr('2026-02-29')).toBe(false)
    expect(isDateStr('2026-13-01')).toBe(false)
    expect(isDateStr('tomorrow')).toBe(false)
  })

  it('moves across month and year edges', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('lays a month out in Sunday-first weeks', () => {
    const weeks = monthWeeks('2026-12') // 1 December 2026 is a Tuesday
    expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    expect(weeks.every((w) => w.length === 7)).toBe(true)
    expect(weeks.flat().filter(Boolean)).toHaveLength(31)
  })

  it('takes today from Israel, not from the server clock', () => {
    expect(israelToday(new Date('2026-12-01T23:30:00Z'))).toBe('2026-12-02')
  })
})

describe('buildBlocks', () => {
  it('keeps several periods in one day separate, with their note', () => {
    const blocks = build({
      slots: [
        { cleaner_id: 'c1', date: '2026-12-04', start_time: '15:00:00', end_time: '18:00:00' },
        { cleaner_id: 'c1', date: '2026-12-04', start_time: '08:00:00', end_time: '11:00:00', note: ' mornings ' },
      ],
    })
    expect(blocks.map((b) => [b.start, b.end, b.note])).toEqual([['08:00', '11:00', 'mornings'], ['15:00', '18:00', null]])
  })

  it('ignores slots outside the range', () => {
    expect(build({ slots: [{ cleaner_id: 'c1', date: '2027-01-01', start_time: '08:00', end_time: '09:00' }] })).toEqual([])
  })

  it('repeats an old weekly slot on its weekday only', () => {
    const blocks = build({ weekly: [{ cleaner_id: 'c1', day_of_week: 5, start_time: '08:00', end_time: '12:00' }] })
    expect(blocks.map((b) => b.date)).toEqual(['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'])
    expect(blocks.every((b) => b.weekly)).toBe(true)
  })

  it('shows a waiting request on the host only, with no end time', () => {
    const blocks = build({ bookings: [booking()] })
    expect(blocks).toEqual([expect.objectContaining({ personId: 'h1', state: 'requested', start: '09:00', end: null, hours: 3 })])
  })

  it('hides cancelled, declined and unanswered-in-time requests', () => {
    const blocks = build({
      bookings: [
        booking({ status: 'cancelled' }),
        booking({ status: 'declined' }),
        booking({ response_deadline: '2026-12-01T10:00:00Z' }),
      ],
    })
    expect(blocks).toEqual([])
  })

  it('shows a confirmed clean on both people, using the stored slot for the cleaner', () => {
    const blocks = build({ bookings: [booking({ status: 'accepted', slot_start: '09:00:00', slot_end: '14:00:00' })] })
    expect(blocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ personId: 'c1', state: 'booked', start: '09:00', end: '14:00' }),
        expect.objectContaining({ personId: 'h1', state: 'confirmed', start: '09:00', end: null }),
      ]),
    )
  })

  it('never invents an end time for a booking without a stored slot', () => {
    const blocks = build({ bookings: [booking({ status: 'completed', duration_hours: '2.50' })] })
    expect(blocks.find((b) => b.personId === 'c1')).toMatchObject({ end: null, hours: 2.5 })
  })
})

describe('month entries', () => {
  const people = new Map(
    [person('c1', 'cleaner', 'Sarah Mor'), person('c2', 'cleaner', 'James Lev'), person('c3', 'cleaner', 'Emma Ron'), person('h1', 'host', 'Anna Katz'), person('h2', 'host', 'David Bar')].map((p) => [p.id, p]),
  )
  const block = (personId: string, state: Block['state']): Block => ({ personId, date: '2026-12-04', state, start: '09:00', end: '10:00', hours: null, note: null, weekly: false })

  it('lists each person once, cleaners first, and drops unknown people', () => {
    const day = entriesByDate([block('h1', 'requested'), block('c1', 'free'), block('c1', 'free'), block('gone', 'free')], people).get('2026-12-04')!
    expect(day.map((e) => e.person.id)).toEqual(['c1', 'h1'])
    expect(day[0].blocks).toHaveLength(2)
  })

  it('shows a cleaner as booked only when no free time is left', () => {
    expect(entriesByDate([block('c1', 'booked'), block('c1', 'free')], people).get('2026-12-04')![0].state).toBe('free')
    expect(entriesByDate([block('c1', 'booked')], people).get('2026-12-04')![0].state).toBe('booked')
  })

  it('shows a host with a confirmed clean as confirmed', () => {
    expect(entriesByDate([block('h1', 'requested'), block('h1', 'confirmed')], people).get('2026-12-04')![0].state).toBe('confirmed')
  })

  it('keeps a host visible on a crowded day and counts both roles', () => {
    const day = entriesByDate(['c1', 'c2', 'c3'].map((id) => block(id, 'free')).concat(block('h1', 'requested'), block('h2', 'requested')), people).get('2026-12-04')!
    const view = visibleEntries(day)
    expect(view.shown.map((e) => e.person.role)).toEqual(['cleaner', 'cleaner', 'host'])
    expect(view).toMatchObject({ hidden: 2, cleaners: 3, hosts: 2 })
  })

  it('shows more hosts when there are few cleaners', () => {
    const day = entriesByDate([block('c1', 'free'), ...['h1', 'h2'].map((id) => block(id, 'requested'))], people).get('2026-12-04')!
    expect(visibleEntries(day, 2).shown.map((e) => e.person.id)).toEqual(['c1', 'h1'])
    expect(visibleEntries(day).hidden).toBe(0)
  })
})

describe('names and filters', () => {
  it('shortens names and tells duplicates apart by town', () => {
    const names = displayNames(
      [
        person('a', 'cleaner', 'Dana Levi', { town: { he: 'דפנה', en: 'Dafna' } }),
        person('b', 'cleaner', 'Dana Lavi', { town: { he: 'שניר', en: 'Snir' } }),
        person('c', 'host', '  '),
      ],
      'en',
      'No name',
    )
    expect([...names.values()]).toEqual(['Dana L. · Dafna', 'Dana L. · Snir', 'No name'])
  })

  it('searches full and short names inside the chosen role', () => {
    const p = person('a', 'cleaner', 'Dana Levi')
    expect(matchesFilters(p, 'all', 'levi')).toBe(true)
    expect(matchesFilters(p, 'cleaner', 'dana l.')).toBe(true)
    expect(matchesFilters(p, 'host', '')).toBe(false)
    expect(matchesFilters(p, 'all', 'noa')).toBe(false)
  })
})

describe('timeline', () => {
  const b = (start: string, end: string | null, hours: number | null = null): Block => ({ personId: 'c1', date: '2026-12-04', state: 'free', start, end, hours, note: null, weekly: false })

  it('widens the axis for anything stored outside 06-22', () => {
    expect(timelineHours([])).toEqual({ first: 6, last: 22 })
    expect(timelineHours([b('05:30', '07:00'), b('21:00', '23:15')])).toEqual({ first: 5, last: 24 })
  })

  it('puts overlapping blocks on separate lines', () => {
    expect(intoLanes([b('08:00', '12:00'), b('09:00', null, 2), b('12:00', '13:00')]).map((l) => l.length)).toEqual([2, 1])
  })
})

describe('without upcoming dates', () => {
  const people = [person('c1', 'cleaner', 'Never'), person('c2', 'cleaner', 'Old'), person('c3', 'cleaner', 'Booked'), person('h1', 'host', 'Quiet'), person('h2', 'host', 'Cancelled')]
  const bookings = [
    booking({ cleaner_id: 'c3', customer_id: 'hx', status: 'accepted', scheduled_date: '2026-12-09' }),
    booking({ cleaner_id: 'c1', customer_id: 'h2', status: 'cancelled', scheduled_date: '2026-12-20' }),
  ]
  const upcoming = upcomingPersonIds({ today: TODAY, now: NOW, slots: [{ cleaner_id: 'c2', date: '2026-11-18' }], weekly: [], bookings })
  const rows = missingRows({ today: TODAY, people, upcoming, pastSlots: [{ cleaner_id: 'c2', date: '2026-11-10' }, { cleaner_id: 'c2', date: '2026-11-18' }], bookings })
  const row = (id: string) => rows.find((r) => r.person.id === id)

  it('does not list a cleaner who is booked', () => {
    expect(row('c3')).toBeUndefined()
  })

  it('separates "nothing on record" from "nothing upcoming"', () => {
    // c1 only has a cancelled request, which says nothing about their own availability.
    expect(row('c1')).toMatchObject({ status: 'none', lastDate: null })
    expect(row('c2')).toMatchObject({ status: 'noUpcoming', lastDate: '2026-11-18' })
    expect(row('h1')).toMatchObject({ status: 'none' })
    expect(row('h2')).toMatchObject({ status: 'noUpcoming', lastDate: null })
  })

  it('counts a live request as upcoming for the host but not for the cleaner', () => {
    const ids = upcomingPersonIds({ today: TODAY, now: NOW, slots: [], weekly: [], bookings: [booking()] })
    expect([...ids]).toEqual(['h1'])
  })
})

describe('address bar', () => {
  const base = parseParams({}, TODAY)

  it('defaults to the current month and everyone', () => {
    expect(base).toEqual({ month: '2026-12', day: null, role: 'all', q: '', view: 'calendar', user: null })
    expect(calendarHref(base, TODAY)).toBe('/admin/availability')
  })

  it('ignores nonsense', () => {
    expect(parseParams({ month: '2026-99', day: 'x', role: 'admin', view: 'delete', user: "1' or 1=1", q: 'a'.repeat(200) }, TODAY)).toEqual({ ...base, q: 'a'.repeat(60) })
  })

  it('round-trips month, filter, search and person', () => {
    const user = '11111111-2222-3333-4444-555555555555'
    const p = parseParams({ month: '2027-01', role: 'host', q: 'anna', user }, TODAY)
    expect(calendarHref(p, TODAY)).toBe(`/admin/availability?month=2027-01&role=host&q=anna&user=${user}`)
  })

  it('takes the month from the day, and keeps the month on the second tab', () => {
    expect(parseParams({ day: '2027-03-09', month: '2026-12' }, TODAY).month).toBe('2027-03')
    expect(calendarHref({ ...base, month: '2027-03', view: 'missing' }, TODAY)).toBe('/admin/availability?view=missing&month=2027-03')
  })

  it('spells out usual weekdays in week order', () => {
    expect(weekdayDays(['thu', 'sun'], ['S', 'M', 'T', 'W', 'Th', 'F', 'Sa'])).toBe('S, Th')
  })
})

describe('days hosts saved while looking for a cleaner', () => {
  const now = new Date('2026-10-10T09:00:00+03:00').getTime()
  const watch = (day: string, flex_group: string | null = null, host_id = 'h1') => ({ host_id, day, flex_group })
  const booking = (scheduled_date: string, status: string, customer_id = 'h1') => ({
    customer_id, cleaner_id: 'c1', scheduled_date, scheduled_start: '09:00:00', duration_hours: 3, status, response_deadline: null,
  })
  const build = (watches: ReturnType<typeof watch>[], bookings: (ReturnType<typeof booking> & { clean_group_id?: string })[] = []) =>
    buildBlocks({ from: '2026-10-01', to: '2026-10-31', now, slots: [], weekly: [], bookings, watches })

  it('shows upcoming ones as waiting, never past ones', () => {
    expect(build([watch('2026-10-05'), watch('2026-10-12')]).map((b) => [b.date, b.state])).toEqual([['2026-10-12', 'waiting']])
  })

  it('does not double a day the host already asked for, or one answered by a confirmed clean', () => {
    expect(build([watch('2026-10-12')], [booking('2026-10-12', 'pending')]).map((b) => b.state)).toEqual(['requested'])
    expect(build([watch('2026-10-12', 'g'), watch('2026-10-13', 'g')], [{ ...booking('2026-10-12', 'accepted'), clean_group_id: 'g' }]).filter((b) => b.state === 'waiting')).toEqual([])
  })

  it('counts a looking host as having upcoming dates', () => {
    const ids = upcomingPersonIds({ today: '2026-10-10', now, slots: [], weekly: [], bookings: [], watches: [watch('2026-10-12')] })
    expect(ids.has('h1')).toBe(true)
  })
})
