'use client'
import { experienceLabel } from '@/lib/onboarding/options'
import { useState } from 'react'
import Link from 'next/link'
import type { CleanerResult } from '@/lib/types/cleaner'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { StarRatingDisplay } from '@/components/StarRating'
import { CindyVerifiedBadge } from '@/components/CindyVerifiedBadge'
import { ScheduleCleanModal } from './ScheduleCleanModal'
import type { RequestPrefill } from '@/app/(customer)/cleaners/[id]/BookingRequestForm'

// "Sarah Cohen" → "Sarah C." — shorten the surname to its first initial for privacy.
function shortenName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/)
  if (parts.length < 2) return fullName
  const last = parts[parts.length - 1]
  return `${parts.slice(0, -1).join(' ')} ${last.charAt(0).toUpperCase()}.`
}

export function CleanerCard({ cleaner, date, location, cleanGroupId, duration, prefill, onModalClosed }: { cleaner: CleanerResult; date?: string; location?: string; cleanGroupId?: string; duration?: number; prefill?: RequestPrefill; onModalClosed?: () => void }) {
  const { t, lang } = useLanguage()
  const [scheduling, setScheduling] = useState(false)
  const initial = cleaner.full_name.charAt(0).toUpperCase()
  const displayName = shortenName(cleaner.full_name)
  // Available time slots for the date this card is shown under; each renders as
  // its own badge, e.g. "08:00–12:00".
  const availability = cleaner.availability ?? []
  // Carry the date this cleaner was matched under and the searched location into
  // the profile/booking flow so the customer doesn't re-enter either.
  const params = new URLSearchParams()
  if (date) params.set('date', date)
  if (location) params.set('location', location)
  if (cleanGroupId) params.set('cleanGroup', cleanGroupId)
  const qs = params.toString()
  const href = qs ? `/cleaners/${cleaner.id}?${qs}` : `/cleaners/${cleaner.id}`

  return (
    <div className="bg-white flex flex-col gap-4">
      {/* Top section — avatar and info. The card only appears in the narrow day sheet, so it
          has one layout at every screen size. */}
      <div className="flex gap-3.5">
      {/* Left column — profile picture */}
      <div className="shrink-0">
        {cleaner.avatar_url ? (
          <img src={cleaner.avatar_url} alt={cleaner.full_name} className="w-12 h-12 rounded-full object-cover" />
        ) : (
          <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center font-semibold text-gray-700 text-xl">
            {initial}
          </div>
        )}
      </div>

      {/* Middle column — cleaner info */}
      <div className="flex-1 min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 min-w-0">
          <p className="text-[17px] font-bold text-gray-900 truncate"><bdi>{displayName}</bdi></p>
          {availability.length > 0 && (
            <div className="flex flex-wrap justify-end gap-x-3">
              {availability.map((s, i) => (
                <span key={i} className="text-sm font-bold text-blue-700 whitespace-nowrap">
                  {s.start} – {s.end}
                </span>
              ))}
            </div>
          )}
        </div>
        <p className="text-sm text-gray-500">
          {cleaner.distance_km > 0 && <>{t('common.kmAway', { km: cleaner.distance_km.toFixed(1) })} · </>}
          {experienceLabel(cleaner.experience_range, lang === 'he' ? 'he' : 'en') ?? t('common.yearsExp', { years: cleaner.years_experience })}
        </p>
        {cleaner.rating_avg != null && (cleaner.rating_count ?? 0) > 0 && (
          <StarRatingDisplay value={cleaner.rating_avg} count={cleaner.rating_count} countText={cleaner.rating_count === 1 ? t('common.cleanRated') : t('common.cleansRated', { n: String(cleaner.rating_count) })} size="sm" />
        )}
        {(cleaner.area || cleaner.cindy_verified) && (
          <div className="flex flex-wrap items-center gap-x-3 text-sm text-gray-700">
            {cleaner.area && <span>{lang === 'he' ? cleaner.area : cleaner.area_en ?? cleaner.area}</span>}
            {cleaner.cindy_verified && <CindyVerifiedBadge size="sm" lang={lang === 'he' ? 'he' : 'en'} />}
          </div>
        )}
      </div>
      </div>

      {/* Buttons in their own row; the price sits on the end side, directly above View Profile */}
      <div className="flex items-end gap-2.5">
        <button
          type="button"
          onClick={() => setScheduling(true)}
          className="flex-1 block min-h-11 text-center bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-[15px] font-bold transition-colors whitespace-nowrap"
        >
          {t('cleanerCard.schedule')}
        </button>
        <div className="flex-1 flex flex-col items-end gap-1.5">
          <span className="font-bold text-xl text-gray-900 whitespace-nowrap">
            ₪{cleaner.hourly_rate}
            <span className="text-sm font-semibold text-gray-500">{t('common.perHour')}</span>
          </span>
          <Link
            href={href}
            className="w-full flex min-h-11 items-center justify-center border border-field bg-white text-gray-900 hover:bg-gray-100 px-4 py-2 rounded-xl text-[15px] font-bold transition-colors whitespace-nowrap"
          >
            {t('cleanerCard.viewProfile')}
          </Link>
        </div>
      </div>

      {scheduling && (
        <ScheduleCleanModal
          cleaner={cleaner}
          date={date}
          location={location}
          cleanGroupId={cleanGroupId}
          duration={duration}
          prefill={prefill}
          onClose={() => {
            setScheduling(false)
            // A request may have just been sent — let the page refresh what it shows.
            onModalClosed?.()
          }}
        />
      )}
    </div>
  )
}
