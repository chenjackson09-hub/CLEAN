/** @jest-environment node */
import { dispatchPush, processDuePushes, type NotificationRow, type PushClock } from './dispatch'
import { sendPush } from './send'

jest.mock('./send', () => ({ sendPush: jest.fn() }))
const send = sendPush as jest.Mock

type Row = Record<string, any>
// A small in-memory database: enough of the query builder for the sender.
function fakeDb(tables: Record<string, Row[]>) {
  let nextId = 1
  const broken = new Set<string>()
  return {
    tables,
    broken,
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@test.dev` } }, error: null }) } },
    from(table: string) {
      const rows = (tables[table] ??= [])
      const filters: ((r: Row) => boolean)[] = []
      let action: 'select' | 'update' | 'delete' | 'upsert' = 'select'
      let patch: Row = {}
      let added: Row[] = []
      let limit = Infinity
      const run = () => {
        if (broken.has(table)) return { data: null, error: { message: 'down' } }
        if (action === 'upsert') return { data: added.map((r) => ({ ...r })), error: null }
        const found = rows.filter((r) => filters.every((f) => f(r))).slice(0, limit)
        if (action === 'update') found.forEach((r) => Object.assign(r, patch))
        if (action === 'delete') found.forEach((r) => rows.splice(rows.indexOf(r), 1))
        return { data: found.map((r) => ({ ...r })), error: null }
      }
      const where = (f: (r: Row) => boolean) => { filters.push(f); return chain }
      const chain: any = {
        select: () => chain,
        order: () => chain,
        limit: (n: number) => { limit = n; return chain },
        eq: (c: string, v: unknown) => where((r) => r[c] === v),
        in: (c: string, v: unknown[]) => where((r) => v.includes(r[c])),
        gt: (c: string, v: string) => where((r) => r[c] > v),
        lt: (c: string, v: string) => where((r) => r[c] < v),
        lte: (c: string, v: string) => where((r) => r[c] <= v),
        update: (p: Row) => { action = 'update'; patch = p; return chain },
        delete: () => { action = 'delete'; return chain },
        upsert: (list: Row[]) => {
          action = 'upsert'
          if (!broken.has(table)) {
            for (const row of list) {
              if (rows.some((r) => r.notification_id === row.notification_id && r.subscription_id === row.subscription_id)) continue
              const full = { id: `x${nextId++}`, attempts: 0, ...row }
              rows.push(full)
              added.push(full)
            }
          }
          return chain
        },
        maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error } },
        then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no),
      }
      return chain
    },
  }
}

const NOON = new Date('2026-11-30T10:00:00.000Z') // 12:00 in Israel
const NIGHT = new Date('2026-11-30T21:00:00.000Z') // 23:00 in Israel
const MORNING = new Date('2026-12-01T05:05:00.000Z') // 07:05 in Israel
const clockAt = (at: Date, onSleep: () => void = () => {}): PushClock => ({ now: () => at, sleep: async () => onSleep() })

const entry = (over: Partial<NotificationRow> = {}): NotificationRow => ({
  id: 'n1',
  user_id: 'host',
  kind: 'request_accepted',
  actor_id: 'cleaner',
  booking_id: 'b1',
  data: { name: 'Noa', date: '2026-12-03' },
  href: '/bookings',
  read_at: null,
  created_at: NOON.toISOString(),
  ...over,
})

function world(entries: NotificationRow[], extra: Record<string, Row[]> = {}) {
  return fakeDb({
    notifications: entries.map((e) => ({ ...e })),
    push_subscriptions: [{ id: 'd1', user_id: 'host', endpoint: 'https://web.push.apple.com/1', p256dh: 'p', auth: 'a', lang: 'en' }],
    push_deliveries: [],
    notification_preferences: [],
    profiles: [{ id: 'host', role: 'customer' }, { id: 'cleaner', role: 'cleaner' }],
    customers: [{ id: 'host', status: 'approved' }],
    cleaners: [{ id: 'cleaner', status: 'approved' }],
    bookings: [{ id: 'b1', status: 'accepted', customer_id: 'host', cleaner_id: 'cleaner', response_deadline: '2026-12-01T10:00:00.000Z', scheduled_date: '2026-12-03', scheduled_start: '09:00:00' }],
    ...extra,
  })
}
const statuses = (db: ReturnType<typeof world>) => db.tables.push_deliveries.map((d) => d.status)
const run = (db: ReturnType<typeof world>, entries: NotificationRow[], at = NOON) => dispatchPush(db as never, entries, clockAt(at))

const saved = process.env
beforeEach(() => {
  process.env = { ...saved, PUSH_ENABLED: 'on', VAPID_PUBLIC_KEY: 'B'.repeat(87), VAPID_PRIVATE_KEY: 'k'.repeat(43), NEXT_PUBLIC_SITE_URL: 'https://example.org' }
  send.mockReset().mockResolvedValue({ status: 'sent' })
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})
afterAll(() => { process.env = saved })

describe('sending a push', () => {
  it('sends once to the recipient’s device and records it', async () => {
    const db = world([entry()])
    await run(db, [entry()])
    await run(db, [entry()]) // the same event again
    expect(send).toHaveBeenCalledTimes(1)
    const [, device, message, options] = send.mock.calls[0]
    expect(device.id).toBe('d1')
    expect(message).toMatchObject({ title: 'Booking confirmed', url: 'https://example.org/bookings?booking=b1&pn=n1' })
    expect(options).toEqual({ ttlSeconds: 24 * 3600, urgency: 'high' })
    expect(statuses(db)).toEqual(['sent'])
    expect(db.tables.push_subscriptions[0].last_success_at).toBeDefined()
  })

  it('does nothing when push is switched off', async () => {
    delete process.env.PUSH_ENABLED
    const db = world([entry()])
    await run(db, [entry()])
    expect(send).not.toHaveBeenCalled()
    expect(statuses(db)).toEqual([])
  })

  it('in test mode sends only to the listed accounts', async () => {
    process.env.PUSH_ENABLED = 'test'
    process.env.PUSH_TEST_EMAILS = 'someone@test.dev'
    const db = world([entry()])
    await run(db, [entry()])
    expect(send).not.toHaveBeenCalled()
    process.env.PUSH_TEST_EMAILS = 'host@test.dev'
    await run(db, [entry()])
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('never sends bell-only events, or anything to the person who did it', async () => {
    const list = [entry({ kind: 'clean_completed' }), entry({ id: 'n2', actor_id: 'host' })]
    await run(world(list), list)
    expect(send).not.toHaveBeenCalled()
  })

  it('respects the main switch and each category', async () => {
    for (const preference of [{ push_enabled: false, disabled_categories: [] }, { push_enabled: true, disabled_categories: ['answers'] }]) {
      const db = world([entry()], { notification_preferences: [{ user_id: 'host', ...preference }] })
      await run(db, [entry()])
      expect(statuses(db)).toEqual(['skipped_preference'])
    }
    const db = world([entry()], { notification_preferences: [{ user_id: 'host', push_enabled: true, disabled_categories: ['messages'] }] })
    await run(db, [entry()])
    expect(statuses(db)).toEqual(['sent'])
  })

  it('skips news that is no longer true', async () => {
    const db = world([entry({ kind: 'request_declined' })]) // the booking is accepted
    await run(db, [entry({ kind: 'request_declined' })])
    expect(statuses(db)).toEqual(['skipped_stale'])
    expect(send).not.toHaveBeenCalled()
  })

  it('sends nothing about bookings to a suspended account', async () => {
    const db = world([entry()], { customers: [{ id: 'host', status: 'rejected' }] })
    await run(db, [entry()])
    expect(statuses(db)).toEqual(['skipped_stale'])
  })

  it('tells a cleaner about a request only while one from that host is still open', async () => {
    const request = entry({ user_id: 'cleaner', actor_id: 'host', kind: 'request_received', href: '/cleaner/requests' })
    const open = () => {
      const db = world([request], { push_subscriptions: [{ id: 'd2', user_id: 'cleaner', endpoint: 'https://web.push.apple.com/2', p256dh: 'p', auth: 'a', lang: 'he' }] })
      db.tables.bookings[0].status = 'pending'
      return db
    }
    await run(open(), [request])
    expect(send.mock.calls[0][2]).toMatchObject({ lang: 'he', url: 'https://example.org/cleaner/requests?host=host&pn=n1' })
    expect(send.mock.calls[0][3].ttlSeconds).toBe(24 * 3600) // until the request closes

    send.mockClear()
    const late = open()
    await run(late, [request], new Date('2026-12-01T11:00:00.000Z'))
    expect(statuses(late)).toEqual(['skipped_stale'])
    expect(send).not.toHaveBeenCalled()
  })

  it('holds an automatic nudge at night and sends it in the morning', async () => {
    const expired = entry({ kind: 'request_expired', created_at: NIGHT.toISOString() })
    const db = world([expired])
    db.tables.bookings[0].status = 'declined'
    await run(db, [expired], NIGHT)
    expect(db.tables.push_deliveries[0]).toMatchObject({ status: 'held', send_after: '2026-12-01T05:00:00.000Z' })
    expect(send).not.toHaveBeenCalled()
    await processDuePushes(db as never, clockAt(MORNING))
    expect(send).toHaveBeenCalledTimes(1)
    expect(statuses(db)).toEqual(['sent'])
  })

  it('combines held messages of one kind into one', async () => {
    const two = ['b1', 'b2'].map((b, i) => entry({ id: `n${i}`, kind: 'request_expired', booking_id: b, created_at: NIGHT.toISOString() }))
    const db = world(two)
    db.tables.bookings = ['b1', 'b2'].map((id) => ({ id, status: 'declined', scheduled_date: '2026-12-03', scheduled_start: '09:00' }))
    await run(db, two, NIGHT)
    await processDuePushes(db as never, clockAt(MORNING))
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][2].body).toBe('2 requests got no answer.')
    expect(statuses(db)).toEqual(['sent', 'sent'])
  })

  it('drops a held message the person has already read', async () => {
    const expired = entry({ kind: 'request_expired', created_at: NIGHT.toISOString() })
    const db = world([expired])
    db.tables.bookings[0].status = 'declined'
    await run(db, [expired], NIGHT)
    db.tables.notifications[0].read_at = NIGHT.toISOString()
    await processDuePushes(db as never, clockAt(MORNING))
    expect(send).not.toHaveBeenCalled()
    expect(statuses(db)).toEqual(['skipped_read'])
  })

  it('sends news of something a person just did even at night', async () => {
    const accepted = entry({ created_at: NIGHT.toISOString() })
    await run(world([accepted]), [accepted], NIGHT)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('waits a moment for chat, and stays quiet when it was read meanwhile', async () => {
    const chat = entry({ kind: 'chat_message', booking_id: null, data: { name: 'Noa', conversation: 'c1', count: 1 }, href: '/chat/cleaner' })
    const db = world([chat])
    await dispatchPush(db as never, [chat], clockAt(NOON, () => { db.tables.notifications[0].read_at = NOON.toISOString() }))
    expect(send).not.toHaveBeenCalled()
    expect(statuses(db)).toEqual(['skipped_read'])
  })

  it('spaces out further messages in the same chat', async () => {
    const chat = (id: string, count: number) => entry({ id, kind: 'chat_message', booking_id: null, data: { name: 'Noa', conversation: 'c1', count }, href: '/chat/cleaner' })
    const db = world([chat('n1', 1)])
    await run(db, [chat('n1', 1)])
    db.tables.notifications = [chat('n2', 2)]
    await run(db, [chat('n2', 2)])
    expect(send).toHaveBeenCalledTimes(1)
    expect(statuses(db)).toEqual(['sent', 'skipped_limit'])
  })

  it('removes a registration the push service says is gone', async () => {
    send.mockResolvedValue({ status: 'gone', code: '410' })
    const db = world([entry()])
    await run(db, [entry()])
    expect(db.tables.push_subscriptions).toEqual([])
    expect(statuses(db)).toEqual(['removed'])
  })

  it('retries a temporary failure a limited number of times', async () => {
    send.mockResolvedValue({ status: 'temporary', code: '503' })
    const db = world([entry()])
    await run(db, [entry()])
    expect(send).toHaveBeenCalledTimes(2) // once, then one quick retry
    expect(statuses(db)).toEqual(['retry'])
    for (const minutes of [11, 22, 33]) await processDuePushes(db as never, clockAt(new Date(NOON.getTime() + minutes * 60_000)))
    expect(statuses(db)).toEqual(['failed'])
    expect(send).toHaveBeenCalledTimes(6)
  })

  it('tries again later when the database can’t be read', async () => {
    const db = world([entry()])
    db.broken.add('bookings')
    await run(db, [entry()])
    expect(statuses(db)).toEqual(['retry'])
    expect(send).not.toHaveBeenCalled()
  })

  it('closes a send that was cut off instead of repeating it', async () => {
    const db = world([entry()], { push_deliveries: [{ id: 'old', status: 'sending', updated_at: '2026-11-30T09:00:00.000Z' }] })
    await processDuePushes(db as never, clockAt(NOON))
    expect(db.tables.push_deliveries[0]).toMatchObject({ status: 'failed', error_code: 'interrupted' })
    expect(send).not.toHaveBeenCalled()
  })

  it('never throws, whatever breaks', async () => {
    const db = world([entry()])
    send.mockRejectedValue(new Error('boom'))
    await expect(run(db, [entry()])).resolves.toBeUndefined()
    expect(statuses(db)).toEqual(['failed'])
    await expect(dispatchPush({ from: () => { throw new Error('down') } } as never, [entry()])).resolves.toBeUndefined()
  })
})
