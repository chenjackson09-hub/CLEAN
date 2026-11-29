// The "Cindy Verified" mark. It means ONE thing: a person on the Cindy team checked this
// person and verified them by hand. It is never shown for "approved" or "profile complete".
// i18n-agnostic (a plain `lang` prop) because it appears on both sides of the app.
const LABEL = { en: 'Cindy Verified', he: 'מאומת Cindy' } as const

export function CindyVerifiedBadge({ lang = 'en', size = 'md' }: { lang?: 'en' | 'he'; size?: 'sm' | 'md' }) {
  return (
    <span
      className={`inline-flex items-center gap-1 font-bold text-green-800 whitespace-nowrap ${
        size === 'sm' ? 'text-xs' : 'text-[13.5px]'
      }`}
      title={LABEL[lang]}
    >
      <svg viewBox="0 0 24 24" className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'} fill="none" stroke="currentColor" strokeWidth={2.8} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
      {LABEL[lang]}
    </span>
  )
}
