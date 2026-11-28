import { redeemAdminInvite } from './actions'
import { createAdminClient } from '@/lib/supabase/admin'

jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))

const input = { token: 't', email: 'new@example.com', password: 'long-enough-1', full_name: 'New Admin' }

function fakeClient({ invite, roleError = null }: { invite: unknown; roleError?: unknown }) {
  const calls: string[] = []
  const createUser = jest.fn().mockResolvedValue({ data: { user: { id: 'u1' } }, error: null })
  const deleteUser = jest.fn().mockResolvedValue({ error: null })
  const upsert = jest.fn().mockImplementation(async () => {
    calls.push('profiles.upsert')
    return { error: roleError }
  })
  const from = (table: string) => ({
    select: () => ({ eq: () => ({ single: async () => ({ data: invite, error: null }) }) }),
    upsert,
    delete: () => ({ eq: async () => (calls.push(`${table}.delete`), { error: null }) }),
    update: () => ({ eq: async () => (calls.push(`${table}.update`), { error: null }) }),
  })
  ;(createAdminClient as jest.Mock).mockReturnValue({ from, auth: { admin: { createUser, deleteUser } } })
  return { calls, createUser, deleteUser, upsert }
}

const openInvite = { id: 'i1', used_at: null, expires_at: new Date(Date.now() + 60_000).toISOString() }

describe('redeemAdminInvite', () => {
  it('sets the admin role on the server, removes the host row, then uses up the invite', async () => {
    const m = fakeClient({ invite: openInvite })
    expect(await redeemAdminInvite(input)).toEqual({ success: true })
    expect(m.upsert).toHaveBeenCalledWith({ id: 'u1', role: 'admin', full_name: 'New Admin' })
    expect(m.calls).toEqual(['profiles.upsert', 'customers.delete', 'admin_invites.update'])
  })

  it('removes the new account and keeps the invite when the role cannot be set', async () => {
    const m = fakeClient({ invite: openInvite, roleError: { message: 'nope' } })
    expect(await redeemAdminInvite(input)).toEqual({ error: 'Could not create the account.' })
    expect(m.deleteUser).toHaveBeenCalledWith('u1')
    expect(m.calls).toEqual(['profiles.upsert'])
  })

  it('creates nothing for a used invite', async () => {
    const m = fakeClient({ invite: { ...openInvite, used_at: new Date().toISOString() } })
    expect((await redeemAdminInvite(input)).error).toMatch(/already been used/)
    expect(m.createUser).not.toHaveBeenCalled()
  })
})
