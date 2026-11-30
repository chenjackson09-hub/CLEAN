import { saveDevice, claimCheck, removeDevice, loadPreferences, storePreferences, MAX_DEVICES } from './devices'

type Op = [string, unknown[]]
// A chainable stand-in: `answer(table, ops)` says what each finished query returns.
function fakeAdmin(answer: (table: string, ops: Op[]) => unknown = () => ({ data: null, error: null })) {
  const queries: { table: string; ops: Op[] }[] = []
  return {
    queries,
    from(table: string) {
      const q = { table, ops: [] as Op[] }
      queries.push(q)
      const chain: unknown = new Proxy({}, {
        get(_t, prop: string) {
          if (prop === 'then') return (res: (v: unknown) => void) => res(answer(table, q.ops))
          if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve(answer(table, [...q.ops, [prop, []]]))
          return (...args: unknown[]) => { q.ops.push([prop, args]); return chain }
        },
      })
      return chain
    },
  }
}
const has = (ops: Op[], name: string) => ops.some(([o]) => o === name)
const deletes = (db: ReturnType<typeof fakeAdmin>) => db.queries.filter((q) => has(q.ops, 'delete'))

const good = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }

describe('registering a device', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}))

  it('stores it for the signed-in account, moving it if another account had this browser', async () => {
    const db = fakeAdmin((_t, ops) => (has(ops, 'single') ? { data: { id: 'row-1' }, error: null } : { data: [], error: null }))
    expect(await saveDevice(db as never, 'me', good, 'he')).toBe('row-1')
    const [row, options] = db.queries[0].ops.find(([o]) => o === 'upsert')![1] as [Record<string, unknown>, unknown]
    expect(row).toMatchObject({ user_id: 'me', endpoint: good.endpoint, lang: 'he' })
    expect(options).toEqual({ onConflict: 'endpoint' })
  })

  it('refuses addresses outside the push services and malformed keys, writing nothing', async () => {
    const db = fakeAdmin()
    expect(await saveDevice(db as never, 'me', { ...good, endpoint: 'https://evil.com/x' }, 'en')).toBeNull()
    expect(await saveDevice(db as never, 'me', { ...good, keys: { p256dh: 'x', auth: 'y' } }, 'en')).toBeNull()
    expect(await saveDevice(db as never, 'me', undefined as never, 'en')).toBeNull()
    expect(db.queries).toHaveLength(0)
  })

  it(`keeps only the newest ${MAX_DEVICES}`, async () => {
    const rows = Array.from({ length: MAX_DEVICES + 2 }, (_, i) => ({ id: `d${i}` }))
    const db = fakeAdmin((_t, ops) => (has(ops, 'single') ? { data: { id: 'd0' }, error: null } : { data: rows, error: null }))
    await saveDevice(db as never, 'me', good, 'en')
    expect(deletes(db)[0].ops).toContainEqual(['in', ['id', ['d10', 'd11']]])
  })
})

describe('checking whose device this is', () => {
  const found = (user_id: string) => fakeAdmin((_t, ops) => (has(ops, 'maybeSingle') ? { data: { id: 'row-1', user_id }, error: null } : { error: null }))

  it('keeps my own registration', async () => {
    const db = found('me')
    expect(await claimCheck(db as never, 'me', good.endpoint, 'en')).toEqual({ id: 'row-1' })
    expect(deletes(db)).toHaveLength(0)
  })

  it('removes a registration left by another account', async () => {
    const db = found('someone-else')
    expect(await claimCheck(db as never, 'me', good.endpoint, 'en')).toBeNull()
    expect(deletes(db)[0].ops).toContainEqual(['eq', ['id', 'row-1']])
  })

  it('only ever removes a device belonging to the person asking', async () => {
    const db = fakeAdmin()
    await removeDevice(db as never, 'me', { endpoint: good.endpoint })
    expect(db.queries[0].ops).toEqual(expect.arrayContaining([['eq', ['user_id', 'me']], ['eq', ['endpoint', good.endpoint]]]))
  })
})

describe('preferences', () => {
  it('has everything on when the person never changed anything', async () => {
    expect(await loadPreferences(fakeAdmin() as never, 'me')).toEqual({ enabled: true, disabled: [] })
  })

  it('reports unavailable when the table cannot be read', async () => {
    const db = fakeAdmin(() => ({ data: null, error: { message: 'relation does not exist' } }))
    expect(await loadPreferences(db as never, 'me')).toBeNull()
    expect(await storePreferences(db as never, 'me', { enabled: false })).toBe(false)
  })

  it('keeps the type choices when only the main switch changes, and ignores unknown names', async () => {
    const db = fakeAdmin((_t, ops) => (has(ops, 'maybeSingle') ? { data: { push_enabled: true, disabled_categories: ['messages', 'bogus'] }, error: null } : { error: null }))
    await storePreferences(db as never, 'me', { enabled: false })
    const [row] = db.queries.at(-1)!.ops.find(([o]) => o === 'upsert')![1] as [Record<string, unknown>]
    expect(row).toMatchObject({ user_id: 'me', push_enabled: false, disabled_categories: ['messages'] })
  })
})
