import { respondToBooking } from './actions'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notify } from '@/lib/notifications'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))
jest.mock('@/lib/geocode', () => ({ geocodeAddress: jest.fn() }))
jest.mock('@/lib/appEmails', () => ({ emailRequestAnswered: jest.fn() }))
jest.mock('@/lib/notifications', () => ({ notify: jest.fn(), profileNames: jest.fn().mockResolvedValue(new Map()) }))
jest.mock('@/lib/notificationCleanup', () => ({ clearSettledRequestNotifications: jest.fn() }))
jest.mock('@/lib/chat', () => ({ ensureBookingInConversation: jest.fn() }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

// Every query is chainable; a table answers `single()` with `one` and anything awaited with `many`.
function fakeDb(tables: Record<string, { one?: unknown; many?: unknown[] }>) {
  return {
    auth: { getUser: async () => ({ data: { user: { id: 'cleaner-1' } } }) },
    from(table: string) {
      const chain: unknown = new Proxy({}, {
        get(_t, prop: string) {
          if (prop === 'then') return (res: (v: unknown) => void) => res({ data: tables[table]?.many ?? [], error: null })
          if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve({ data: tables[table]?.one ?? null, error: null })
          return () => chain
        },
      })
      return chain
    },
  }
}

const booking = {
  id: 'b1', status: 'pending', response_deadline: new Date(Date.now() + 3600_000).toISOString(),
  scheduled_date: '2099-01-10', scheduled_start: '10:00:00', duration_hours: 3, customer_id: 'host-1', clean_group_id: 'frame-1',
}

async function acceptWithSiblings(siblings: { id: string; cleaner_id: string; scheduled_date: string }[]) {
  ;(createClient as jest.Mock).mockResolvedValue(fakeDb({
    bookings: { one: booking },
    cleaner_availability: { many: [{ id: 's1', start_time: '09:00:00', end_time: '15:00:00' }] },
  }))
  ;(createAdminClient as jest.Mock).mockReturnValue(fakeDb({ bookings: { many: siblings } }))
  expect(await respondToBooking('b1', 'accepted')).toEqual({ success: true })
  return (notify as jest.Mock).mock.calls.flatMap(([, input]) => [input].flat()).filter((n) => n.kind === 'request_taken')
}

describe('who is told "the host matched with another cleaner" after an accept', () => {
  beforeEach(() => (notify as jest.Mock).mockClear())

  it('tells other cleaners, never the one who accepted about their own other days', async () => {
    const told = await acceptWithSiblings([
      { id: 'b2', cleaner_id: 'cleaner-1', scheduled_date: '2099-01-11' },
      { id: 'b3', cleaner_id: 'cleaner-2', scheduled_date: '2099-01-11' },
    ])
    expect(told).toEqual([expect.objectContaining({ userId: 'cleaner-2', bookingId: 'b3' })])
  })

  it('says nothing when only their own days were closed', async () => {
    expect(await acceptWithSiblings([{ id: 'b2', cleaner_id: 'cleaner-1', scheduled_date: '2099-01-11' }])).toEqual([])
  })
})
