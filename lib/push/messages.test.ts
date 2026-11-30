import { buildMessage, destinationFor, type MessageEntry } from './messages'
import { pushRule } from './policy'

const ORIGIN = 'https://example.org'
const entry = (over: Partial<MessageEntry> = {}): MessageEntry => ({
  id: 'n1',
  kind: 'request_received',
  actor_id: 'host-1',
  booking_id: 'b1',
  data: {
    name: 'Noa Rosen',
    date: '2026-12-03',
    time: '09:00',
    // Things that must never reach a lock screen, even if an entry ever carried them.
    address: 'Herzl 5',
    phone: '0501234567',
    avatar: 'https://example.org/a.jpg',
    note: 'door code 1234',
  },
  href: '/cleaner/requests',
  ...over,
})

describe('lock-screen wording', () => {
  it('shows a first name, a date and a time, and nothing private', () => {
    const message = buildMessage([entry()], 'cleaner', 'en', ORIGIN)!
    expect(message.title).toBe('New booking request')
    expect(message.body).toMatch(/^Noa asked for a clean on .*3.* at 09:00\.$/)
    const everything = JSON.stringify(message)
    for (const secret of ['Rosen', 'Herzl', '0501234567', '1234', 'a.jpg']) expect(everything).not.toContain(secret)
  })

  it('has English and Hebrew words for every pushed event, with no gaps left in the text', () => {
    const kinds = [
      'request_received', 'host_kept_request', 'request_accepted', 'request_declined', 'request_expired',
      'request_cleaner_unavailable', 'booking_cancelled_by_cleaner', 'booking_cancelled_by_host',
      'availability_changed', 'chat_message', 'request_expiring', 'clean_tomorrow', 'cleaner_available',
      'account_approved', 'account_rejected', 'area_opened',
    ]
    for (const kind of kinds) {
      expect(pushRule(kind)).not.toBeNull()
      for (const lang of ['en', 'he'] as const) {
        const message = buildMessage([entry({ kind, data: { name: 'Noa', date: '2026-12-03', time: '09:00', place_en: 'Metula', place_he: 'מטולה' } })], 'host', lang, ORIGIN)!
        expect(message.title.length).toBeGreaterThan(0)
        expect(message.body).not.toMatch(/undefined|null|NaN| {2}/)
        expect(message.lang).toBe(lang)
      }
    }
    expect(buildMessage([entry({ kind: 'rating_received' })], 'host', 'en', ORIGIN)).toBeNull()
  })

  it('copes with a missing name', () => {
    expect(buildMessage([entry({ kind: 'chat_message', data: {} })], 'host', 'en', ORIGIN)!.body).toBe('Someone sent you a message.')
  })

  it('mentions the other watched days', () => {
    const message = buildMessage([entry({ kind: 'cleaner_available', data: { date: '2026-12-03', more: 2 } })], 'host', 'en', ORIGIN)!
    expect(message.body).toContain('and 2 more of your days')
  })

  it('combines several of a kind into one message that opens the list', () => {
    const many = [entry({ id: 'a', kind: 'request_expired' }), entry({ id: 'b', kind: 'request_expired', booking_id: 'b2' })]
    expect(buildMessage(many, 'host', 'en', ORIGIN)).toMatchObject({ body: '2 requests got no answer.', url: `${ORIGIN}/bookings` })
    const days = ['a', 'b'].map((id) => entry({ id, kind: 'cleaner_available', booking_id: null, href: '/browse?day=2026-12-03' }))
    expect(buildMessage(days, 'host', 'en', ORIGIN)!.url).toBe(`${ORIGIN}/browse?day=2026-12-03`)
  })
})

describe('where tapping opens', () => {
  it('opens the request, booking or chat and carries the bell entry', () => {
    expect(buildMessage([entry()], 'cleaner', 'en', ORIGIN)!.url).toBe(`${ORIGIN}/cleaner/requests?host=host-1&pn=n1`)
    expect(buildMessage([entry({ kind: 'request_accepted' })], 'host', 'en', ORIGIN)!.url).toBe(`${ORIGIN}/bookings?booking=b1&pn=n1`)
    expect(destinationFor(entry({ kind: 'clean_tomorrow' }), 'cleaner')).toBe('/cleaner/dashboard?booking=b1')
    expect(destinationFor(entry({ kind: 'chat_message', href: '/chat/c9' }), 'host')).toBe('/chat/c9')
  })

  it('never leaves the app', () => {
    for (const href of ['https://evil.com', '//evil.com', '/\\evil.com', '', null]) {
      expect(destinationFor(entry({ kind: 'chat_message', href }), 'host')).toBe('/home')
    }
  })
})
