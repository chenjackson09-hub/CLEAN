import { renderHook, waitFor } from '@testing-library/react'
import { usePendingRequestCount } from './usePendingRequestCount'

let mockPath = '/cleaner/dashboard'
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }))

let mockResult: { count: number | null; error: unknown } = { count: 0, error: null }
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'gt']) q[m] = () => q
      q.then = (resolve: (v: unknown) => void) => resolve(mockResult)
      return q
    },
  }),
}))

describe('usePendingRequestCount', () => {
  it('counts again when the page changes, so an answered request leaves the badge', async () => {
    mockResult = { count: 1, error: null }
    const { result, rerender } = renderHook(() => usePendingRequestCount('c1', 1))
    mockResult = { count: 0, error: null }
    mockPath = '/cleaner/requests'
    rerender()
    await waitFor(() => expect(result.current).toBe(0))
  })

  it('keeps the page-load number when counting fails', async () => {
    mockResult = { count: null, error: { message: 'offline' } }
    const { result } = renderHook(() => usePendingRequestCount('c1', 2))
    await waitFor(() => expect(result.current).toBe(2))
  })
})
