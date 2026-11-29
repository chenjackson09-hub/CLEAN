/**
 * @jest-environment node
 */
import { loadMissing, loadMissingCounts, loadPerson, loadRange, NotAdminError } from './data'
import { getPersonAvailability } from './actions'
import { isAdmin } from '@/app/admin/requireAdmin'
import { createAdminClient } from '@/lib/supabase/admin'

jest.mock('@/app/admin/requireAdmin', () => ({ isAdmin: jest.fn() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))

const CLEANER = '11111111-1111-1111-1111-111111111111'
const HOST = '22222222-2222-2222-2222-222222222222'
const SUSPENDED = '33333333-3333-3333-3333-333333333333'
const UNFINISHED = '44444444-4444-4444-4444-444444444444'

type Row = Record<string, unknown>

// A tiny stand-in for the database: filters rows, and records what was asked for.
// It has no insert/update/delete, so any attempt to write would fail the test.
function fakeDb(tables: Record<string, Row[]>, failing: string[] = []) {
  const selects: { table: string; columns: string }[] = []
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = []
    let range: [number, number] | null = null
    const run = () => {
      if (failing.includes(table)) return { data: null, error: { message: 'boom' } }
      const rows = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)))
      return { data: range ? rows.slice(range[0], range[1] + 1) : rows, error: null }
    }
    const q = {
      select(columns: string) { selects.push({ table, columns }); return q },
      eq(k: string, v: unknown) { filters.push((r) => r[k] === v); return q },
      in(k: string, v: unknown[]) { filters.push((r) => v.includes(r[k])); return q },
      is(k: string, v: unknown) { filters.push((r) => (r[k] ?? null) === v); return q },
      gte(k: string, v: string) { filters.push((r) => String(r[k]) >= v); return q },
      lte(k: string, v: string) { filters.push((r) => String(r[k]) <= v); return q },
      lt(k: string, v: string) { filters.push((r) => String(r[k]) < v); return q },
      order() { return q },
      limit() { return q },
      range(a: number, b: number) { range = [a, b]; return q },
      maybeSingle() { const r = run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }) },
      then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) { return Promise.resolve(run()).then(resolve, reject) },
    }
    return q
  }
  return { client: { from }, selects }
}

const profile = (id: string, name: string, extra: Row = {}) => ({ id, full_name: name, avatar_url: null, created_at: '2026-11-01T10:00:00Z', role: 'cleaner', onboarding_completed_at: '2026-11-01', ...extra })

const tables = () => ({
  cleaners: [{ id: CLEANER, status: 'approved' }, { id: SUSPENDED, status: 'suspended' }, { id: UNFINISHED, status: 'pending' }],
  customers: [{ id: HOST, status: 'approved', preferred_days: ['sun'], days_flexible: true, typical_hours: 3 }],
  profiles: [profile(CLEANER, 'Sarah Mor'), profile(SUSPENDED, 'Sus Pended'), profile(UNFINISHED, 'Un Finished', { onboarding_completed_at: null }), profile(HOST, 'Anna Katz', { role: 'customer' })],
  cleaner_availability: [CLEANER, SUSPENDED, UNFINISHED].map((id, i) => ({ id: `s${i}`, cleaner_id: id, date: '2099-01-05', start_time: '08:00:00', end_time: '12:00:00', note: 'n' })),
  cleaner_weekly_availability: [],
  bookings: [],
})

const admin = isAdmin as jest.Mock
const makeClient = createAdminClient as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  admin.mockResolvedValue(true)
})

describe('admin only', () => {
  it.each([
    ['loadRange', () => loadRange('2099-01-01', '2099-01-31')],
    ['loadMissing', () => loadMissing('2099-01-01')],
    ['loadMissingCounts', () => loadMissingCounts('2099-01-01')],
    ['loadPerson', () => loadPerson(CLEANER, '2099-01')],
  ])('%s refuses a non-admin before touching the database', async (_, load) => {
    admin.mockResolvedValue(false)
    await expect(load()).rejects.toBeInstanceOf(NotAdminError)
    expect(makeClient).not.toHaveBeenCalled()
  })

  it('the panel action answers "unauthorized" to a non-admin', async () => {
    admin.mockResolvedValue(false)
    await expect(getPersonAvailability(CLEANER, '2099-01')).resolves.toEqual({ error: 'unauthorized' })
  })

  it('the panel action rejects odd input', async () => {
    await expect(getPersonAvailability('x', '2099-01')).resolves.toEqual({ error: 'not_found' })
    await expect(getPersonAvailability(CLEANER, 'soon')).resolves.toEqual({ error: 'not_found' })
    expect(makeClient).not.toHaveBeenCalled()
  })
})

describe('loading', () => {
  it('leaves out suspended and unfinished accounts', async () => {
    makeClient.mockReturnValue(fakeDb(tables()).client)
    const { people, blocks } = await loadRange('2099-01-01', '2099-01-31')
    expect(people.map((p) => p.id)).toEqual([CLEANER])
    expect(blocks.map((b) => b.personId)).toEqual([CLEANER])
  })

  it('never asks for contact details, addresses or booking notes', async () => {
    const db = fakeDb(tables())
    makeClient.mockReturnValue(db.client)
    await loadRange('2099-01-01', '2099-01-31')
    await loadMissing('2099-02-01')
    await loadPerson(HOST, '2099-01')
    const asked = db.selects.map((s) => s.columns).join(' ')
    expect(asked).not.toMatch(/\*|email|phone|address|notes|birthdate|location|lat\b|lng/)
    // Slot notes are read for one person at a time only.
    const withNote = db.selects.filter((s) => /\bnote\b/.test(s.columns))
    expect(withNote).toEqual([])
  })

  it('lists people with nothing upcoming, with their last date', async () => {
    makeClient.mockReturnValue(fakeDb(tables()).client)
    const rows = await loadMissing('2099-02-01')
    expect(rows.map((r) => [r.person.id, r.status, r.lastDate])).toEqual(
      expect.arrayContaining([[CLEANER, 'noUpcoming', '2099-01-05'], [HOST, 'none', null]]),
    )
    await expect(loadMissingCounts('2099-02-01')).resolves.toEqual({ cleaner: 1, host: 1 })
  })

  it('gives a host their usual days', async () => {
    makeClient.mockReturnValue(fakeDb(tables()).client)
    const data = await loadPerson(HOST, '2099-01')
    expect(data).toMatchObject({ status: 'none', usual: { days: ['sun'], flexible: true, hours: 3 } })
  })

  it('returns null for someone who is neither cleaner nor host', async () => {
    makeClient.mockReturnValue(fakeDb(tables()).client)
    await expect(loadPerson('99999999-9999-9999-9999-999999999999', '2099-01')).resolves.toBeNull()
  })

  it('reads past the first thousand rows', async () => {
    const many = tables()
    many.cleaner_availability = Array.from({ length: 1500 }, (_, i) => ({ id: `r${i}`, cleaner_id: CLEANER, date: '2099-01-05', start_time: '08:00:00', end_time: '09:00:00', note: '' }))
    makeClient.mockReturnValue(fakeDb(many).client)
    const { blocks } = await loadRange('2099-01-01', '2099-01-31')
    expect(blocks).toHaveLength(1500)
  })

  it('does not show a host as looking once their flexible days were answered outside the month', async () => {
    const set = tables() as ReturnType<typeof tables> & { host_day_watches: Record<string, unknown>[] }
    set.host_day_watches = [{ id: 'w1', host_id: HOST, day: '2099-02-01', flex_group: 'g' }]
    makeClient.mockReturnValue(fakeDb(set).client)
    expect((await loadRange('2099-02-01', '2099-02-28')).blocks.map((b) => b.state)).toContain('waiting')
    set.bookings = [{ id: 'b1', customer_id: HOST, cleaner_id: CLEANER, scheduled_date: '2099-01-31', scheduled_start: '09:00:00', duration_hours: 3, status: 'accepted', clean_group_id: 'g' }] as never
    expect((await loadRange('2099-02-01', '2099-02-28')).blocks.map((b) => b.state)).not.toContain('waiting')
  })

  it('fails loudly instead of showing an empty calendar', async () => {
    makeClient.mockReturnValue(fakeDb(tables(), ['bookings']).client)
    await expect(loadRange('2099-01-01', '2099-01-31')).rejects.toThrow('boom')
    jest.spyOn(console, 'error').mockImplementation(() => {})
    await expect(getPersonAvailability(CLEANER, '2099-01')).resolves.toEqual({ error: 'failed' })
  })
})
