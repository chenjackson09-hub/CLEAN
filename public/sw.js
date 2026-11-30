// Cindy's service worker: phone push notifications, nothing else.
// It deliberately has no "fetch" handler and caches nothing, so it never changes how pages load.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// Only addresses inside Cindy are ever opened.
function insideCindy(address) {
  try {
    const url = new URL(address, self.location.origin)
    if (url.origin === self.location.origin) return url.href
  } catch {
    // not an address
  }
  return self.location.origin + '/'
}

self.addEventListener('push', (event) => {
  // Newer iPhones read the message themselves and show it unless we replace it.
  if (event.notification) return
  let message = null
  try {
    message = event.data.json().notification
  } catch {
    // unreadable: still show something below
  }
  const { title, body, tag, lang, dir, navigate } = message || {}
  // Every push must show a notification, or Safari cancels the registration.
  event.waitUntil(
    self.registration.showNotification(title || 'Cindy', {
      body: body || '',
      icon: '/icons/icon-192.png',
      lang,
      dir: dir || 'auto',
      // A newer message with the same tag replaces the older one, and still alerts.
      ...(tag ? { tag, renotify: true } : {}),
      data: { url: navigate || '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = insideCindy(event.notification.data && event.notification.data.url)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin)
      if (open) {
        try {
          await open.focus()
          await open.navigate(url)
          return
        } catch {
          // this window can't be steered: open the address instead
        }
      }
      await self.clients.openWindow(url)
    })(),
  )
})
