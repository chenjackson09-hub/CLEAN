import { shortDateLabel } from '@/lib/dateLabels'
import { isolateName } from '@/lib/bidi'
import type { PushRole } from './categories'
import type { PushMessage } from './send'

// The words that appear on a lock screen. PRIVACY: a first name, a date and a time at most.
// Never an address, phone number, price, note or the text of a chat message.

export type MessageEntry = {
  id: string
  kind: string
  actor_id: string | null
  booking_id: string | null
  data: Record<string, unknown> | null
  href: string | null
}

type Lang = 'en' | 'he'
type Values = { name: string; date: string; time: string; place: string; more: number }
type Words = { title: string; body: (v: Values) => string }

const TEXT: Record<string, Record<Lang, Words>> = {
  request_received: {
    en: { title: 'New booking request', body: (v) => `${v.name} asked for a clean on ${v.date} at ${v.time}.` },
    he: { title: 'בקשת ניקיון חדשה', body: (v) => `${v.name} ביקש/ה ניקיון ב${v.date} בשעה ${v.time}.` },
  },
  host_kept_request: {
    en: { title: 'Request still wanted', body: (v) => `${v.name} still wants the clean on ${v.date}.` },
    he: { title: 'הבקשה עדיין רלוונטית', body: (v) => `${v.name} עדיין מעוניין/ת בניקיון ב${v.date}.` },
  },
  request_accepted: {
    en: { title: 'Booking confirmed', body: (v) => `${v.name} accepted your request for ${v.date}.` },
    he: { title: 'הניקיון אושר', body: (v) => `${v.name} אישר/ה את הבקשה ל${v.date}.` },
  },
  request_declined: {
    en: { title: 'Request declined', body: (v) => `${v.name} can’t take ${v.date}.` },
    he: { title: 'הבקשה נדחתה', body: (v) => `${v.name} לא יכול/ה ב${v.date}.` },
  },
  request_expired: {
    en: { title: 'No answer to your request', body: (v) => `${v.name} didn’t answer about ${v.date}.` },
    he: { title: 'לא התקבלה תשובה', body: (v) => `${v.name} לא השיב/ה לבקשה ל${v.date}.` },
  },
  request_cleaner_unavailable: {
    en: { title: 'Request cancelled', body: (v) => `${v.name} is no longer free on ${v.date}.` },
    he: { title: 'הבקשה בוטלה', body: (v) => `${v.name} כבר לא זמין/ה ב${v.date}.` },
  },
  booking_cancelled_by_cleaner: {
    en: { title: 'Clean cancelled', body: (v) => `${v.name} cancelled your clean on ${v.date}.` },
    he: { title: 'הניקיון בוטל', body: (v) => `${v.name} ביטל/ה את הניקיון ב${v.date}.` },
  },
  booking_cancelled_by_host: {
    en: { title: 'Clean cancelled', body: (v) => `${v.name} cancelled the clean on ${v.date}.` },
    he: { title: 'הניקיון בוטל', body: (v) => `${v.name} ביטל/ה את הניקיון ב${v.date}.` },
  },
  availability_changed: {
    en: { title: 'Times changed', body: (v) => `${v.name} changed their times on ${v.date}. Is your request still relevant?` },
    he: { title: 'השעות השתנו', body: (v) => `השעות של ${v.name} ב${v.date} השתנו. הבקשה עדיין רלוונטית?` },
  },
  chat_message: {
    en: { title: 'New message', body: (v) => `${v.name} sent you a message.` },
    he: { title: 'הודעה חדשה', body: (v) => `${v.name} שלח/ה לך הודעה.` },
  },
  request_expiring: {
    en: { title: 'Request closes soon', body: (v) => `Answer ${v.name}’s request for ${v.date} before it closes.` },
    he: { title: 'הבקשה עומדת להיסגר', body: (v) => `כדאי להשיב לבקשה של ${v.name} ל${v.date} לפני שתיסגר.` },
  },
  clean_tomorrow: {
    en: { title: 'Clean tomorrow', body: (v) => `Your clean with ${v.name} is tomorrow at ${v.time}.` },
    he: { title: 'ניקיון מחר', body: (v) => `הניקיון עם ${v.name} מחר בשעה ${v.time}.` },
  },
  cleaner_available: {
    en: {
      title: 'A cleaner is free',
      body: (v) => (v.more > 0 ? `Someone is now free on ${v.date} and ${v.more} more of your days.` : `Someone is now free on ${v.date}.`),
    },
    he: {
      title: 'התפנה זמן',
      body: (v) => (v.more > 0 ? `יש עכשיו זמינות ב${v.date} ובעוד ${v.more} מהימים שלכם.` : `יש עכשיו זמינות ב${v.date}.`),
    },
  },
  account_approved: {
    en: { title: 'You’re approved', body: () => 'Welcome to Cindy.' },
    he: { title: 'החשבון אושר', body: () => 'ברוכים הבאים ל-Cindy.' },
  },
  account_rejected: {
    en: { title: 'About your account', body: () => 'There’s an update about your account.' },
    he: { title: 'לגבי החשבון', body: () => 'יש עדכון לגבי החשבון שלכם.' },
  },
  area_opened: {
    en: { title: 'Cindy is open near you', body: (v) => `Cindy is now open in ${v.place}.` },
    he: { title: 'Cindy הגיעה לאזור', body: (v) => `Cindy פתוחה עכשיו ב${v.place}.` },
  },
}

// Several of the same kind at once become one message.
function combined(kind: string, count: number, lang: Lang): { title: string; body: string } {
  const bodies: Record<string, Record<Lang, string>> = {
    request_declined: { en: `${count} requests were declined.`, he: `${count} בקשות נדחו.` },
    request_expired: { en: `${count} requests got no answer.`, he: `${count} בקשות נסגרו ללא תשובה.` },
    request_cleaner_unavailable: { en: `${count} requests were cancelled.`, he: `${count} בקשות בוטלו.` },
    availability_changed: { en: `Times changed on ${count} requests.`, he: `השעות השתנו ב-${count} בקשות.` },
    request_expiring: { en: `${count} requests close soon.`, he: `${count} בקשות עומדות להיסגר.` },
    clean_tomorrow: { en: `You have ${count} cleans tomorrow.`, he: `יש ${count} ניקיונות מחר.` },
  }
  return {
    title: TEXT[kind]?.[lang].title ?? 'Cindy',
    body: bodies[kind]?.[lang] ?? (lang === 'he' ? `${count} עדכונים חדשים.` : `${count} new updates.`),
  }
}

const insideApp = (path: string | null | undefined): string | null =>
  path && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') ? path : null

// Where tapping opens. Pages keep their own sign-in and ownership checks.
export function destinationFor(entry: MessageEntry, role: PushRole): string {
  const home = role === 'host' ? '/home' : '/cleaner/dashboard'
  const booking = entry.booking_id ? encodeURIComponent(entry.booking_id) : null
  switch (entry.kind) {
    case 'request_received':
    case 'request_expiring':
    case 'host_kept_request':
      return entry.actor_id ? `/cleaner/requests?host=${encodeURIComponent(entry.actor_id)}` : '/cleaner/requests'
    case 'request_accepted':
    case 'request_declined':
    case 'request_expired':
    case 'request_cleaner_unavailable':
    case 'availability_changed':
      return booking ? `/bookings?booking=${booking}` : '/bookings'
    case 'clean_tomorrow': {
      const base = role === 'host' ? '/bookings' : '/cleaner/dashboard'
      return booking ? `${base}?booking=${booking}` : base
    }
    default:
      return insideApp(entry.href) ?? home
  }
}

// The name as it may show on a lock screen: the first name only.
const firstName = (value: unknown, lang: Lang): string => {
  const name = String(value ?? '').trim().split(/\s+/)[0] ?? ''
  return name ? isolateName(name, lang) : lang === 'he' ? 'מישהו' : 'Someone'
}

export function buildMessage(entries: MessageEntry[], role: PushRole, lang: Lang, origin: string): PushMessage | null {
  const first = entries[0]
  const words = first ? TEXT[first.kind]?.[lang] : undefined
  if (!first || !words) return null

  if (entries.length > 1) {
    const list =
      first.kind === 'cleaner_available' || first.kind === 'area_opened'
        ? destinationFor(first, role)
        : role === 'host' ? '/bookings' : first.kind === 'clean_tomorrow' ? '/cleaner/dashboard' : '/cleaner/requests'
    return { ...combined(first.kind, entries.length, lang), url: origin + list, tag: first.kind, lang }
  }

  const data = first.data ?? {}
  const values: Values = {
    name: firstName(data.name, lang),
    date: typeof data.date === 'string' && data.date ? shortDateLabel(data.date, lang) : '',
    time: String(data.time ?? ''),
    place: String((lang === 'he' ? data.place_he : data.place_en) ?? data.place_he ?? data.place_en ?? ''),
    more: Number(data.more ?? 0),
  }
  // pn = the bell entry, so opening the message marks it read (see components/push/PushOpened).
  const path = destinationFor(first, role)
  const url = `${origin}${path}${path.includes('?') ? '&' : '?'}pn=${encodeURIComponent(first.id)}`
  const tag = first.kind === 'chat_message' ? `chat:${String(data.conversation ?? '')}` : `${first.kind}:${first.booking_id ?? first.id}`
  return { title: words.title, body: words.body(values), url, tag, lang }
}
