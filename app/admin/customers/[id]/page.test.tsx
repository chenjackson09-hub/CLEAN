import AdminHostPage from './page'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdmin } from '@/app/admin/requireAdmin'

jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))
jest.mock('@/app/admin/requireAdmin', () => ({ isAdmin: jest.fn() }))
jest.mock('@/lib/onboarding/unfinished', () => ({ fetchUnfinishedIds: jest.fn().mockResolvedValue(new Set()) }))
jest.mock('@/lib/localities/areaNames', () => ({ fetchCustomerAreas: jest.fn().mockResolvedValue(new Map()) }))
jest.mock('@/lib/cindyVerified', () => ({ fetchCindyVerified: jest.fn().mockResolvedValue(new Set()) }))
jest.mock('./HostReview', () => ({ HostReview: () => null }))
jest.mock('next/navigation', () => ({
  redirect: jest.fn(() => { throw new Error('REDIRECT') }),
  notFound: jest.fn(() => { throw new Error('NOT_FOUND') }),
}))

function fakeClient(role: string) {
  const rows: Record<string, unknown> = {
    profiles: { role, full_name: 'Test Host', phone: '050', avatar_url: null },
    customers: { id: 'h1', status: 'pending', home_instructions: 'door code 1234', home_photos: ['h1/a.jpg'] },
  }
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      not: () => query,
      order: () => query,
      returns: async () => ({ data: [] }),
      maybeSingle: async () => ({ data: rows[table] }),
    }
    return query
  }
  const getUserById = async () => ({ data: { user: { email: 'host@example.com' } } })
  return { from, auth: { admin: { getUserById } } }
}

const args = { params: Promise.resolve({ id: 'h1' }), searchParams: Promise.resolve({}) }

describe('admin host page', () => {
  beforeEach(() => jest.clearAllMocks())

  it('reads nothing for someone who is not an admin', async () => {
    ;(isAdmin as jest.Mock).mockResolvedValue(false)
    await expect(AdminHostPage(args)).rejects.toThrow('REDIRECT')
    expect(createAdminClient).not.toHaveBeenCalled()
  })

  it('never sends the private home notes or photos to the screen', async () => {
    ;(isAdmin as jest.Mock).mockResolvedValue(true)
    ;(createAdminClient as jest.Mock).mockReturnValue(fakeClient('customer'))
    const tree = await AdminHostPage(args)
    expect(tree.props.children.props.customer).toMatchObject({ home_instructions: null })
    expect(tree.props.children.props.customer).not.toHaveProperty('home_photos')
    expect(tree.props.children.props.privatePhotoCount).toBe(1)
    expect(JSON.stringify(tree.props.children.props)).not.toContain('door code')
    expect(JSON.stringify(tree.props.children.props)).not.toContain('a.jpg')
  })

  it('is not found for an account that is not a host', async () => {
    ;(isAdmin as jest.Mock).mockResolvedValue(true)
    ;(createAdminClient as jest.Mock).mockReturnValue(fakeClient('cleaner'))
    await expect(AdminHostPage(args)).rejects.toThrow('NOT_FOUND')
  })
})
