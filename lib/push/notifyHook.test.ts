/** @jest-environment node */
import { notify, notifyNew } from '@/lib/notifications'
import { dispatchPush } from './dispatch'
import { afterResponse } from '@/lib/afterResponse'

jest.mock('./dispatch', () => ({ dispatchPush: jest.fn(async () => {}) }))
jest.mock('@/lib/afterResponse', () => ({ afterResponse: jest.fn() }))
const dispatch = dispatchPush as jest.Mock
const after = afterResponse as jest.Mock

const added = [{ id: 'n1', user_id: 'u' }]
function fakeAdmin() {
  const select = jest.fn(() => Promise.resolve({ data: added, error: null }))
  // Like the real builder: awaitable on its own, or with .select() for the new rows.
  const write = { select, then: (ok: (v: unknown) => void) => ok({ error: null }) }
  return { select, from: () => ({ upsert: () => write }) }
}
const input = { userId: 'u', kind: 'request_accepted' as const, bookingId: 'b', href: '/bookings', once: true }

const saved = process.env
beforeEach(() => {
  process.env = { ...saved, PUSH_ENABLED: 'on', VAPID_PUBLIC_KEY: 'B'.repeat(87), VAPID_PRIVATE_KEY: 'k'.repeat(43) }
  dispatch.mockClear()
  after.mockReset().mockImplementation(async (task: () => Promise<void>) => task())
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterAll(() => { process.env = saved })

describe('the bell hands new entries to phone push', () => {
  it('passes on exactly the rows that were really new', async () => {
    const admin = fakeAdmin()
    await notify(admin as never, input)
    expect(dispatch).toHaveBeenCalledWith(admin, added)
    dispatch.mockClear()
    expect(await notifyNew(admin as never, input)).toBe(true)
    expect(dispatch).toHaveBeenCalledTimes(1)
  })

  it('writes the bell exactly as before when push is off, or not wanted', async () => {
    const admin = fakeAdmin()
    await notify(admin as never, input, { push: false })
    delete process.env.PUSH_ENABLED
    await notify(admin as never, input)
    await notifyNew(admin as never, input)
    expect(dispatch).not.toHaveBeenCalled()
    expect(admin.select).toHaveBeenCalledTimes(1) // only notifyNew's own "was it new?"
  })

  it('a broken sender never breaks the action', async () => {
    dispatch.mockRejectedValueOnce(new Error('down'))
    await expect(notify(fakeAdmin() as never, input)).resolves.toBeUndefined()
    after.mockRejectedValue(new Error('outside a request'))
    await expect(notify(fakeAdmin() as never, input)).resolves.toBeUndefined()
  })
})
