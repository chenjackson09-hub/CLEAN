import { enablePushOnDevice, getPushSettings, disablePushOnDevice, savePushPreferences, checkPushDevice } from './push'
import * as devices from '@/lib/push/devices'

let mockUser: { id: string; email: string } | null
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn(async () => ({ auth: { getUser: async () => ({ data: { user: mockUser } }) } })) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn(() => ({})) }))
jest.mock('@/lib/push/deviceCookie', () => ({ rememberDevice: jest.fn(), forgetDeviceCookie: jest.fn() }))
jest.mock('@/lib/push/devices', () => ({
  saveDevice: jest.fn(), removeDevice: jest.fn(), removeAllDevices: jest.fn(), claimCheck: jest.fn(),
  loadPreferences: jest.fn(), storePreferences: jest.fn(),
}))

const sub = { endpoint: 'https://web.push.apple.com/a', keys: { p256dh: 'x', auth: 'y' } }
const env = process.env

beforeEach(() => {
  jest.clearAllMocks()
  mockUser = { id: 'me', email: 'tester@example.org' }
  process.env = { ...env, PUSH_ENABLED: 'test', PUSH_TEST_EMAILS: 'tester@example.org', VAPID_PUBLIC_KEY: 'B'.repeat(87), VAPID_PRIVATE_KEY: 'k'.repeat(43) }
  ;(devices.saveDevice as jest.Mock).mockResolvedValue('row-1')
  ;(devices.storePreferences as jest.Mock).mockResolvedValue(true)
  ;(devices.loadPreferences as jest.Mock).mockResolvedValue({ enabled: true, disabled: [] })
})
afterAll(() => { process.env = env })

describe('push actions', () => {
  it('registers the signed-in account only', async () => {
    expect(await enablePushOnDevice(sub, 'en')).toEqual({ success: true })
    expect(devices.saveDevice).toHaveBeenCalledWith({}, 'me', sub, 'en')
  })

  it.each([
    ['signed out', () => { mockUser = null }],
    ['not on the test list', () => { mockUser = { id: 'x', email: 'real@example.org' } }],
    ['switched off', () => { process.env.PUSH_ENABLED = 'off' }],
  ])('does nothing when %s', async (_name, arrange) => {
    arrange()
    expect(await enablePushOnDevice(sub, 'en')).toEqual({ error: 'unavailable' })
    expect(await getPushSettings(null, 'en')).toEqual({ available: false })
    expect(await savePushPreferences({ enabled: false })).toEqual({ error: 'failed' })
    expect(await checkPushDevice(sub.endpoint, 'en')).toEqual({ registered: false })
    expect(devices.saveDevice).not.toHaveBeenCalled()
    expect(devices.storePreferences).not.toHaveBeenCalled()
  })

  it('never hands the private key to the browser', async () => {
    const settings = await getPushSettings(null, 'en')
    expect(settings).toMatchObject({ available: true, publicKey: 'B'.repeat(87), thisDevice: false })
    expect(JSON.stringify(settings)).not.toContain('k'.repeat(43))
  })

  it('lets a device be removed even after push is switched off', async () => {
    process.env.PUSH_ENABLED = 'off'
    expect(await disablePushOnDevice(sub.endpoint)).toEqual({ success: true })
    expect(devices.removeDevice).toHaveBeenCalledWith({}, 'me', { endpoint: sub.endpoint })
  })
})
