'use client'
import Link from 'next/link'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { BellIcon } from './BellIcon'
import { CleanerCard } from './CleanerCard'
import { bookedHours, type DayModel, type HostBooking, type RebookInfo } from '@/lib/hostCalendar'
import { shortName } from '@/lib/chatFormat'
import { addDays } from '@/lib/dateMath'
import { isArmed, WATCH_HORIZON_DAYS, type DayWatch } from '@/lib/dayWatches'
import type { CleanerResult } from '@/lib/types/cleaner'
import { isolateName } from '@/lib/bidi'

type Props = {
  // One day normally; the frame's days (switchable) in flexible-days mode.
  days: string[]
  active: string
  model: DayModel
  todayStr: string
  hasLocation: boolean
  locationError: boolean
  areaClosed?: boolean
  location: string
  cleanersById: Map<string, CleanerResult>
  // Set in flexible-days mode: every request sent from here joins this frame, so
  // the first acceptance cancels the rest.
  frameId?: string
  // Set when re-requesting a cancelled clean: details are carried over on its day.
  rebook?: RebookInfo
  // "Notify me" for this day. Missing = the feature isn't available.
  alerts?: {
    watch?: DayWatch
    busy: boolean
    failed: boolean
    onNotify: () => void
    onStop: () => void
    onRemove: () => void
  }
  onPick: (day: string) => void
  onClose: () => void
  onRequestSent: () => void
}

// The host's view of one day: what's booked, which requests are out, and who is
// free to ask — the host-side twin of the cleaner's day panel.
export function DaySheet({ days, active, model, todayStr, hasLocation, locationError, areaClosed, location, cleanersById, frameId, rebook, alerts, onPick, onClose, onRequestSent }: Props) {
  const { t, lang } = useLanguage()
  const locale = lang === 'he' ? 'he-IL' : 'en-GB'
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(d + 'T12:00:00').toLocaleDateString(locale, opts)
  const past = active < todayStr
  const rebooking = rebook && rebook.date === active ? rebook : undefined
  // The cleaner who cancelled isn't offered again for the day they cancelled.
  const freeList = rebooking ? model.free.filter((e) => e.id !== rebooking.cleanerId) : model.free
  // Notifications need an address to match against, and are pointless once a clean is booked.
  const suitable = !!alerts && !past && hasLocation && !locationError && model.booked.length === 0
  const farAhead = active > addDays(todayStr, WATCH_HORIZON_DAYS)
  const canAlert = suitable && !farAhead
  const watch = alerts?.watch
  const armed = !!watch && isArmed(watch)
  // Offered only when there is nobody to ask and no alert is already waiting.
  const offerNotify = canAlert && !armed && (areaClosed || freeList.length === 0)
  // Part of a set of flexible days (saved, or being picked now).
  const flex = !!watch?.group || days.length > 1

  const chatIcon = (
    <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h8M8 14h5m-9 6 3.5-3.5H18a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v14z" />
    </svg>
  )

  const bookedCard = (b: HostBooking) => {
    const name = shortName(b.cleanerName)
    return (
      <div key={b.id} className="relative bg-green-50 rounded-xl px-4 py-3 pe-14">
        <Link
          href={`/chat/${b.cleanerId}`}
          aria-label={t('browse.sheetChat', { name })}
          title={t('browse.sheetChat', { name })}
          className="absolute top-2.5 end-2.5 w-10 h-10 rounded-xl text-green-800 hover:bg-white flex items-center justify-center"
        >
          {chatIcon}
        </Link>
        <p className="text-lg font-semibold text-green-800">
          {b.slotStart && b.slotEnd
            ? `${b.slotStart.slice(0, 5)}–${b.slotEnd.slice(0, 5)}`
            : `${b.start} · ${t('browse.sheetAbout', { n: b.durationHours })}`}
        </p>
        <p className="text-base text-green-800">
          {t('browse.sheetWith')}{' '}
          <Link href={`/cleaners/${b.cleanerId}`} className="font-semibold underline underline-offset-2 hover:text-green-600">
            <bdi>{name}</bdi>
          </Link>
        </p>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-label={fmt(active, { weekday: 'long', day: 'numeric', month: 'long' })}
        className="relative bg-white w-full sm:max-w-md sm:mx-4 sm:rounded-3xl rounded-t-3xl shadow-2xl max-h-[85vh] flex flex-col pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 ps-5 pe-3 py-3 border-b border-gray-200">
          <h2 className="text-xl font-bold text-gray-900">{fmt(active, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          <button onClick={onClose} aria-label={t('bookingRequestForm.cancel')} className="w-11 h-11 shrink-0 rounded-xl text-xl text-gray-700 hover:bg-gray-100 leading-none">
            ✕
          </button>
        </div>

        {days.length > 1 && (
          <div className="flex flex-wrap gap-2 px-5 pt-3">
            {days.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onPick(d)}
                className={`rounded-lg border px-3 py-1.5 text-sm font-bold transition-colors ${
                  d === active ? 'border-blue-600 bg-blue-600 text-white' : 'border-field bg-white text-gray-900 hover:bg-gray-100'
                }`}
              >
                {fmt(d, { weekday: 'short', day: 'numeric', month: 'short' })}
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {rebooking && (
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {t('browse.rebookBanner', { name: isolateName(shortName(rebooking.cleanerName), lang === 'he' ? 'he' : 'en') })}
            </p>
          )}

          {past && model.booked.length === 0 && model.requested.length === 0 && model.closed.length === 0 && (
            <p className="text-center text-gray-500 py-4">{t('browse.sheetPast')}</p>
          )}

          {model.booked.length > 0 && (
            <section>
              <h3 className="text-[15px] font-bold text-gray-900 mb-1.5">{t('browse.sheetBooked')}</h3>
              <div className="space-y-2">{model.booked.map(bookedCard)}</div>
            </section>
          )}

          {model.requested.length > 0 && (
            <section>
              <h3 className="text-[15px] font-bold text-gray-900 mb-1.5">{t('browse.sheetRequests')}</h3>
              <ul className="border-y border-gray-200 divide-y divide-gray-200">
                {model.requested.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 py-2.5 text-[15px]">
                    <span className="min-w-0 truncate">
                      <Link href={`/cleaners/${b.cleanerId}`} className="font-semibold text-gray-900 underline underline-offset-4">
                        <bdi>{shortName(b.cleanerName)}</bdi>
                      </Link>{' '}
                      · {b.start}
                      {b.groupId && <span className="ms-1.5 text-xs text-blue-700">· {t('browse.sheetFlexible')}</span>}
                    </span>
                    <span className="shrink-0 font-bold text-amber-700">{t('browse.sheetPending')}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {model.closed.length > 0 && (
            <section>
              <h3 className="text-[15px] font-bold text-gray-900 mb-1.5">{t('browse.sheetClosed')}</h3>
              <ul className="border-y border-gray-200 divide-y divide-gray-200">
                {model.closed.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 py-2.5 text-sm text-gray-500">
                    <span className="truncate"><bdi>{shortName(b.cleanerName)}</bdi> · {b.start}</span>
                    <span className="shrink-0 text-end">{b.closedReason ? t(`browse.closed_${b.closedReason}`) : t('browse.sheetCancelled')}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!past && (
            <section>
              <h3 className="text-[15px] font-bold text-gray-900 mb-1.5">
                {t('browse.sheetFree')}
                {hasLocation && !locationError && freeList.length > 0 && <span className="ms-1.5 text-gray-500 font-normal">({freeList.length})</span>}
              </h3>
              {areaClosed ? (
                <p className="text-sm text-gray-500">{t('browse.sheetAreaClosed')}</p>
              ) : locationError ? (
                <p className="text-sm text-amber-700 bg-amber-50 rounded-xl px-3 py-2">
                  {t('browse.locationNotFound')}{' '}
                  <Link href="/profile" className="font-semibold text-blue-600 hover:underline">{t('browse.goToProfile')}</Link>
                </p>
              ) : !hasLocation ? (
                <p className="text-sm text-gray-600">
                  {t('browse.enterLocation')}{' '}
                  <Link href="/profile" className="font-semibold text-blue-600 hover:underline">{t('browse.goToProfile')}</Link>
                </p>
              ) : freeList.length === 0 ? (
                <p className="text-sm text-gray-500">{t('browse.sheetNoFree')}</p>
              ) : (
                <div className="border-t border-gray-200 divide-y divide-gray-200">
                  {freeList.map((entry) => {
                    const cleaner = cleanersById.get(entry.id)
                    if (!cleaner) return null
                    return (
                      <div key={entry.id} className="py-4 last:pb-1">
                        <CleanerCard
                          cleaner={{ ...cleaner, availability: entry.slots }}
                          date={active}
                          location={rebooking?.address ?? location}
                          duration={rebooking?.duration}
                          prefill={rebooking?.prefill}
                          cleanGroupId={frameId}
                          onModalClosed={onRequestSent}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          {suitable && farAhead && <p className="text-sm text-gray-500">{t('browse.notifyTooFar')}</p>}

          {canAlert && (offerNotify || armed || watch?.group) && (
            <section className="space-y-2">
              {armed && (
                <div className="rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-900">
                  <p className="flex items-start gap-2">
                    <BellIcon className="mt-0.5 w-4 h-4 shrink-0" />
                    <span>{t(areaClosed ? 'browse.notifyOnClosed' : watch?.group ? 'browse.notifyOnFlex' : 'browse.notifyOn')}</span>
                  </p>
                  <button type="button" disabled={alerts?.busy} onClick={alerts?.onStop} className="mt-1 font-semibold underline disabled:opacity-50">
                    {t('browse.notifyStop')}
                  </button>
                </div>
              )}
              {offerNotify && (
                <button
                  type="button"
                  disabled={alerts?.busy}
                  onClick={alerts?.onNotify}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-[15px] font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <BellIcon className="w-4 h-4 shrink-0" />
                  {t(flex ? 'browse.notifyButtonFlex' : 'browse.notifyButton')}
                </button>
              )}
              {watch?.group && (
                <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                  <span>{t('browse.savedDays')}</span>
                  <button type="button" disabled={alerts?.busy} onClick={alerts?.onRemove} className="font-semibold text-gray-600 underline disabled:opacity-50">
                    {t('browse.savedRemove')}
                  </button>
                </p>
              )}
              {alerts?.failed && <p role="alert" className="text-sm text-red-600">{t('browse.watchError')}</p>}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
