// The kinds of push a person can switch on and off. Safe to use in the browser.

export type PushRole = 'host' | 'cleaner'
export type PushCategory = 'requests' | 'answers' | 'cancellations' | 'changes' | 'messages' | 'reminders'

export const PUSH_CATEGORIES: Record<PushRole, PushCategory[]> = {
  host: ['answers', 'cancellations', 'changes', 'messages', 'reminders'],
  cleaner: ['requests', 'cancellations', 'messages', 'reminders'],
}

const ALL: readonly string[] = ['requests', 'answers', 'cancellations', 'changes', 'messages', 'reminders']

// Whatever arrives from a browser or the database, reduced to known names.
export function knownCategories(values: unknown): PushCategory[] {
  if (!Array.isArray(values)) return []
  return Array.from(new Set(values.filter((v): v is PushCategory => ALL.includes(v as string))))
}

type Text = { title: string; hint: string }

export function categoryText(role: PushRole, category: PushCategory, lang: 'en' | 'he'): Text {
  const host = role === 'host'
  const text: Record<'en' | 'he', Record<PushCategory, Text>> = {
    en: {
      requests: { title: 'Booking requests', hint: 'New requests, and replies about changed times' },
      answers: { title: 'Answers to your requests', hint: 'Accepted, declined or not answered' },
      cancellations: { title: 'Cancellations', hint: host ? 'A clean is cancelled, or a request can no longer happen' : 'A confirmed clean is cancelled' },
      changes: { title: 'Changes to your requests', hint: 'A cleaner changes the times you asked for' },
      messages: { title: 'Messages', hint: 'New chat messages' },
      reminders: { title: 'Reminders', hint: host ? 'The evening before a clean' : 'The evening before a clean, and before a request closes' },
    },
    he: {
      requests: { title: 'בקשות ניקיון', hint: 'בקשות חדשות ותשובות על שינוי שעות' },
      answers: { title: 'תשובות לבקשות', hint: 'בקשה אושרה, נדחתה או לא נענתה' },
      cancellations: { title: 'ביטולים', hint: host ? 'ניקיון בוטל, או שבקשה כבר לא אפשרית' : 'ניקיון שנקבע בוטל' },
      changes: { title: 'שינויים בבקשות', hint: 'השעות של בקשה ששלחתם השתנו' },
      messages: { title: 'הודעות', hint: 'הודעות חדשות בצ׳אט' },
      reminders: { title: 'תזכורות', hint: host ? 'בערב שלפני ניקיון' : 'בערב שלפני ניקיון, ולפני שבקשה נסגרת' },
    },
  }
  return text[lang][category]
}
