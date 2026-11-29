import { clearDayWatch, saveDayWatch } from './watchActions'

let mockUser: { id: string } | null = { id: 'h1' }
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: mockUser } }) } }) }))

let consent: string | null = null
let alreadyOn: { day: string; seen_cleaner_ids: string[]; notified_at: string | null }[] = []
const writes: { table: string; op: string; value?: unknown; filters: [string, unknown][] }[] = []
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const entry = { table, op: 'select', value: undefined as unknown, filters: [] as [string, unknown][] }
      const q: Record<string, unknown> = {}
      q.select = () => q
      q.update = (v: unknown) => { entry.op = 'update'; entry.value = v; writes.push(entry); return q }
      q.upsert = (v: unknown) => { entry.op = 'upsert'; entry.value = v; writes.push(entry); return q }
      q.delete = () => { entry.op = 'delete'; writes.push(entry); return q }
      q.eq = (c: string, v: unknown) => { entry.filters.push([c, v]); return q }
      q.in = () => q
      q.maybeSingle = async () => ({ data: { id: 'h1', status: 'approved', address: 'x', lat: 1, lng: 1, day_alerts_ok_at: consent }, error: null })
      q.then = (resolve: (v: unknown) => void) => resolve({ data: entry.op === 'select' ? alreadyOn : null, error: null })
      return q
    },
  }),
}))
jest.mock('@/lib/cleanerReach', () => ({ loadCleanerSupply: async () => ({}) }))
jest.mock('@/lib/dayAlerts', () => ({
  hostPlace: async () => ({ lat: 1, lng: 1 }),
  freeForHost: (days: string[]) => new Map(days.map((d) => [d, ['c1']])),
}))
jest.mock('@/lib/adminAvailability', () => ({ ...jest.requireActual('@/lib/adminAvailability'), israelToday: () => '2026-10-10' }))

const GROUP = '11111111-1111-4111-8111-111111111111'

beforeEach(() => { writes.length = 0; alreadyOn = []; consent = null; mockUser = { id: 'h1' } })

describe('saveDayWatch', () => {
  it('will not turn notifications on until the host has allowed them', async () => {
    await expect(saveDayWatch({ days: ['2026-10-12'], notify: true })).resolves.toEqual({ error: 'needs_consent' })
    expect(writes).toHaveLength(0)
  })

  it('records the approval, then saves the day for the signed-in host with the cleaners already free', async () => {
    await expect(saveDayWatch({ days: ['2026-10-12'], notify: true, consent: true })).resolves.toEqual({ success: true })
    expect(writes[0]).toMatchObject({ table: 'customers', op: 'update', filters: [['id', 'h1']] })
    expect(writes[1].value).toEqual([{ host_id: 'h1', day: '2026-10-12', flex_group: null, notify: true, seen_cleaner_ids: ['c1'], notified_at: null }])
  })

  it('saves flexible days without notifications and without needing approval', async () => {
    await expect(saveDayWatch({ days: ['2026-10-13', '2026-10-12'], group: GROUP, notify: false })).resolves.toEqual({ success: true })
    expect(writes).toHaveLength(1)
    expect((writes[0].value as unknown[])).toHaveLength(2)
  })

  it('keeps a notification that is already on when the day is saved again', async () => {
    alreadyOn = [{ day: '2026-10-12', seen_cleaner_ids: ['c9'], notified_at: null }]
    await saveDayWatch({ days: ['2026-10-12', '2026-10-13'], group: GROUP, notify: false })
    expect(writes[0].value).toEqual([
      { host_id: 'h1', day: '2026-10-12', flex_group: GROUP, notify: true, seen_cleaner_ids: ['c9'], notified_at: null },
      { host_id: 'h1', day: '2026-10-13', flex_group: GROUP, notify: false, seen_cleaner_ids: [], notified_at: null },
    ])
  })

  it('rejects bad input and signed-out visitors', async () => {
    await expect(saveDayWatch({ days: ['2020-01-01'], notify: false })).resolves.toEqual({ error: 'invalid' })
    await expect(saveDayWatch({ days: ['2026-10-12'], group: 'abc', notify: false })).resolves.toEqual({ error: 'invalid' })
    mockUser = null
    await expect(saveDayWatch({ days: ['2026-10-12'], notify: false })).resolves.toEqual({ error: 'failed' })
    expect(writes).toHaveLength(0)
  })
})

describe('clearDayWatch', () => {
  it('stopping a flexible set keeps the days; removing deletes them — only the host’s own', async () => {
    await clearDayWatch({ group: GROUP, remove: false })
    await clearDayWatch({ group: GROUP, remove: true })
    await clearDayWatch({ date: '2026-10-12', remove: false })
    expect(writes.map((w) => w.op)).toEqual(['update', 'delete', 'delete'])
    expect(writes[0].filters).toEqual([['host_id', 'h1'], ['flex_group', GROUP]])
    expect(writes[2].filters).toEqual([['host_id', 'h1'], ['day', '2026-10-12']])
  })
})
