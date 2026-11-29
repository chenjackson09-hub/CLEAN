'use client'
import Link from 'next/link'
import { useLanguage } from '@/lib/i18n/LanguageContext'

// Shared post-logout screen for all three roles. `signOut` (app/(auth)/actions.ts)
// redirects here after clearing the session; it's a public route (see middleware).
export default function SignedOutPage() {
  const { t } = useLanguage()

  return (
    <div className="min-h-screen flex items-center justify-center px-7 bg-white">
      <div className="w-full max-w-sm flex flex-col items-center gap-5 text-center">
        <div className="w-16 h-16 rounded-full bg-green-50 flex items-center justify-center">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-8 h-8 text-green-800"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
          </svg>
        </div>

        <div>
          <h1 className="text-xl font-bold text-gray-900">{t('signedOut.title')}</h1>
          <p className="text-sm text-gray-500 mt-1">{t('signedOut.subtitle')}</p>
        </div>

        <Link
          href="/login"
          className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl py-3 transition-colors"
        >
          {t('signedOut.loginAgain')}
        </Link>
      </div>
    </div>
  )
}
