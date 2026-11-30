// What a browser hands over when someone turns push on, checked before it is stored or used.
// The server later calls that address, so only the real push services are accepted:
// otherwise a signed-in person could make the server call any website they like.

const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Android, most Chromium browsers
  /^([a-z0-9-]+\.)*push\.apple\.com$/, // Safari, iPhone, iPad
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, // Firefox
  /^([a-z0-9-]+\.)*notify\.windows\.com$/, // Edge on Windows
]

export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false
  try {
    const url = new URL(endpoint)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      PUSH_HOSTS.some((host) => host.test(url.hostname))
    )
  } catch {
    return false
  }
}

// base64url, optionally padded: a 65-byte key and a 16-byte secret.
export function arePushKeys(p256dh: unknown, auth: unknown): boolean {
  return (
    typeof p256dh === 'string' && /^[A-Za-z0-9_-]{87}=?$/.test(p256dh) &&
    typeof auth === 'string' && /^[A-Za-z0-9_-]{22}(==)?$/.test(auth)
  )
}
