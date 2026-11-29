'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { formatHours } from '@/lib/hours'
import { displayNames, monthWeeks, shiftMonth, weekdayDays, type Block, type EntryState } from '@/lib/adminAvailability'
import { shortDateLabel } from '@/lib/dateLabels'
import { getPersonAvailability } from './actions'
import type { PersonAvailability } from './data'
import { BlockText, CHIP, PersonAvatar, RoleBadge, approvalKey, useDateText } from './parts'

const SHOWN_DATES = 4

type Props = {
  userId: string
  initialMonth: string
  today: string
  // The day the panel was opened from, outlined in the small calendar.
  selected?: string | null
  onClose: () => void
}

type ErrorKey = 'unauthorized' | 'not_found' | 'failed'
const ERROR_TEXT: Record<ErrorKey, string> = { unauthorized: 'unauthorized', not_found: 'notFound', failed: 'loadError' }

// One person's availability, read-only, in a panel over whatever the admin was looking at.
export function UserAvailabilityPanel({ userId, initialMonth, today, selected, onClose }: Props) {
  const { t } = useLanguage()
  const [month, setMonth] = useState(initialMonth)
  const [data, setData] = useState<PersonAvailability | null>(null)
  const [error, setError] = useState<ErrorKey | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    // A slower, older answer must never overwrite a newer one.
    let current = true
    setLoading(true)
    setError(null)
    getPersonAvailability(userId, month)
      .then((result) => {
        if (!current) return
        if ('error' in result) setError(result.error)
        else setData(result.data)
      })
      .catch(() => current && setError('failed'))
      .finally(() => current && setLoading(false))
    return () => {
      current = false
    }
  }, [userId, month, attempt])

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Never show one person's dates under another's name while loading.
  const shown = data && data.person.id === userId ? data : null

  return createPortal(
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/30" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('adminAvailability.panelTitle')}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto bg-white p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-gray-900">{t('adminAvailability.panelTitle')}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t('adminAvailability.close')} className="flex h-8 w-8 items-center justify-center rounded-full text-xl text-gray-500 hover:bg-gray-100">
            ✕
          </button>
        </div>

        {error ? (
          <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
            <p>{t(`adminAvailability.${ERROR_TEXT[error]}`)}</p>
            {error === 'failed' && (
              <button type="button" onClick={() => setAttempt((a) => a + 1)} className="mt-2 font-bold underline">
                {t('adminAvailability.retry')}
              </button>
            )}
          </div>
        ) : !shown ? (
          <p role="status" className="text-sm text-gray-500">{t('adminAvailability.loading')}</p>
        ) : (
          <PanelBody data={shown} month={month} today={today} selected={selected ?? null} loading={loading} onMonth={setMonth} />
        )}
      </div>
    </div>,
    document.body,
  )
}

function dayState(blocks: Block[]): EntryState | null {
  const has = (s: EntryState) => blocks.some((b) => b.state === s)
  if (has('free')) return 'free'
  if (has('booked')) return 'booked'
  if (has('confirmed')) return 'confirmed'
  if (has('requested')) return 'requested'
  return has('waiting') ? 'waiting' : null
}

function byDate(blocks: Block[]): [string, Block[]][] {
  const map = new Map<string, Block[]>()
  for (const b of blocks) map.set(b.date, [...(map.get(b.date) ?? []), b])
  return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]))
}

function PanelBody({
  data, month, today, selected, loading, onMonth,
}: {
  data: PersonAvailability
  month: string
  today: string
  selected: string | null
  loading: boolean
  onMonth: (month: string) => void
}) {
  const { t, lang, messages } = useLanguage()
  const dates = useDateText()
  const [all, setAll] = useState(false)
  const { person } = data
  const isCleaner = person.role === 'cleaner'
  const name = displayNames([person], lang, t('adminAvailability.noName')).get(person.id) as string
  const approval = approvalKey(person.approval)

  const monthDays = new Map(byDate(data.month === month ? data.monthBlocks : []))
  const upcoming = byDate(data.upcoming)
  const daysWith = (state: EntryState) => upcoming.filter(([, blocks]) => dayState(blocks) === state).length
  const statusText =
    data.status === 'upcoming'
      ? isCleaner
        ? [t('adminAvailability.hasUpcoming'), t('adminAvailability.freeDays', { n: daysWith('free') }), t('adminAvailability.bookedDays', { n: daysWith('booked') })].join(' · ')
        : [
            t('adminAvailability.waitingDays', { n: daysWith('requested') }),
            t('adminAvailability.confirmedDays', { n: daysWith('confirmed') }),
            daysWith('waiting') > 0 ? t('adminAvailability.lookingDays', { n: daysWith('waiting') }) : null,
          ].filter(Boolean).join(' · ')
      : data.status === 'noUpcoming'
        ? t('adminAvailability.statusNoUpcoming')
        : t(isCleaner ? 'adminAvailability.statusNone' : 'adminAvailability.statusNoRequests')

  return (
    <>
      <div className="flex items-center gap-3">
        <PersonAvatar person={person} name={name} size="lg" />
        <div className="min-w-0">
          <p className="truncate text-lg font-bold text-gray-900"><bdi>{person.name || name}</bdi></p>
          <p className="flex flex-wrap items-center gap-1.5">
            <RoleBadge role={person.role} />
            {approval && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-bold text-gray-600">{t(approval)}</span>}
          </p>
          <p className="text-xs text-gray-500">
            {[person.town?.[lang], person.joinedAt ? t('adminAvailability.joined', { date: dates.numeric(person.joinedAt) }) : null].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>

      {/* The public profile exists for approved cleaners only; hosts have no admin profile page. */}
      {isCleaner && person.approval === 'approved' && (
        <Link href={`/cleaners/${person.id}`} className="rounded-full bg-[#75C9C8] px-4 py-2 text-center text-sm font-bold text-white hover:brightness-95">
          {t('adminAvailability.viewProfile')}
        </Link>
      )}

      <p className="rounded-xl bg-[#F7F4EA] px-3 py-2 text-sm font-semibold text-gray-800">{statusText}</p>

      <div aria-busy={loading} className={loading ? 'opacity-50' : ''}>
        <div className="flex items-center justify-between pb-2">
          <button type="button" onClick={() => onMonth(shiftMonth(month, -1))} aria-label={t('adminAvailability.prevMonth')} className="h-8 w-8 rounded-full text-lg font-bold hover:bg-gray-100">‹</button>
          <h3 className="text-sm font-bold text-gray-900">{dates.month(month)}</h3>
          <button type="button" onClick={() => onMonth(shiftMonth(month, 1))} aria-label={t('adminAvailability.nextMonth')} className="h-8 w-8 rounded-full text-lg font-bold hover:bg-gray-100">›</button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-sm">
          {messages.calendar.dayNames.map((d, i) => (
            <span key={i} className="text-[11px] font-bold text-gray-400">{d}</span>
          ))}
          {monthWeeks(month).flat().map((date, i) => {
            if (!date) return <span key={`blank-${i}`} />
            const state = dayState(monthDays.get(date) ?? [])
            return (
              <span
                key={date}
                data-mini-date={date}
                data-state={state ?? undefined}
                aria-label={state ? `${dates.long(date)}, ${t(`adminAvailability.${LEGEND_KEY[state]}`)}` : undefined}
                className={`flex h-8 items-center justify-center rounded-lg border ${state ? `${CHIP[state]} font-bold` : 'border-transparent text-gray-700'} ${date === (selected ?? today) ? 'ring-2 ring-black' : ''}`}
              >
                {Number(date.slice(8))}
              </span>
            )
          })}
        </div>
      </div>

      <div>
        <h3 className="text-xs font-bold text-gray-500">{t(isCleaner ? 'adminAvailability.upcoming' : 'adminAvailability.daysAsked')}</h3>
        {upcoming.length === 0 ? (
          <p className="mt-2 text-sm text-gray-500">{t('adminAvailability.nothingUpcoming')}</p>
        ) : (
          <ul className="mt-1">
            {(all ? upcoming : upcoming.slice(0, SHOWN_DATES)).map(([date, blocks]) => (
              <li key={date} className="grid grid-cols-[6.5rem_1fr] gap-2 border-t border-gray-100 py-2 text-sm">
                <span className="font-bold text-gray-900">{shortDateLabel(date, lang)}</span>
                <span className="flex min-w-0 flex-col gap-1 text-gray-700">
                  {blocks.map((b, i) => (
                    <span key={i}>
                      <span className={b.state === 'booked' || b.state === 'confirmed' ? 'rounded-md bg-green-100 px-1.5 py-0.5 text-xs font-bold text-green-800' : ''}>
                        <BlockText block={b} />
                      </span>
                      {b.state === 'requested' && <span className="block text-xs text-gray-500">{t('adminAvailability.waiting')}</span>}
                      {b.weekly && <span className="ms-1.5 text-xs text-gray-500">({t('adminAvailability.repeatsWeekly')})</span>}
                      {b.note && <span className="block break-words text-xs text-gray-500">“{b.note}”</span>}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
        {upcoming.length > SHOWN_DATES && (
          <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 text-sm font-semibold text-blue-600">
            {all ? t('adminAvailability.showLess') : t('adminAvailability.showAll', { n: upcoming.length })}
          </button>
        )}
      </div>

      {data.usual && (
        <div>
          <h3 className="text-xs font-bold text-gray-500">{t('adminAvailability.usualDays')}</h3>
          <p className="mt-1 text-sm text-gray-700">
            {[weekdayDays(data.usual.days, messages.adminAvailability.weekdaysLong), data.usual.flexible ? t('adminAvailability.flexible') : null].filter(Boolean).join(' · ')}
          </p>
          {data.usual.hours != null && <p className="text-sm text-gray-700">{t('adminAvailability.usualHours', { hours: formatHours(data.usual.hours, lang) })}</p>}
        </div>
      )}
    </>
  )
}

const LEGEND_KEY: Record<EntryState, string> = {
  free: 'legendFree',
  booked: 'legendBooked',
  requested: 'legendRequested',
  confirmed: 'legendConfirmed',
  waiting: 'legendWaiting',
}
