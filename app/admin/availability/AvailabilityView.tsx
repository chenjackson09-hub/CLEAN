'use client'
import { useCallback, useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { SearchInput } from '@/app/admin/SearchInput'
import {
  QUERY_MAX, calendarHref, displayNames, entriesByDate, matchesFilters,
  type CalendarParams, type MissingRow, type MissingStatus, type Person, type RoleFilter,
} from '@/lib/adminAvailability'
import type { MissingCounts, RangeData } from './data'
import { AvailabilityMonth } from './AvailabilityMonth'
import { DayTimeline } from './DayTimeline'
import { MissingList } from './MissingList'
import { UserAvailabilityPanel } from './UserAvailabilityPanel'

type Props = {
  today: string
  params: CalendarParams
  // The calendar and day views get `range`; the second tab gets `missing`.
  range: RangeData | null
  missing: MissingRow[] | null
  missingCounts: MissingCounts
}

const ROLES: { value: RoleFilter; key: string }[] = [
  { value: 'all', key: 'roleAll' },
  { value: 'cleaner', key: 'roleCleaners' },
  { value: 'host', key: 'roleHosts' },
]

export function AvailabilityView({ today, params, range, missing, missingCounts }: Props) {
  const { t, lang } = useLanguage()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [role, setRole] = useState<RoleFilter>(params.role)
  const [q, setQ] = useState(params.q)
  const [status, setStatus] = useState<MissingStatus | 'all'>('all')
  const [panel, setPanel] = useState<{ userId: string; date: string | null } | null>(
    params.user ? { userId: params.user, date: params.day } : null,
  )
  const current: CalendarParams = { ...params, role, q, user: panel?.userId ?? null }
  const href = calendarHref(current, today)

  // Filters and the open person live in the address bar without reloading any data, so
  // refresh, Back and a copied link all keep the admin's place.
  useEffect(() => {
    window.history.replaceState(null, '', href)
  }, [href])

  useEffect(() => {
    const close = () => setPanel(null)
    window.addEventListener('popstate', close)
    return () => window.removeEventListener('popstate', close)
  }, [])

  // A different month, day or tab needs new data from the server.
  const go = (next: Partial<CalendarParams>) =>
    startTransition(() => router.push(calendarHref({ ...current, user: null, ...next }, today), { scroll: false }))

  const fallback = t('adminAvailability.noName')
  const people: Person[] = useMemo(() => range?.people ?? (missing ?? []).map((r) => r.person), [range, missing])
  // Names are worked out over everyone on the page, so filtering never renames anybody.
  const names = useMemo(() => displayNames(people, lang, fallback), [people, lang, fallback])
  const shownIds = useMemo(() => new Set(people.filter((p) => matchesFilters(p, role, q)).map((p) => p.id)), [people, role, q])
  const entries = useMemo(() => {
    const shown = new Map(people.filter((p) => shownIds.has(p.id)).map((p) => [p.id, p]))
    return entriesByDate(range?.blocks ?? [], shown)
  }, [range, people, shownIds])

  const missingTotal = role === 'all' ? missingCounts.cleaner + missingCounts.host : missingCounts[role]
  const openPerson = (userId: string, date?: string) => setPanel({ userId, date: date ?? null })
  const closePanel = useCallback(() => setPanel(null), [])
  const filtering = role !== 'all' || q !== ''

  const tab = (view: CalendarParams['view'], label: string, count?: number) => (
    <button
      type="button"
      aria-pressed={params.view === view}
      onClick={() => go({ view, day: null })}
      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${params.view === view ? 'bg-[#75C9C8] text-white' : 'text-gray-500 hover:bg-gray-50'}`}
    >
      {label}
      {count != null && <span className="rounded-lg bg-gray-100 px-1.5 text-xs text-gray-700">{count}</span>}
    </button>
  )

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t('adminAvailability.title')}</h1>
          <p className="text-sm text-gray-500">{t('adminAvailability.subtitle')}</p>
        </div>
        <div className="flex gap-1 rounded-xl bg-white p-1 shadow-sm">
          {tab('calendar', t('adminAvailability.tabCalendar'))}
          {tab('missing', t('adminAvailability.tabMissing'), missingTotal)}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div role="group" className="flex gap-1.5">
          {ROLES.map(({ value, key }) => (
            <button
              key={value}
              type="button"
              aria-pressed={role === value}
              onClick={() => setRole(value)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors ${role === value ? 'bg-[#75C9C8] text-white shadow-sm' : 'bg-white text-gray-600 hover:bg-[#F7F4EA]'}`}
            >
              {t(`adminAvailability.${key}`)}
            </button>
          ))}
        </div>
        {filtering && (
          <button type="button" onClick={() => { setRole('all'); setQ('') }} className="px-2 text-sm font-semibold text-blue-600 hover:underline">
            {t('adminAvailability.clear')}
          </button>
        )}
        <div className="w-full sm:ms-auto sm:w-auto">
          <SearchInput value={q} onChange={(value) => setQ(value.slice(0, QUERY_MAX))} placeholder={t('adminAvailability.searchName')} />
        </div>
      </div>

      <p role="status" className="h-5 text-center text-xs text-gray-500">{pending ? t('adminAvailability.loading') : ''}</p>

      <div aria-busy={pending} className={pending ? 'opacity-50 transition-opacity' : ''}>
        {params.view === 'missing' ? (
          <MissingList
            rows={(missing ?? []).filter((r) => shownIds.has(r.person.id) && (status === 'all' || r.status === status))}
            everyoneHasDates={(missing ?? []).length === 0}
            names={names}
            status={status}
            onStatus={setStatus}
            onPerson={openPerson}
          />
        ) : params.day ? (
          <DayTimeline
            day={params.day}
            entries={entries.get(params.day) ?? []}
            dayIsEmpty={(range?.blocks.length ?? 0) === 0}
            names={names}
            onBack={() => go({ day: null })}
            onDay={(day) => go({ day, month: day.slice(0, 7) })}
            onPerson={openPerson}
          />
        ) : (
          <AvailabilityMonth
            month={params.month}
            today={today}
            entries={entries}
            names={names}
            searching={q.trim() !== ''}
            monthIsEmpty={(range?.blocks.length ?? 0) === 0}
            onMonth={(month) => go({ month })}
            onDay={(day) => go({ day, month: day.slice(0, 7) })}
            onPerson={openPerson}
          />
        )}
      </div>

      {panel && (
        <UserAvailabilityPanel
          key={panel.userId}
          userId={panel.userId}
          initialMonth={panel.date?.slice(0, 7) ?? params.month}
          today={today}
          selected={panel.date}
          onClose={closePanel}
        />
      )}
    </div>
  )
}
