import { render, screen } from '@testing-library/react'
import RequestsPage from './page'

const mockPending = jest.fn()
jest.mock('@/lib/supabase/server', () => ({ getCurrentUser: async () => ({ id: 'me' }) }))
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const chain: unknown = new Proxy({}, {
        get(_t, prop: string) {
          if (prop === 'then') return (res: (v: unknown) => void) => res(table === 'bookings' ? mockPending() : { data: [] })
          if (prop === 'single') return () => Promise.resolve({ data: { hourly_rate: 90 } })
          return () => chain
        },
      })
      return chain
    },
  }),
}))
jest.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined }) }))
jest.mock('@/lib/localities/areaNames', () => ({ fetchCustomerAreas: async () => new Map() }))
jest.mock('./RequestGroupRow', () => ({
  __esModule: true,
  default: ({ group, initiallyOpen }: { group: { customerId: string }; initiallyOpen?: boolean }) => (
    <div>{`row ${group.customerId}${initiallyOpen ? ' open' : ''}`}</div>
  ),
}))

describe('requests page empty state', () => {
  it('invites the cleaner to open more time slots, with a link to the schedule', async () => {
    mockPending.mockReturnValue({ data: [] })
    render(await RequestsPage({}))
    expect(screen.getByText('No requests at the moment.')).toBeInTheDocument()
    expect(screen.getByText('Open more time slots to maximize your job opportunities.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open time slots' })).toHaveAttribute('href', '/cleaner/availability')
  })
})

describe('opening a request from a notification', () => {
  const request = (id: string, customer_id: string) => ({ id, customer_id, clean_group_id: null, profiles: { full_name: 'Dana', avatar_url: null } })

  it('opens only the linked host’s request', async () => {
    mockPending.mockReturnValue({ data: [request('1', 'a'), request('2', 'b')] })
    render(await RequestsPage({ searchParams: Promise.resolve({ host: 'b' }) }))
    expect(screen.getByText('row a')).toBeInTheDocument()
    expect(screen.getByText('row b open')).toBeInTheDocument()
  })

  it('opens nothing for someone who has no request here', async () => {
    mockPending.mockReturnValue({ data: [request('1', 'a')] })
    render(await RequestsPage({ searchParams: Promise.resolve({ host: 'zzz' }) }))
    expect(screen.queryByText(/open/)).toBeNull()
  })
})
