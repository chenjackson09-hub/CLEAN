'use client'
import { useState } from 'react'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { israelToday } from '@/lib/adminAvailability'
import { UserAvailabilityPanel } from './UserAvailabilityPanel'

// Opens one person's availability on top of an admin list, so the admin stays where they were.
export function ViewAvailabilityButton({ userId }: { userId: string }) {
  const { t } = useLanguage()
  // Set on click only, so the server and the browser never disagree about "today".
  const [today, setToday] = useState<string | null>(null)
  return (
    <>
      <button
        type="button"
        onClick={() => setToday(israelToday())}
        className="self-start rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-[#2f7675] ring-1 ring-[#75C9C8] hover:bg-[#F7F4EA]"
      >
        {t('adminAvailability.viewAvailability')}
      </button>
      {today && <UserAvailabilityPanel userId={userId} initialMonth={today.slice(0, 7)} today={today} onClose={() => setToday(null)} />}
    </>
  )
}
