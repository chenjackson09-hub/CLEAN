import { formatBookingDate } from '@/lib/chatFormat'
import type { NotificationKind } from '@/lib/notifications'
import { isolateName } from '@/lib/bidi'

export type NotificationData = Record<string, string | number | null | undefined>

type Lang = 'en' | 'he'

// One short sentence per kind. {name} is the other person (hosts see cleaners as
// "First L."), {date} a localized "17 June", {time} "HH:MM", {times} the new
// availability, {score} the star rating. Gender-neutral Hebrew on purpose.
const TEXT: Record<NotificationKind | 'chat_messages' | 'cleaner_available_more', Record<Lang, string>> = {
  request_received: { en: '{name} requested a clean on {date} at {time}', he: '{name} ביקש/ה ניקיון ב-{date} בשעה {time}' },
  request_accepted: { en: '{name} accepted your request for {date}', he: '{name} אישר/ה את הבקשה שלך ל-{date}' },
  request_declined: { en: '{name} declined your request for {date}', he: '{name} דחה/תה את הבקשה שלך ל-{date}' },
  request_expired: { en: '{name} didn’t respond to your request for {date}', he: '{name} לא הגיב/ה לבקשה שלך ל-{date}' },
  request_cancelled_by_host: { en: '{name} cancelled their request for {date}', he: '{name} ביטל/ה את הבקשה ל-{date}' },
  request_taken: { en: '{name}’s request for {date} was closed — they were matched with another cleaner', he: 'הבקשה של {name} ל-{date} נסגרה — המארח הותאם למנקה אחר/ת' },
  request_cleaner_unavailable: { en: '{name} is no longer available on {date} — your request was cancelled', he: '{name} כבר לא זמין/ה ב-{date} — הבקשה שלך בוטלה' },
  availability_changed: { en: '{name} changed their available times to {times} — is your request for {date} still relevant?', he: 'השעות של {name} השתנו ל-{times} — האם הבקשה שלך ל-{date} עדיין רלוונטית?' },
  host_kept_request: { en: '{name} confirmed their request for {date} is still relevant', he: '{name} אישר/ה שהבקשה ל-{date} עדיין רלוונטית' },
  booking_cancelled_by_host: { en: '{name} cancelled the cleaning scheduled for {date}{at}. Your availability for this time has been reopened.', he: '{name} ביטל/ה את הניקיון שנקבע ל-{date}{at}. הזמינות שלך לזמן הזה נפתחה מחדש.' },
  booking_cancelled_by_cleaner: { en: '{name} had to cancel your cleaning on {date}{at}. Tap to find another cleaner.', he: '{name} נאלץ/ה לבטל את הניקיון שלך ב-{date}{at}. הקישו כדי למצוא מנקה אחר/ת.' },
  clean_completed: { en: 'Your clean with {name} is complete — tap to rate', he: 'הניקיון עם {name} הושלם — הקישו כדי לדרג' },
  rating_received: { en: '{name} rated you {score}★', he: '{name} דירג/ה אותך {score}★' },
  request_expiring: { en: '{name}’s request for {date} is about to expire — answer it before it closes', he: 'הבקשה של {name} ל-{date} עומדת לפוג — כדאי להשיב לפני שהיא נסגרת' },
  clean_tomorrow: { en: 'Reminder: your clean with {name} is tomorrow at {time}', he: 'תזכורת: הניקיון שלך עם {name} מחר בשעה {time}' },
  chat_message: { en: '{name} sent you a message', he: '{name} שלח/ה לך הודעה' },
  chat_messages: { en: '{name} sent you {count} messages', he: '{name} שלח/ה לך {count} הודעות' },
  cleaner_available: { en: 'A cleaner is now free on {date} — tap to see who', he: 'יש עכשיו זמינות לניקיון ב-{date} — הקישו לצפייה' },
  cleaner_available_more: { en: 'A cleaner is now free on {date} and {more} more of your days — tap to see', he: 'יש עכשיו זמינות לניקיון ב-{date} ובעוד {more} מהימים שלכם — הקישו לצפייה' },
  choose_area: { en: 'Choose your area so we can show you the right matches nearby — tap to pick it', he: 'בחרו את האזור שלכם כדי שנוכל להציג לכם התאמות קרובות — הקישו לבחירה' },
  complete_host_profile: { en: 'We added new questions about your household and cleaning needs, so cleaners can get to know you — tap to fill them in', he: 'הוספנו שאלות חדשות על משק הבית והצרכים שלכם, כדי שמנקות ומנקים יכירו אתכם — הקישו כדי למלא' },
  cindy_verified: { en: 'You are now Cindy Verified ✓ — the badge now shows on your profile', he: 'קיבלת את תג Cindy Verified ✓ — התג מוצג עכשיו בפרופיל שלך' },
  area_opened: { en: 'Good news — Cindy is now open in {place}!', he: 'חדשות טובות — Cindy נפתחה עכשיו ב{place}!' },
  account_approved: { en: 'You’re approved — welcome to Cindy!', he: 'החשבון שלכם אושר — ברוכים הבאים ל-Cindy!' },
  account_rejected: { en: 'Your account wasn’t approved', he: 'החשבון שלכם לא אושר' },
}

export function describeNotification(kind: string, data: NotificationData, lang: Lang): string {
  const key =
    kind === 'chat_message' && Number(data.count) > 1 ? 'chat_messages'
    : kind === 'cleaner_available' && Number(data.more) > 0 ? 'cleaner_available_more'
    : kind
  const template = TEXT[key as keyof typeof TEXT]?.[lang]
  if (!template) return ''
  const date = typeof data.date === 'string' && data.date ? formatBookingDate(data.date, lang) : ''
  const values: Record<string, string> = {
    name: isolateName(String(data.name ?? (lang === 'he' ? 'מישהו' : 'Someone')), lang),
    date,
    time: String(data.time ?? ''),
    at: data.time ? (lang === 'he' ? ` בשעה ${data.time}` : ` at ${data.time}`) : '',
    times: String(data.times ?? ''),
    score: String(data.score ?? ''),
    count: String(data.count ?? ''),
    more: String(data.more ?? ''),
    place: String((lang === 'he' ? data.place_he : data.place_en) ?? data.place_he ?? data.place_en ?? ''),
  }
  return Object.entries(values).reduce((s, [k, v]) => s.split(`{${k}}`).join(v), template)
}

// "just now", "5m", "3h", "Yesterday", "12 Oct" — short, Facebook-style.
export function relativeTime(iso: string, now: Date, lang: Lang): string {
  const diff = now.getTime() - new Date(iso).getTime()
  const min = Math.floor(diff / 60000)
  if (min < 1) return lang === 'he' ? 'עכשיו' : 'just now'
  if (min < 60) return lang === 'he' ? `לפני ${min} דק׳` : `${min}m`
  const hr = Math.floor(min / 60)
  if (hr < 24) return lang === 'he' ? `לפני ${hr} שע׳` : `${hr}h`
  const days = Math.floor(hr / 24)
  if (days === 1) return lang === 'he' ? 'אתמול' : 'Yesterday'
  if (days < 7) return lang === 'he' ? `לפני ${days} ימים` : `${days}d`
  return new Date(iso).toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'short' })
}
