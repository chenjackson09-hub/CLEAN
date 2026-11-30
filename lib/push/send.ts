import webpush from 'web-push'
import type { PushConfig } from './config'
import { isAllowedPushEndpoint } from './endpoints'

// Hands ONE message to the push service of ONE device. SERVER ONLY.
// "sent" means the push service accepted it, not that anyone saw it.

export type PushTarget = { endpoint: string; p256dh: string; auth: string }

export type PushMessage = {
  title: string
  body: string
  url: string // absolute address inside Cindy, opened when tapped
  tag?: string // messages with the same tag replace each other on the device
  lang: 'en' | 'he'
}

export type SendOptions = { ttlSeconds: number; urgency: 'normal' | 'high' }

export type SendOutcome =
  | { status: 'sent' }
  | { status: 'gone'; code: string } // the device registration no longer exists
  | { status: 'temporary'; code: string } // worth trying again
  | { status: 'failed'; code: string } // trying again won't help

// The "declarative" web push shape: iPhones from iOS 18.4 show it on their own; everywhere
// else our service worker (public/sw.js) reads the same fields.
export function payloadFor(message: PushMessage): string {
  return JSON.stringify({
    web_push: 8030,
    notification: {
      title: message.title,
      body: message.body,
      navigate: message.url,
      ...(message.tag ? { tag: message.tag } : {}),
      lang: message.lang,
      dir: message.lang === 'he' ? 'rtl' : 'ltr',
    },
  })
}

export async function sendPush(config: PushConfig, target: PushTarget, message: PushMessage, options: SendOptions): Promise<SendOutcome> {
  if (!isAllowedPushEndpoint(target.endpoint)) return { status: 'gone', code: 'bad_endpoint' }
  try {
    await webpush.sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      payloadFor(message),
      {
        vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
        TTL: Math.max(0, Math.round(options.ttlSeconds)),
        urgency: options.urgency,
        timeout: 10_000,
      },
    )
    return { status: 'sent' }
  } catch (e) {
    // Only the status number is kept: error objects carry the device address.
    const code = (e as { statusCode?: number }).statusCode
    if (code === 404 || code === 410) return { status: 'gone', code: String(code) }
    if (code === undefined) return { status: 'temporary', code: 'network' }
    if (code === 429 || code >= 500) return { status: 'temporary', code: String(code) }
    return { status: 'failed', code: String(code) }
  }
}
