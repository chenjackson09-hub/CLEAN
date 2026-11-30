import { render, waitFor } from '@testing-library/react'
import PushOpened from './PushOpened'

jest.mock('next/navigation', () => ({ usePathname: () => '/bookings' }))
const mockSent = jest.fn()
const mockEq = jest.fn()
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: () => {
      const q = {
        update: () => q,
        eq: (...a: unknown[]) => { mockEq(...a); return q },
        is: () => q,
        then: (done: (r: unknown) => void) => { mockSent(); done({ error: null }) },
      }
      return q
    },
  }),
}))

const ID = '11111111-2222-3333-4444-555555555555'
beforeEach(() => jest.clearAllMocks())

describe('opening a tapped notification', () => {
  it('marks that entry read and tidies the address', async () => {
    window.history.replaceState(null, '', `/bookings?booking=b1&pn=${ID}`)
    render(<PushOpened />)
    await waitFor(() => expect(mockSent).toHaveBeenCalled())
    expect(mockEq).toHaveBeenCalledWith('id', ID)
    expect(window.location.search).toBe('?booking=b1')
  })

  it('does nothing without one, or with a made-up value', async () => {
    window.history.replaceState(null, '', '/bookings?booking=b1')
    render(<PushOpened />)
    window.history.replaceState(null, '', '/bookings?pn=1;drop')
    render(<PushOpened />)
    await waitFor(() => expect(window.location.search).toBe(''))
    expect(mockSent).not.toHaveBeenCalled()
  })
})
