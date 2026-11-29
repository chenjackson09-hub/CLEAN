'use client'
import { useState } from 'react'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { monthWeeks, shiftMonth, visibleEntries, type DayEntry, type EntryState } from '@/lib/adminAvailability'
import { BlockText, CHIP, isTicked, roundButton, useDateText } from './parts'

type Props = {
  month: string
  today: string
  // Already filtered by role and search.
  entries: Map<string, DayEntry[]>
  names: Map<string, string>
  searching: boolean
  // Nothing at all in this month, before any filter.
  monthIsEmpty: boolean
  onMonth: (month: string) => void
  onDay: (date: string) => void
  onPerson: (userId: string, date: string) => void
}

const LEGEND: { state: EntryState; key: string }[] = [
  { state: 'free', key: 'legendFree' },
  { state: 'booked', key: 'legendBooked' },
  { state: 'requested', key: 'legendRequested' },
  { state: 'confirmed', key: 'legendConfirmed' },
  { state: 'waiting', key: 'legendWaiting' },
]

function Dot({ role, count }: { role: 'cleaner' | 'host'; count: number }) {
  if (!count) return null
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-block w-2 h-2 rounded-full ${role === 'cleaner' ? 'bg-blue-500' : 'bg-orange-500'}`} />
      {count}
    </span>
  )
}

export function AvailabilityMonth({ month, today, entries, names, searching, monthIsEmpty, onMonth, onDay, onPerson }: Props) {
  const { t, messages } = useLanguage()
  const dates = useDateText()
  const weeks = monthWeeks(month)
  // Phone only: the day whose names are listed under the small calendar.
  const [picked, setPicked] = useState<string | null>(null)
  const pickedDay = picked?.startsWith(month) ? picked : null
  const nothingMatches = !monthIsEmpty && entries.size === 0

  const chip = (entry: DayEntry, date: string) => (
    <button
      key={entry.person.id}
      type="button"
      onClick={() => onPerson(entry.person.id, date)}
      title={entry.person.name}
      data-state={entry.state}
      className={`relative z-10 flex w-full min-w-0 items-center gap-1 rounded-md border px-1.5 py-px text-start text-[11px] font-semibold hover:brightness-95 ${CHIP[entry.state]}`}
    >
      {isTicked(entry.state) && <span aria-hidden="true">✓</span>}
      <span dir="auto" className="min-w-0 truncate">{names.get(entry.person.id)}</span>
    </button>
  )

  const tone = (date: string, count: number) =>
    [
      count ? 'bg-white' : 'bg-gray-50',
      date < today ? 'opacity-50' : '',
      date === today ? 'ring-2 ring-black' : searching && count ? 'ring-2 ring-blue-500' : '',
    ].join(' ')

  return (
    <section>
      <div className="flex items-center justify-center gap-2 py-3">
        <button type="button" className={roundButton} onClick={() => onMonth(shiftMonth(month, -1))} aria-label={t('adminAvailability.prevMonth')}>‹</button>
        <h2 className="min-w-[10rem] text-center text-base font-bold text-gray-900">{dates.month(month)}</h2>
        <button type="button" className={roundButton} onClick={() => onMonth(shiftMonth(month, 1))} aria-label={t('adminAvailability.nextMonth')}>›</button>
        <button type="button" onClick={() => onMonth(today.slice(0, 7))} className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold shadow-sm hover:bg-gray-50">
          {t('adminAvailability.today')}
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1.5 pb-1">
        {messages.calendar.dayNames.map((d, i) => (
          <div key={i} className="text-center text-xs font-bold text-gray-500">{d}</div>
        ))}
      </div>

      {/* Tablet and computer: names in each day */}
      <div className="hidden md:flex md:flex-col md:gap-1.5">
        {weeks.map((week, wi) => (
          <div key={wi} className="grid grid-cols-7 gap-1.5">
            {week.map((date, di) => {
              if (!date) return <div key={di} />
              const list = entries.get(date) ?? []
              const view = visibleEntries(list)
              return (
                <div key={date} data-date={date} className={`relative flex min-h-[6.5rem] min-w-0 flex-col gap-1 rounded-xl p-1.5 shadow ${tone(date, list.length)}`}>
                  <button type="button" onClick={() => onDay(date)} aria-label={t('adminAvailability.openDay', { date: dates.long(date) })} className="absolute inset-0 rounded-xl hover:bg-black/[0.03]" />
                  <span className="pointer-events-none text-sm font-bold text-gray-900">{Number(date.slice(8))}</span>
                  {view.shown.map((e) => chip(e, date))}
                  {view.hidden > 0 && (
                    <span className="pointer-events-none mt-auto flex flex-wrap items-center justify-between gap-x-1 text-[11px] text-gray-600">
                      <span className="font-semibold">{t('adminAvailability.more', { n: view.hidden })}</span>
                      <span className="flex gap-1.5">
                        <Dot role="cleaner" count={view.cleaners} />
                        <Dot role="host" count={view.hosts} />
                      </span>
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>

      {/* Phone: counts in each day, names underneath */}
      <div className="flex flex-col gap-1 md:hidden">
        {weeks.map((week, wi) => (
          <div key={wi} className="grid grid-cols-7 gap-1">
            {week.map((date, di) => {
              if (!date) return <div key={di} />
              const list = entries.get(date) ?? []
              const view = visibleEntries(list)
              return (
                <button
                  key={date}
                  type="button"
                  data-phone-date={date}
                  aria-pressed={pickedDay === date}
                  aria-label={dates.long(date)}
                  onClick={() => setPicked(date)}
                  className={`flex h-14 min-w-0 flex-col items-center justify-center rounded-lg shadow-sm ${tone(date, list.length)} ${pickedDay === date ? '!ring-2 !ring-black !opacity-100' : ''}`}
                >
                  <span className="text-xs font-bold text-gray-900">{Number(date.slice(8))}</span>
                  <span className="flex gap-1 text-[10px] font-bold text-gray-600">
                    <Dot role="cleaner" count={view.cleaners} />
                    <Dot role="host" count={view.hosts} />
                  </span>
                </button>
              )
            })}
          </div>
        ))}
        {pickedDay && (
          <div className="mt-3 flex flex-col gap-1.5 rounded-2xl bg-white p-3 shadow">
            <p className="text-sm font-bold text-gray-900">{dates.long(pickedDay)}</p>
            {(entries.get(pickedDay) ?? []).map((e) => (
              <div key={e.person.id} className="flex items-center gap-2">
                <div className="w-32 shrink-0">{chip(e, pickedDay)}</div>
                <span className="min-w-0 truncate text-xs text-gray-600">
                  <BlockText block={e.blocks[0]} short />
                </span>
              </div>
            ))}
            {(entries.get(pickedDay) ?? []).length === 0 && <p className="text-sm text-gray-500">{t('adminAvailability.nothingDay')}</p>}
            <button type="button" onClick={() => onDay(pickedDay)} className="self-start text-sm font-semibold text-blue-600">
              {t('adminAvailability.openTimeline')} ›
            </button>
          </div>
        )}
      </div>

      {(monthIsEmpty || nothingMatches) && (
        <p role="status" className="mt-3 rounded-xl bg-white px-4 py-3 text-center text-sm text-gray-600 shadow-sm">
          {t(monthIsEmpty ? 'adminAvailability.emptyMonth' : 'adminAvailability.noMatch')}
        </p>
      )}

      <ul className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-gray-600">
        {LEGEND.map(({ state, key }) => (
          <li key={state} className="flex items-center gap-1.5">
            <span className={`inline-flex h-4 w-5 items-center justify-center rounded border text-[10px] font-bold ${CHIP[state]}`}>
              {isTicked(state) ? '✓' : ''}
            </span>
            {t(`adminAvailability.${key}`)}
          </li>
        ))}
      </ul>
    </section>
  )
}
