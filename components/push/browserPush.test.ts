import { turnOnPush, turnOffPush, pushSupport, turnedOnHere, keyBytes } from './browserPush'
import { enablePushOnDevice } from '@/lib/actions/push'

jest.mock('@/lib/actions/push', () => ({ enablePushOnDevice: jest.fn() }))

const order: string[] = []
const unsubscribe = jest.fn()
const subscription = { endpoint: 'https://web.push.apple.com/a', options: {}, toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }), unsubscribe }
let existing: typeof subscription | null
const registration = {
  pushManager: {
    getSubscription: jest.fn(async () => existing),
    subscribe: jest.fn(async () => { order.push('subscribe'); return subscription }),
  },
}

function browser(permission: string, ua = 'Mozilla/5.0 (Android 15) Chrome/140') {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: ua })
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register: jest.fn(async () => { order.push('register') }), ready: Promise.resolve(registration), getRegistration: async () => registration },
  })
  Object.assign(window, { PushManager: function () {} })
  Object.defineProperty(window, 'Notification', {
    configurable: true,
    value: { permission, requestPermission: jest.fn(async () => { order.push('ask'); return permission }) },
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  localStorage.clear()
  order.length = 0
  existing = null
  ;(enablePushOnDevice as jest.Mock).mockResolvedValue({ success: true })
})

describe('turning push on', () => {
  it('asks permission before anything else, then registers and remembers whose it is', async () => {
    browser('granted')
    expect(await turnOnPush('me', 'AQAB', 'en')).toBe('on')
    expect(order).toEqual(['ask', 'register', 'subscribe'])
    expect(registration.pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }))
    expect(turnedOnHere('me')).toBe(true)
  })

  it.each([['denied', 'denied'], ['default', 'dismissed']])('registers nothing when permission is %s', async (permission, result) => {
    browser(permission)
    expect(await turnOnPush('me', 'AQAB', 'en')).toBe(result)
    expect(order).toEqual(['ask'])
    expect(enablePushOnDevice).not.toHaveBeenCalled()
  })

  it('undoes the browser registration when the server refuses it', async () => {
    browser('granted')
    ;(enablePushOnDevice as jest.Mock).mockResolvedValue({ error: 'failed' })
    expect(await turnOnPush('me', 'AQAB', 'en')).toBe('failed')
    expect(unsubscribe).toHaveBeenCalled()
    expect(turnedOnHere('me')).toBe(false)
  })

  it('turning off removes it on the server first, and keeps it if that fails', async () => {
    browser('granted')
    existing = subscription
    expect(await turnOffPush('me', async () => ({ error: 'failed' }))).toBe(false)
    expect(unsubscribe).not.toHaveBeenCalled()
    expect(await turnOffPush('me', async () => ({ success: true as const }))).toBe(true)
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('remembers every account that turned it on in this browser, not only the last one', async () => {
    browser('granted')
    await turnOnPush('host', 'AQAB', 'en')
    await turnOnPush('cleaner', 'AQAB', 'en')
    expect(turnedOnHere('host')).toBe(true)
    expect(turnedOnHere('cleaner')).toBe(true)
    // switching it off forgets only that account
    await turnOffPush('host', async () => ({ success: true as const }))
    expect(turnedOnHere('host')).toBe(false)
    expect(turnedOnHere('cleaner')).toBe(true)
  })

  it('still knows the account remembered by the earlier version', () => {
    localStorage.setItem('cindyPushUser', 'old-account')
    expect(turnedOnHere('old-account')).toBe(true)
  })
})

describe('what this device can do', () => {
  it('needs the Home Screen app on an iPhone', () => {
    browser('default', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Version/18.5 Safari')
    window.matchMedia = (() => ({ matches: false })) as never
    expect(pushSupport()).toBe('ios-needs-install')
    window.matchMedia = (() => ({ matches: true })) as never
    expect(pushSupport()).toBe('supported')
  })

  it('treats another app’s built-in browser as unsupported', () => {
    browser('default', 'Mozilla/5.0 (iPhone) Instagram 300')
    window.matchMedia = (() => ({ matches: false })) as never
    expect(pushSupport()).toBe('unsupported')
  })

  it('reads the key the way the browser needs it', () => {
    expect(Array.from(keyBytes('AQAB'))).toEqual([1, 0, 1])
  })
})
