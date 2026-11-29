'use client'
import { Fragment } from 'react'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import {
  addDays, blockEndMinutes, intoLanes, timelineHours, toMinutes,
  type DayEntry, type PersonRole,
} from '@/lib/adminAvailability'
import { BlockText, CHIP, PersonAvatar, approvalKey, roundButton, useDateText } from './parts'

// The share of the time axis (in %) a label like "09:00 · about 3 h" needs.
const LABEL_ROOM = 14

type Props = {
  day: string
  // Already filtered by role and search.
  entries: DayEntry[]
  dayIsEmpty: boolean
  names: Map<string, string>
  onBack: () => void
  onDay: (date: string) => void
  onPerson: (userId: string, date: string) => void
}

export function DayTimeline({ day, entries, dayIsEmpty, names, onBack, onDay, onPerson }: Props) {
  const { t, lang } = useLanguage()
  const dates = useDateText()
  const hours = timelineHours(entries.flatMap((e) => e.blocks))
  const span = (hours.last - hours.first) * 60
  const percent = (minutes: number) => ((minutes - hours.first * 60) / span) * 100
  const ticks = Array.from({ length: Math.floor((hours.last - hours.first) / 2) + 1 }, (_, i) => hours.first + i * 2)

  const count = (role: PersonRole) => entries.filter((e) => e.person.role === role).length
  const cleaners = count('cleaner')
  const hosts = count('host')

  const group = (role: PersonRole, title: string) => {
    const rows = entries.filter((e) => e.person.role === role)
    if (rows.length === 0) return null
    return (
      <div>
        <h3 className="pb-1.5 pt-4 text-xs font-bold text-gray-500">{title}</h3>
        <ul>
          {rows.map((e) => {
            const name = names.get(e.person.id) as string
            const approval = approvalKey(e.person.approval)
            const detail = [
              e.person.role === 'cleaner'
                ? e.person.town?.[lang]
                : t(e.state === 'confirmed' ? 'adminAvailability.confirmed' : e.state === 'waiting' ? 'adminAvailability.looking' : 'adminAvailability.waiting'),
              approval ? t(approval) : null,
            ].filter(Boolean)
            const lanes = intoLanes(e.blocks)
            return (
              <li key={e.person.id} className="grid grid-cols-[11.5rem_1fr] items-center gap-3 border-t border-gray-100 py-1.5">
                <button type="button" onClick={() => onPerson(e.person.id, day)} title={e.person.name} className="flex min-w-0 items-center gap-2 rounded-lg text-start hover:bg-gray-50">
                  <PersonAvatar person={e.person} name={name} />
                  <span className="min-w-0">
                    <span className="flex min-w-0 gap-1 text-sm font-bold text-gray-900">
                      <span dir="auto" className="min-w-0 truncate">{name}</span>
                      <span aria-hidden="true">›</span>
                    </span>
                    {detail.length > 0 && <span className="block text-[11px] leading-tight text-gray-500">{detail.join(' · ')}</span>}
                  </span>
                </button>
                <div className="relative me-3 flex flex-col gap-1">
                  {lanes.map((lane, li) => (
                    <div key={li} className="relative h-7">
                      {lane.map((b, bi) => {
                        const left = percent(toMinutes(b.start))
                        const right = percent(blockEndMinutes(b))
                        const fits = right - left >= LABEL_ROOM
                        // A bar too narrow for its text writes it beside itself, where there is space.
                        const nextStart = lane[bi + 1] ? percent(toMinutes(lane[bi + 1].start)) : 100
                        const previousEnd = lane[bi - 1] ? percent(blockEndMinutes(lane[bi - 1])) : 0
                        const beside = fits ? null : nextStart - right >= LABEL_ROOM ? 'after' : left - previousEnd >= LABEL_ROOM ? 'before' : null
                        return (
                          <Fragment key={bi}>
                            <span
                              data-state={b.state}
                              ref={titleFromText}
                              className={`absolute top-0 flex h-7 items-center overflow-hidden whitespace-nowrap rounded-lg border text-[11px] font-bold ${fits ? 'px-1.5' : ''} ${CHIP[b.state]} ${b.state === 'free' ? '!bg-blue-200' : ''}`}
                              style={{ insetInlineStart: `${left}%`, width: `${right - left}%` }}
                            >
                              <span className={fits ? 'truncate' : 'sr-only'}>
                                <BlockText block={b} short />
                              </span>
                            </span>
                            {beside && (
                              <span
                                aria-hidden="true"
                                className="absolute top-0 flex h-7 items-center whitespace-nowrap px-1.5 text-[11px] font-bold text-gray-600"
                                style={beside === 'after' ? { insetInlineStart: `${right}%` } : { insetInlineEnd: `${100 - left}%` }}
                              >
                                <span>
                                  <BlockText block={b} short />
                                </span>
                              </span>
                            )}
                          </Fragment>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  return (
    <section>
      <button type="button" onClick={onBack} className="text-sm font-semibold text-blue-600 hover:underline">
        ‹ {t('adminAvailability.backToMonth', { month: dates.month(day.slice(0, 7)) })}
      </button>
      <div className="mt-2 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-900">{dates.long(day)}</h2>
          <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-gray-600">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-blue-500" />
              {cleaners === 1 ? t('adminAvailability.cleanerCountOne') : t('adminAvailability.cleanersCount', { n: cleaners })}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-orange-500" />
              {hosts === 1 ? t('adminAvailability.hostCountOne') : t('adminAvailability.hostsCount', { n: hosts })}
            </span>
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={roundButton} onClick={() => onDay(addDays(day, -1))} aria-label={t('adminAvailability.prevDay')}>‹</button>
          <button type="button" className={roundButton} onClick={() => onDay(addDays(day, 1))} aria-label={t('adminAvailability.nextDay')}>›</button>
        </div>
      </div>

      {entries.length === 0 ? (
        <p role="status" className="mt-4 rounded-2xl bg-white p-10 text-center text-gray-600 shadow-sm">
          {t(dayIsEmpty ? 'adminAvailability.nothingDay' : 'adminAvailability.noMatch')}
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-2xl bg-white shadow">
          <div className="min-w-[52rem] px-4 pb-4 pt-3">
            <div className="grid grid-cols-[11.5rem_1fr] gap-3" aria-hidden="true">
              <span />
              <div className="relative me-3 h-4">
                {ticks.map((h) => (
                  <span key={h} className="absolute text-[11px] font-bold text-gray-400" style={{ insetInlineStart: `${percent(h * 60)}%`, transform: `translateX(${lang === 'he' ? '50%' : '-50%'})` }}>
                    {String(h).padStart(2, '0')}
                  </span>
                ))}
              </div>
            </div>
            {group('cleaner', t('adminAvailability.groupCleaners'))}
            {group('host', t('adminAvailability.groupHosts'))}
          </div>
        </div>
      )}
    </section>
  )
}

// The full text is also the tooltip, for bars too narrow to read.
function titleFromText(el: HTMLSpanElement | null) {
  if (el) el.title = el.textContent ?? ''
}
