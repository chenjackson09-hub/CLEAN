import { sendDayAlerts } from './dayAlerts'

const mockNotify = jest.fn()
jest.mock('./notifications', () => ({ notify: (...a: unknown[]) => mockNotify(...a) }))
const mockEmail = jest.fn()
jest.mock('./appEmails', () => ({ emailCleanerAvailable: (...a: unknown[]) => mockEmail(...a) }))
let mockArea: 'open' | 'closed' = 'open'
jest.mock('./localities/serviceArea', () => ({ hostServiceArea: async () => ({ state: mockArea }) }))
jest.mock('./geocode', () => ({ geocodeAddress: async () => null }))
let mockFree: { cleaner_id: string; date: string; end_time: string }[] = []
jest.mock('./cleanerReach', () => ({
  ...jest.requireActual('./cleanerReach'),
  loadCleanerSupply: async () => ({
    cleaners: [{ id: 'c1', location: 'POINT(35.6 33.2)', service_radius_km: 20 }],
    free: { weekly: [], dated: mockFree },
  }),
}))

const NOW = new Date('2026-10-10T09:00:00+03:00')
const watch = (id: string, day: string, extra: Record<string, unknown> = {}) => ({
  id, host_id: 'h1', day, flex_group: null, notify: true, seen_cleaner_ids: [], notified_at: null, ...extra,
})
const host = { id: 'h1', status: 'approved', address: 'בית הלל', lat: 33.2, lng: 35.6 }

let claimed: string[][]
// `alreadyTaken` = watches another run marked first.
function fakeAdmin(watches: ReturnType<typeof watch>[], bookings: unknown[] = [], opts: { hostRow?: object; alreadyTaken?: string[]; error?: boolean } = {}) {
  claimed = []
  return {
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      let ids: string[] | null = null
      let updating = false
      for (const m of ['select', 'eq', 'is', 'gte', 'limit']) q[m] = () => q
      q.update = () => { updating = true; return q }
      q.in = (col: string, v: string[]) => { if (col === 'id') ids = v; return q }
      q.then = (resolve: (v: unknown) => void) => {
        if (opts.error) return resolve({ data: null, error: { message: 'no table' } })
        if (updating) {
          claimed.push(ids ?? [])
          const mine = (ids ?? []).filter((i) => !(opts.alreadyTaken ?? []).includes(i))
          return resolve({ data: watches.filter((w) => mine.includes(w.id)).map((w) => ({ day: w.day })), error: null })
        }
        const data = table === 'host_day_watches' ? watches : table === 'customers' ? [opts.hostRow ?? host] : bookings
        resolve({ data, error: null })
      }
      return q
    },
  } as never
}

const slot = (date: string, cleaner_id = 'c1') => ({ cleaner_id, date, end_time: '16:00:00' })

beforeEach(() => { jest.clearAllMocks(); mockArea = 'open'; mockFree = [] })

describe('sendDayAlerts', () => {
  it('sends one bell entry and one email listing every day that now has a cleaner', async () => {
    mockFree = [slot('2026-10-14'), slot('2026-10-12')]
    const admin = fakeAdmin([watch('w1', '2026-10-14'), watch('w2', '2026-10-12'), watch('w3', '2026-10-13')])
    await expect(sendDayAlerts(admin, undefined, NOW)).resolves.toBe(1)
    expect(claimed).toEqual([['w1', 'w2']])
    expect(mockNotify).toHaveBeenCalledTimes(1)
    expect(mockNotify.mock.calls[0][1]).toMatchObject({ userId: 'h1', kind: 'cleaner_available', data: { date: '2026-10-12', more: 1 }, href: '/browse?day=2026-10-12' })
    expect(mockEmail.mock.calls[0][1]).toEqual({ hostId: 'h1', dates: ['2026-10-12', '2026-10-14'] })
  })

  it('says nothing about a cleaner the host could already see, or already asked that day', async () => {
    mockFree = [slot('2026-10-12'), slot('2026-10-13')]
    const admin = fakeAdmin(
      [watch('w1', '2026-10-12', { seen_cleaner_ids: ['c1'] }), watch('w2', '2026-10-13')],
      [{ customer_id: 'h1', cleaner_id: 'c1', scheduled_date: '2026-10-13', status: 'declined', clean_group_id: null }],
    )
    await expect(sendDayAlerts(admin, undefined, NOW)).resolves.toBe(0)
    expect(mockNotify).not.toHaveBeenCalled()
  })

  it('stays quiet for a flexible set once one of its days has a confirmed clean', async () => {
    mockFree = [slot('2026-10-13')]
    const admin = fakeAdmin(
      [watch('w1', '2026-10-12', { flex_group: 'g' }), watch('w2', '2026-10-13', { flex_group: 'g' })],
      [{ customer_id: 'h1', cleaner_id: 'c9', scheduled_date: '2026-10-12', status: 'accepted', clean_group_id: 'g' }],
    )
    await expect(sendDayAlerts(admin, undefined, NOW)).resolves.toBe(0)
  })

  it('does not tell a host who is not approved, or whose area is closed', async () => {
    mockFree = [slot('2026-10-12')]
    await expect(sendDayAlerts(fakeAdmin([watch('w1', '2026-10-12')], [], { hostRow: { ...host, status: 'pending' } }), undefined, NOW)).resolves.toBe(0)
    mockArea = 'closed'
    await expect(sendDayAlerts(fakeAdmin([watch('w1', '2026-10-12')]), undefined, NOW)).resolves.toBe(0)
    expect(mockNotify).not.toHaveBeenCalled()
  })

  it('lets only the run that marks the day send the message', async () => {
    mockFree = [slot('2026-10-12')]
    const admin = fakeAdmin([watch('w1', '2026-10-12')], [], { alreadyTaken: ['w1'] })
    await expect(sendDayAlerts(admin, undefined, NOW)).resolves.toBe(0)
    expect(mockNotify).not.toHaveBeenCalled()
    expect(mockEmail).not.toHaveBeenCalled()
  })

  it('does nothing before the database table exists', async () => {
    await expect(sendDayAlerts(fakeAdmin([], [], { error: true }), undefined, NOW)).resolves.toBe(0)
  })
})
