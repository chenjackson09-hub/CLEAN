'use client'
import ReviewsList, { type ReviewItem } from '@/components/HostProfileReviews'
import { experienceLabel } from '@/lib/onboarding/options'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { BookingRequestForm } from './BookingRequestForm'
import { AvatarLightbox } from './AvatarLightbox'
import { GalleryLightbox } from './GalleryLightbox'
import { GALLERY_ENABLED } from '@/lib/features'
import { CindyVerifiedBadge } from '@/components/CindyVerifiedBadge'
import { lookingForLabels } from '@/lib/matchPreferences'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { languageName } from '@/lib/onboarding/options'
import { formatHours } from '@/lib/hours'
import type { CleanerResult } from '@/lib/types/cleaner'

type WeeklySlot = { day_of_week: number; start_time: string; end_time: string }
type DateSlot = { date: string; start_time: string; end_time: string }

function IconPin({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  )
}

export function CleanerProfile({ cleaner, gallery = [], weeklyAvailability = [], dateAvailability = [], presetDate, presetAddress, presetDuration, presetAvailFrom, presetAvailTo, cleanGroupId, bookingDisabled = false, completionPct, missingSummary, editHref, reviews = [] }: {
  cleaner: CleanerResult
  gallery?: string[]
  weeklyAvailability?: WeeklySlot[]
  dateAvailability?: DateSlot[]
  presetDate?: string
  presetAddress?: string
  presetDuration?: number
  presetAvailFrom?: string
  presetAvailTo?: string
  // "Add a clean" (migration 0031) — carried through from the browse "View
  // Profile" link's query params when reached mid-flow. See BookingRequestForm.
  cleanGroupId?: string
  // Preview override — the cleaner's own preview reuses this exact shell, but
  // shows no booking section at all (a cleaner booking themselves makes no
  // sense — see showBooking below). The customer page never sets this, so its
  // behavior is unchanged. (Avatar + gallery zoom is the default for both.)
  bookingDisabled?: boolean
  // Profile-completeness bar + edit pencil, mirroring the cleaner's own
  // editable profile view (ProfileView.tsx). Only the preview page passes
  // these (computed server-side from the cleaner's own data) — the real
  // customer-facing page never does, so customers never see "still missing"
  // or an edit affordance on someone else's profile.
  completionPct?: number
  missingSummary?: string
  editHref?: string
  // Short written reviews hosts have left after a completed clean (First L. + text).
  reviews?: ReviewItem[]
}) {
  const { t, lang } = useLanguage()
  const router = useRouter()
  const initial = cleaner.full_name.charAt(0).toUpperCase()
  const age = cleaner.age ?? null
  const [bioOpen, setBioOpen] = useState(false)

  // Availability badges shown next to the "Book {name}" header — the cleaner's
  // slots for the date the customer came from (presetDate), mirroring the slot
  // badges on the browse CleanerCard. Union of the recurring weekly slots for
  // that weekday and any specific-date slots, de-duped and sorted by start.
  const bookingDaySlots = presetDate
    ? [
        ...weeklyAvailability.filter(s => s.day_of_week === new Date(presetDate + 'T12:00:00').getDay()),
        ...dateAvailability.filter(s => s.date === presetDate),
      ]
    : []
  const availabilityBadges = Array.from(
    new Map(
      bookingDaySlots.map(s => [
        `${s.start_time}-${s.end_time}`,
        { start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5) },
      ])
    ).values()
  ).sort((a, b) => a.start.localeCompare(b.start))

  // A booking can only be requested when the customer arrived from a dated
  // browse search — the "View profile" link carries the searched `date` (and the
  // duration/availability window the booking form needs). Landing on the profile
  // without that context (a direct/shared link) shows a prompt to search rather
  // than the form. The cleaner's own preview (`bookingDisabled`) skips the whole
  // booking section — there's no context in which a cleaner should book themselves.
  const showBooking = !bookingDisabled && presetDate != null

  // "Read more" only appears when the bio is long enough to be cut off.
  const longBio = (cleaner.bio ?? '').length > 150 || (cleaner.bio ?? '').split('\n').length > 3

  // "3–6 h", "3+ h" (no upper limit), "up to 6 h" — or nothing when neither is set.
  const fh = (n: number) => formatHours(Number(n), lang === 'he' ? 'he' : 'en')
  const jobDuration =
    cleaner.min_hours != null && cleaner.max_hours != null
      ? `${fh(cleaner.min_hours)} – ${fh(cleaner.max_hours)}`
      : cleaner.min_hours != null
        ? `${fh(cleaner.min_hours)}+`
        : cleaner.max_hours != null
          ? `${t('cleanerProfile.upTo')} ${fh(cleaner.max_hours)}`
          : null

  const lookingFor = lookingForLabels(cleaner.match_preferences, cleaner.match_preference_other, {
    recurring: t('cleanerProfile.matchRecurring'),
    occasional: t('cleanerProfile.matchOccasional'),
    other: t('cleanerProfile.matchOther'),
  })

  // The rows of "Preferences & details" — only those the cleaner has filled in.
  const details: { key: string; label: string; value: string }[] = []
  if (lookingFor.length > 0) details.push({ key: 'looking', label: t('cleanerProfile.lookingFor'), value: lookingFor.join(' · ') })
  if (cleaner.has_car && cleaner.gas_return_enabled) {
    details.push({
      key: 'travel', label: t('cleanerProfile.travel'),
      value: `₪${Number(cleaner.gas_return_rate ?? 1).toFixed(2).replace(/\.00$/, '')} / ${t('cleanerProfile.km')}`,
    })
  }
  // Experience and languages live in the "at a glance" block above, not in this list.
  const experience =
    experienceLabel(cleaner.experience_range, lang === 'he' ? 'he' : 'en') ??
    (cleaner.years_experience != null && cleaner.years_experience > 0
      ? `${cleaner.years_experience} ${cleaner.years_experience !== 1 ? t('cleanerProfile.years') : t('cleanerProfile.year')}`
      : null)
  if (cleaner.distance_km > 0) {
    details.push({ key: 'dist', label: t('cleanerProfile.distance'), value: `${cleaner.distance_km.toFixed(1)} ${t('cleanerProfile.km')}` })
  }

  const services =
    cleaner.cleaning_categories && cleaner.cleaning_categories.length > 0
      ? cleaner.cleaning_categories.map(cat => (cat === 'Other' ? cleaner.cleaning_category_other || cat : cat))
      : cleaner.service_types.map(type => t(`common.${type}`))

  const rated = cleaner.rating_avg != null && (cleaner.rating_count ?? 0) > 0
  const statCount = [true, experience, jobDuration].filter(Boolean).length

  return (
    <div className="-mx-3 sm:-mx-8 -mt-2 min-h-screen bg-white">
      <div className="mx-auto max-w-2xl px-5 py-3 space-y-5">

        {/* Top bar: back, and (preview only) edit. */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? router.back() : router.push('/browse'))}
            aria-label={t('cleanerProfile.back')}
            className="w-10 h-10 -ms-2.5 flex items-center justify-center rounded-xl text-gray-900 hover:bg-gray-100 transition-colors rtl:rotate-180"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          {editHref && (
            <button
              type="button"
              onClick={() => router.push(editHref)}
              aria-label={t('cleanerProfile.edit')}
              className="w-10 h-10 -me-2.5 flex items-center justify-center rounded-xl text-gray-900 hover:bg-gray-100 transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
            </button>
          )}
        </div>

        {completionPct != null && completionPct < 100 && (
          <button type="button" onClick={() => editHref && router.push(editHref)} className="w-full text-start rounded-xl bg-gray-100 p-3">
            <div className="flex items-center gap-2.5">
              <div className="flex-1 h-1.5 rounded-full bg-gray-200 overflow-hidden">
                <div className="h-full rounded-full bg-emerald-600" style={{ width: `${completionPct}%` }} />
              </div>
              <span className="text-sm font-semibold text-gray-600">{completionPct}%</span>
            </div>
            {missingSummary && <p className="text-sm text-gray-500 mt-1.5">{missingSummary}</p>}
          </button>
        )}

        {/* Header: photo, name, area, rating — and the hourly rate. */}
        <div className="flex items-center gap-4">
          {cleaner.avatar_url ? (
            <AvatarLightbox src={cleaner.avatar_url} name={cleaner.full_name} size="xl" />
          ) : (
            <div className="w-24 h-24 rounded-full bg-gray-100 flex items-center justify-center text-gray-700 font-semibold text-4xl shrink-0">
              {initial}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-bold text-gray-900 leading-tight">
              {cleaner.full_name}
              {age !== null ? `, ${age}` : ''}
            </h1>
            {cleaner.area && (
              <p className="mt-1 flex items-center gap-1.5 text-[15px] text-gray-500">
                <IconPin className="w-4 h-4 shrink-0" />
                <span className="truncate">{lang === 'he' ? cleaner.area : cleaner.area_en ?? cleaner.area}</span>
              </p>
            )}
            {cleaner.cindy_verified && (
              <p className="mt-1.5"><CindyVerifiedBadge lang={lang === 'he' ? 'he' : 'en'} /></p>
            )}
            {rated && (
              <p className="mt-1 flex items-center gap-1.5">
                <svg viewBox="0 0 20 20" className="w-[17px] h-[17px] text-amber-500 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
                  <path d="M9.05 2.93a1 1 0 011.9 0l1.29 3.96a1 1 0 00.95.69h4.16a1 1 0 01.59 1.81l-3.37 2.45a1 1 0 00-.36 1.12l1.29 3.96a1 1 0 01-1.54 1.12l-3.37-2.45a1 1 0 00-1.18 0l-3.37 2.45a1 1 0 01-1.54-1.12l1.29-3.96a1 1 0 00-.36-1.12L2.36 9.39a1 1 0 01.59-1.81h4.16a1 1 0 00.95-.69l1.29-3.96z" />
                </svg>
                <span className="text-[16.5px] font-bold text-gray-900">{Number(cleaner.rating_avg).toFixed(1)}</span>
                <span className="text-[14.5px] text-gray-500">
                  · {cleaner.rating_count === 1 ? t('common.cleanRated') : t('common.cleansRated', { n: String(cleaner.rating_count ?? 0) })}
                </span>
              </p>
            )}
          </div>
          <div className="text-end shrink-0">
            <p className="text-[28px] font-bold leading-none text-gray-900">₪{cleaner.hourly_rate}</p>
            <p className="text-[13px] mt-1 text-gray-500">{t('common.perHour')}</p>
          </div>
        </div>

        {/* At a glance: one row of equal figures (cleans, experience, job length), then languages. */}
        <div>
          <div className={`grid border-y border-gray-200 divide-x rtl:divide-x-reverse divide-gray-200 ${statCount === 3 ? 'grid-cols-3' : statCount === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <div className="px-1 py-3.5 text-center">
              <p className="text-lg font-bold text-gray-900">{cleaner.cleans_completed ?? 0}</p>
              <p className="text-[13px] text-gray-500">{t('cleanerProfile.completedCleans')}</p>
            </div>
            {experience && (
              <div className="px-1 py-3.5 text-center">
                <p className="text-lg font-bold text-gray-900">{experience}</p>
                <p className="text-[13px] text-gray-500">{t('cleanerProfile.experience')}</p>
              </div>
            )}
            {jobDuration && (
              <div className="px-1 py-3.5 text-center">
                <p className="text-lg font-bold text-gray-900">{jobDuration}</p>
                <p className="text-[13px] text-gray-500">{t('cleanerProfile.jobDuration')}</p>
              </div>
            )}
          </div>
          {cleaner.languages.length > 0 && (
            <div className="flex items-start justify-between gap-4 border-b border-gray-200 py-3 text-[15.5px]">
              <span className="text-gray-500 shrink-0">{t('cleanerProfile.languages')}</span>
              <span className="text-end font-semibold text-gray-900">
                {cleaner.languages.map((l, i) => (
                  <span key={l}>
                    {i > 0 && ', '}
                    <span>{languageName(l, lang === 'he' ? 'he' : 'en')}</span>
                  </span>
                ))}
              </span>
            </div>
          )}
        </div>

        {cleaner.bio && (
          <section>
            <h2 className="text-lg font-bold text-gray-900 mb-2">{t('cleanerProfile.aboutMe')}</h2>
            <p className={`text-gray-700 leading-relaxed whitespace-pre-line ${longBio && !bioOpen ? 'line-clamp-4' : ''}`}>{cleaner.bio}</p>
            {longBio && (
              <button
                type="button"
                onClick={() => setBioOpen(o => !o)}
                aria-expanded={bioOpen}
                className="mt-2 text-sm font-semibold text-blue-700 hover:underline"
              >
                {bioOpen ? t('cleanerProfile.readLess') : t('cleanerProfile.readMore')}
              </button>
            )}
          </section>
        )}

        {services.length > 0 && (
          <section className="border-t border-gray-200 pt-5">
            <h2 className="text-lg font-bold text-gray-900 mb-2.5">{t('cleanerProfile.cleaningServices')}</h2>
            <div className="flex flex-wrap gap-2">
              {services.map(label => (
                <span key={label} className="rounded-md border border-gray-200 px-3 py-1 text-[14.5px] text-gray-900">{label}</span>
              ))}
            </div>
          </section>
        )}

        {details.length > 0 && (
          <section className="border-t border-gray-200 pt-5">
            <h2 className="text-lg font-bold text-gray-900 mb-2">{t('cleanerProfile.details')}</h2>
            <ul className="divide-y divide-gray-200">
              {details.map(d => (
                <li key={d.key} className="flex items-start justify-between gap-4 py-3 text-[15.5px]">
                  <span className="text-gray-500">{d.label}</span>
                  <span className="text-end font-semibold text-gray-900">{d.value}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {reviews.length > 0 && (
          <section className="border-t border-gray-200 pt-5">
            <h2 className="text-lg font-bold text-gray-900 mb-2.5">{t('cleanerProfile.reviews')}</h2>
            <ReviewsList reviews={reviews} seeAllLabel={t('cleanerProfile.seeAllReviews')} />
          </section>
        )}

        {/* Booking form — only when the customer arrived from a dated browse
            search. Otherwise a prompt to search, since booking needs that
            context. The cleaner's own preview shows neither — booking
            themselves makes no sense, so the whole section is skipped. */}
        {!bookingDisabled && (
          showBooking ? (
            <div id="book" className="border-t border-gray-200 pt-5 scroll-mt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                <h2 className="text-lg font-bold text-gray-900">
                  {t('cleanerProfile.book').replace('{name}', cleaner.full_name)}
                </h2>
                {availabilityBadges.length > 0 && (
                  <div className="flex flex-wrap justify-end gap-x-3">
                    {availabilityBadges.map((s, i) => (
                      <span key={i} className="text-[14.5px] font-bold text-blue-700 whitespace-nowrap">
                        {s.start} – {s.end}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <BookingRequestForm cleaner={cleaner} weeklyAvailability={weeklyAvailability} dateAvailability={dateAvailability} presetDate={presetDate} presetAddress={presetAddress} presetDuration={presetDuration} cleanGroupId={cleanGroupId} />
            </div>
          ) : (
            <div className="border-t border-gray-200 pt-5 text-center">
              <p className="text-base text-gray-700 mb-3">{t('cleanerProfile.bookPrompt')}</p>
              <button
                type="button"
                onClick={() => router.push('/browse')}
                className="inline-block bg-blue-600 hover:bg-blue-700 text-white px-5 py-3 rounded-xl text-[15px] font-bold transition-colors"
              >
                {t('cleanerProfile.bookCta')}
              </button>
            </div>
          )
        )}

        {/* Gallery — tap a thumbnail to zoom. Renders nothing when empty. */}
        {GALLERY_ENABLED && <GalleryLightbox photos={gallery} name={cleaner.full_name} />}

      </div>
    </div>
  )
}
