'use client'
import { useLanguage } from './LanguageContext'

export function LanguageToggle() {
  const { lang, toggleLanguage } = useLanguage()

  return (
    <button
      type="button"
      onClick={toggleLanguage}
      className="text-[15px] font-semibold text-gray-900 rounded-xl px-2 py-2 hover:bg-gray-100 transition-colors"
    >
      {lang === 'en' ? 'עברית' : 'English'}
    </button>
  )
}
