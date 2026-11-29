import CleanerProfilePage from './page'
import { getCurrentUser } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdmin } from '@/app/admin/requireAdmin'

jest.mock('@/lib/supabase/server', () => ({
  getCurrentUser: jest.fn(),
  createClient: jest.fn(async () => ({ from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [] }) }) }) }) })),
}))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))
jest.mock('@/app/admin/requireAdmin', () => ({ isAdmin: jest.fn() }))
jest.mock('@/lib/localities/areaNames', () => ({ fetchCleanerAreas: jest.fn(async () => new Map([['c1', { he: 'בית הלל', en: 'Beit Hillel' }]])) }))
jest.mock('@/lib/cindyVerified', () => ({ fetchCindyVerified: jest.fn(async () => new Set()) }))
jest.mock('@/lib/experience', () => ({ fetchExperienceRanges: jest.fn(async () => new Map()) }))
jest.mock('@/lib/cleanerReviews', () => ({ fetchCleanerReviews: jest.fn(async () => []) }))
jest.mock('./CleanerProfile', () => ({ CleanerProfile: () => null }))
jest.mock('next/navigation', () => ({ notFound: jest.fn(() => { throw new Error('NOT_FOUND') }) }))

function fakeAdmin(status: string) {
  const row = { id: 'c1', status, address: 'Herzl 5, בית הלל', birthdate: '1995-03-05', hourly_rate: 70 }
  return {
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        gte: async () => ({ data: [] }),
        single: async () => ({ data: table === 'cleaners' ? row : { full_name: 'Noa R', avatar_url: null }, error: null }),
        then: (resolve: (v: unknown) => void) => resolve({ data: [] }),
      }
      return query
    },
  }
}

const props = { params: Promise.resolve({ id: 'c1' }), searchParams: Promise.resolve({}) }

describe('cleaner profile page privacy', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    ;(getCurrentUser as jest.Mock).mockResolvedValue({ id: 'h1' })
    ;(isAdmin as jest.Mock).mockResolvedValue(false)
    ;(createAdminClient as jest.Mock).mockReturnValue(fakeAdmin('approved'))
  })

  it('sends the age and the town, never the birth date or the street', async () => {
    const tree = await CleanerProfilePage(props)
    const sent = tree.props.children.props.cleaner
    expect(sent.age).toBeGreaterThan(30)
    expect(sent.area).toBe('בית הלל')
    expect(JSON.stringify(sent)).not.toMatch(/1995-03-05|Herzl/)
  })

  it('hides a cleaner who is not approved from a host', async () => {
    ;(createAdminClient as jest.Mock).mockReturnValue(fakeAdmin('pending'))
    await expect(CleanerProfilePage(props)).rejects.toThrow('NOT_FOUND')
  })

  it('lets an admin read a pending cleaner before deciding', async () => {
    ;(createAdminClient as jest.Mock).mockReturnValue(fakeAdmin('pending'))
    ;(isAdmin as jest.Mock).mockResolvedValue(true)
    await expect(CleanerProfilePage(props)).resolves.toBeTruthy()
  })

  it('reads nothing for someone who is not signed in', async () => {
    ;(getCurrentUser as jest.Mock).mockResolvedValue(null)
    await expect(CleanerProfilePage(props)).rejects.toThrow('NOT_FOUND')
    expect(createAdminClient).not.toHaveBeenCalled()
  })
})
