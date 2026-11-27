'use client'
import { useLanguage } from '@/lib/i18n/LanguageContext'

// A failed load says so — it must never look like an empty calendar.
export default function AdminAvailabilityError({ reset }: { error: Error; reset: () => void }) {
  const { t } = useLanguage()
  return (
    <div className="px-4 py-6 sm:px-6">
      <div role="alert" className="rounded-2xl bg-white p-10 text-center shadow-sm">
        <p className="text-gray-700">{t('adminAvailability.loadError')}</p>
        <button type="button" onClick={reset} className="mt-4 rounded-lg bg-[#75C9C8] px-4 py-2 text-sm font-semibold text-white hover:brightness-95">
          {t('adminAvailability.retry')}
        </button>
      </div>
    </div>
  )
}
