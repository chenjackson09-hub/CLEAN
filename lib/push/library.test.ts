/**
 * @jest-environment node
 */
// The real sending library, offline: it can sign and encrypt our message for a device.
import { createECDH, randomBytes } from 'crypto'
import webpush from 'web-push'
import { pushConfig } from './config'
import { arePushKeys } from './endpoints'
import { payloadFor } from './send'

it('builds an encrypted, signed request from freshly generated keys', () => {
  const vapid = webpush.generateVAPIDKeys()
  const config = pushConfig({ PUSH_ENABLED: 'on', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey })!
  expect(config).not.toBeNull()

  const device = createECDH('prime256v1')
  const keys = { p256dh: device.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') }
  expect(arePushKeys(keys.p256dh, keys.auth)).toBe(true)

  const payload = payloadFor({ title: 'בדיקה', body: 'Dana', url: 'https://example.org/', lang: 'he' })
  const request = webpush.generateRequestDetails({ endpoint: 'https://web.push.apple.com/abc', keys }, payload, {
    vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
    TTL: 60,
  })
  expect(request.headers.Authorization).toContain('vapid')
  expect(request.body!.includes(Buffer.from('Dana'))).toBe(false)
})
