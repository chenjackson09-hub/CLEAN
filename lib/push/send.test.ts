import webpush from 'web-push'
import { sendPush, payloadFor } from './send'
import { isAllowedPushEndpoint, arePushKeys } from './endpoints'
import type { PushConfig } from './config'

// No message ever leaves the test: the sending call is replaced.
jest.mock('web-push', () => ({ __esModule: true, default: { sendNotification: jest.fn() } }))
const send = webpush.sendNotification as jest.Mock

const config: PushConfig = { mode: 'on', publicKey: 'p', privateKey: 's', subject: 'https://example.org', origin: 'https://example.org', testEmails: [] }
const target = { endpoint: 'https://web.push.apple.com/abc', p256dh: 'x', auth: 'y' }
const message = { title: 'Booking confirmed', body: 'Dana accepted.', url: 'https://example.org/bookings', lang: 'en' as const }
const options = { ttlSeconds: 3600, urgency: 'high' as const }

describe('where the server may send', () => {
  it('accepts the real push services only', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://wns2-par02p.notify.windows.com/w/?token=a']) {
      expect(isAllowedPushEndpoint(ok)).toBe(true)
    }
    for (const bad of ['http://web.push.apple.com/a', 'https://evil.com/a', 'https://web.push.apple.com.evil.com/a', 'https://evilpush.apple.com.example/a', 'https://a:b@fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'https://localhost/a', 'not a url', 42]) {
      expect(isAllowedPushEndpoint(bad)).toBe(false)
    }
  })

  it('checks the shape of the device keys', () => {
    expect(arePushKeys('B'.repeat(87), 'a'.repeat(22))).toBe(true)
    expect(arePushKeys('B'.repeat(10), 'a'.repeat(22))).toBe(false)
    expect(arePushKeys('B'.repeat(87), undefined)).toBe(false)
  })
})

describe('sending one push', () => {
  beforeEach(() => send.mockReset())

  it('uses the format iPhones can show by themselves, right-to-left in Hebrew', () => {
    expect(JSON.parse(payloadFor({ ...message, lang: 'he', tag: 't' }))).toEqual({
      web_push: 8030,
      notification: { title: message.title, body: message.body, navigate: message.url, tag: 't', lang: 'he', dir: 'rtl' },
    })
  })

  it('reports success, with the expiry and urgency passed on', async () => {
    send.mockResolvedValue({ statusCode: 201 })
    expect(await sendPush(config, target, message, options)).toEqual({ status: 'sent' })
    expect(send.mock.calls[0][2]).toMatchObject({ TTL: 3600, urgency: 'high' })
  })

  it.each([
    [404, 'gone'], [410, 'gone'], [429, 'temporary'], [503, 'temporary'], [400, 'failed'], [403, 'failed'], [undefined, 'temporary'],
  ])('treats answer %s as %s', async (statusCode, status) => {
    send.mockRejectedValue(Object.assign(new Error('x'), { statusCode }))
    expect(await sendPush(config, target, message, options)).toMatchObject({ status })
  })

  it('never calls an address outside the push services', async () => {
    expect(await sendPush(config, { ...target, endpoint: 'https://evil.com/x' }, message, options)).toMatchObject({ status: 'gone' })
    expect(send).not.toHaveBeenCalled()
  })
})
