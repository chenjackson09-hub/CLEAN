'use client'
import { useEffect, useState } from 'react'
import { AddToCalendarButton } from '@/components/AddToCalendarButton'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import type { CalendarOffer } from '@/lib/calendarOffers'

// Asked once per clean on each device; remembered only in this browser.
const KEY = 'calendarAsked'

function readAsked(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

function remember(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...readAsked().filter((x) => x !== id), id].slice(-100)))
  } catch {
    // Storage is blocked: they may be asked again, which is harmless.
  }
}

// "Your clean is confirmed — add it to Google Calendar?" for the host.
export function CalendarPrompt({ offers }: { offers: CalendarOffer[] }) {
  const { t, lang } = useLanguage()
  // Null until the browser's memory has been read, so nothing flashes on load.
  const [asked, setAsked] = useState<string[] | null>(null)
  const [opened, setOpened] = useState(false)

  useEffect(() => setAsked(readAsked()), [])

  const offer = asked ? offers.find((o) => !asked.includes(o.id)) : undefined
  if (!offer) return null

  const language = lang === 'he' ? 'he' : 'en'
  const title = t('calendarAsk.title')
  const date = new Date(`${offer.scheduled_date}T12:00:00`).toLocaleDateString(language === 'he' ? 'he-IL' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

  function done() {
    const id = (offer as CalendarOffer).id
    remember(id)
    setOpened(false)
    setAsked((prev) => [...(prev ?? []), id])
  }

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/50 px-4">
      <div role="alertdialog" aria-label={title} className="w-full max-w-sm rounded-2xl bg-white p-5 text-center shadow-2xl">
        <p aria-hidden="true" className="text-3xl">📅</p>
        <h2 className="mt-1 text-lg font-bold text-gray-900">{title}</h2>
        <p className="mt-2 text-sm font-semibold text-gray-900">
          <bdi>{offer.cleanerName}</bdi> · {date} · {offer.scheduled_start.slice(0, 5)}
        </p>
        <p className="mt-1 text-sm text-gray-700">{t('calendarAsk.question')}</p>
        {/* The link stays on screen after the tap: removing it at once would stop it opening. */}
        <div className="mt-4 flex justify-center" onClick={() => { remember(offer.id); setOpened(true) }}>
          <AddToCalendarButton
            booking={offer}
            role="host"
            lang={language}
            withName={offer.cleanerName}
            hourlyRate={offer.hourlyRate}
            otherUserId={offer.cleanerId}
            fullWidth
          />
        </div>
        <button type="button" onClick={done} className="mt-3 w-full rounded-full px-4 py-2 text-sm font-semibold text-gray-500 hover:bg-gray-50">
          {opened ? t('calendarAsk.done') : t('calendarAsk.notNow')}
        </button>
      </div>
    </div>
  )
}
