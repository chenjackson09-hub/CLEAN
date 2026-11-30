// public/sw.js run against a stand-in for the browser's service worker scope.
import { readFileSync } from 'fs'
import { join } from 'path'

type Listener = (event: Record<string, unknown>) => void

function load(openWindows: unknown[] = []) {
  const listeners: Record<string, Listener> = {}
  const showNotification = jest.fn().mockResolvedValue(undefined)
  const openWindow = jest.fn().mockResolvedValue(undefined)
  const self = {
    location: { origin: 'https://cindy.example' },
    registration: { showNotification },
    clients: { matchAll: jest.fn().mockResolvedValue(openWindows), openWindow, claim: jest.fn() },
    skipWaiting: jest.fn(),
    addEventListener: (name: string, listener: Listener) => { listeners[name] = listener },
  }
  new Function('self', readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8'))(self)
  async function fire(name: string, event: Record<string, unknown>) {
    const waiting: unknown[] = []
    listeners[name]({ ...event, waitUntil: (p: unknown) => waiting.push(p) })
    await Promise.all(waiting)
  }
  return { listeners, showNotification, openWindow, fire }
}

const push = (notification: unknown) => ({ data: { json: () => ({ web_push: 8030, notification }) } })

describe('the notification worker', () => {
  it('never intercepts page loads', () => {
    expect(Object.keys(load().listeners).sort()).toEqual(['activate', 'install', 'notificationclick', 'push'])
  })

  it('shows what was sent', async () => {
    const w = load()
    await w.fire('push', push({ title: 'Clean tomorrow', body: 'With Dana', navigate: 'https://cindy.example/bookings', tag: 't', lang: 'en', dir: 'ltr' }))
    expect(w.showNotification).toHaveBeenCalledWith('Clean tomorrow', expect.objectContaining({ body: 'With Dana', tag: 't', renotify: true, data: { url: 'https://cindy.example/bookings' } }))
  })

  it('still shows something when the message cannot be read', async () => {
    const w = load()
    await w.fire('push', { data: { json: () => { throw new Error('bad') } } })
    await w.fire('push', {})
    expect(w.showNotification).toHaveBeenCalledTimes(2)
    expect(w.showNotification.mock.calls[0][1]).not.toHaveProperty('renotify')
  })

  it('leaves a message the phone shows by itself alone', async () => {
    const w = load()
    await w.fire('push', { notification: {}, data: null })
    expect(w.showNotification).not.toHaveBeenCalled()
  })

  const click = (url: string) => ({ notification: { close: jest.fn(), data: { url } } })

  it('steers an open window to the page, or opens one', async () => {
    const open = { url: 'https://cindy.example/home', focus: jest.fn(), navigate: jest.fn() }
    const w = load([open])
    await w.fire('notificationclick', click('https://cindy.example/chat/1'))
    expect(open.navigate).toHaveBeenCalledWith('https://cindy.example/chat/1')
    expect(w.openWindow).not.toHaveBeenCalled()

    const closed = load()
    await closed.fire('notificationclick', click('/bookings'))
    expect(closed.openWindow).toHaveBeenCalledWith('https://cindy.example/bookings')
  })

  it('never opens an address outside Cindy', async () => {
    for (const url of ['https://evil.com/x', '//evil.com', 'javascript:alert(1)']) {
      const w = load()
      await w.fire('notificationclick', click(url))
      expect(w.openWindow).toHaveBeenCalledWith('https://cindy.example/')
    }
  })
})
