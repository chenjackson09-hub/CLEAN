import { pushConfig, emailMayUsePush, userMayUsePush } from './config'

const keys = { VAPID_PUBLIC_KEY: 'B'.repeat(87), VAPID_PRIVATE_KEY: 'k'.repeat(43) }

describe('push switch', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}))

  it('is off unless explicitly switched on', () => {
    for (const PUSH_ENABLED of [undefined, '', 'off', 'yes', 'true']) expect(pushConfig({ ...keys, PUSH_ENABLED })).toBeNull()
  })

  it('stays off when a key is missing or malformed', () => {
    expect(pushConfig({ PUSH_ENABLED: 'on' })).toBeNull()
    expect(pushConfig({ ...keys, PUSH_ENABLED: 'on', VAPID_PRIVATE_KEY: 'short' })).toBeNull()
  })

  it('uses a website address as the contact, never localhost', () => {
    expect(pushConfig({ ...keys, PUSH_ENABLED: 'on', NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' })?.subject).toBe('https://clean-roan.vercel.app')
    expect(pushConfig({ ...keys, PUSH_ENABLED: 'on', NEXT_PUBLIC_SITE_URL: 'https://example.org/' })?.subject).toBe('https://example.org')
  })

  it('in test mode allows only the listed accounts, and nobody when the list is empty', () => {
    const test = pushConfig({ ...keys, PUSH_ENABLED: 'test', PUSH_TEST_EMAILS: ' One@Test.dev , two@test.dev' })!
    expect(emailMayUsePush(test, 'one@test.dev')).toBe(true)
    expect(emailMayUsePush(test, 'other@test.dev')).toBe(false)
    expect(emailMayUsePush(test, null)).toBe(false)
    expect(emailMayUsePush(pushConfig({ ...keys, PUSH_ENABLED: 'test' })!, 'one@test.dev')).toBe(false)
  })

  it('looks the email up on the server, and says no when that fails', async () => {
    const config = pushConfig({ ...keys, PUSH_ENABLED: 'test', PUSH_TEST_EMAILS: 'one@test.dev' })!
    const admin = (result: unknown) => ({ auth: { admin: { getUserById: async () => result } } }) as never
    expect(await userMayUsePush(admin({ data: { user: { email: 'one@test.dev' } }, error: null }), config, 'u')).toBe(true)
    expect(await userMayUsePush(admin({ data: { user: null }, error: { message: 'x' } }), config, 'u')).toBe(false)
  })
})
