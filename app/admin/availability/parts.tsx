'use client'
import { Fragment, type ReactNode } from 'react'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { MONTHS_SHORT } from '@/lib/dateLabels'
import { weekdayOf } from '@/lib/dateMath'
import { formatHours } from '@/lib/hours'
import type { Block, EntryState, Person } from '@/lib/adminAvailability'

// Small pieces shared by the month, day, list and person views.

export const CHIP: Record<EntryState, string> = {
  free: 'bg-blue-100 text-blue-800 border-transparent',
  booked: 'bg-white text-blue-800 border-blue-400',
  requested: 'bg-orange-50 text-orange-800 border-dashed border-orange-400',
  confirmed: 'bg-orange-100 text-orange-800 border-transparent',
  waiting: 'bg-violet-100 text-violet-800 border-transparent',
}

export const isTicked = (state: EntryState) => state === 'booked' || state === 'confirmed'

export function useDateText() {
  const { lang, messages } = useLanguage()
  const parts = (date: string) => date.split('-').map(Number)
  return {
    // "26 Nov 2026"
    numeric: (date: string) => {
      const [y, m, d] = parts(date)
      return `${d} ${MONTHS_SHORT[lang][m - 1]} ${y}`
    },
    // "Friday, 4 December 2026"
    long: (date: string) => {
      const [y, m, d] = parts(date)
      return `${messages.adminAvailability.weekdaysLong[weekdayOf(date)]}, ${d} ${messages.calendar.monthNames[m - 1]} ${y}`
    },
    month: (month: string) => {
      const [y, m] = parts(month)
      return `${messages.calendar.monthNames[m - 1]} ${y}`
    },
  }
}

// Clock times stay left-to-right inside Hebrew text.
const Time = ({ children }: { children: string }) => <bdi dir="ltr">{children}</bdi>

function withTimes(template: string, values: Record<string, ReactNode>) {
  return template.split(/(\{\w+\})/).map((piece, i) => {
    const key = piece.match(/^\{(\w+)\}$/)?.[1]
    return <Fragment key={i}>{key && key in values ? values[key] : piece}</Fragment>
  })
}

// What a block says. An end time appears only when one is really stored; a request or a
// booking without one shows its start and its estimated length.
export function BlockText({ block, short = false }: { block: Block; short?: boolean }) {
  const { t, lang } = useLanguage()
  const range = block.end ? <Time>{`${block.start}–${block.end}`}</Time> : null
  const estimated = () =>
    block.hours
      ? withTimes(t(short ? 'adminAvailability.timeAbout' : 'adminAvailability.fromAbout'), {
          time: <Time>{block.start}</Time>,
          hours: formatHours(block.hours, lang),
        })
      : withTimes(t('adminAvailability.fromTime'), { time: <Time>{block.start}</Time> })

  if (block.state === 'waiting') return <>{t('adminAvailability.looking')}</>
  if (block.state === 'free') return <>{range}</>
  if (block.state === 'booked') return <>✓ {t('adminAvailability.booked')} {range ?? estimated()}</>
  if (block.state === 'confirmed') return <>✓ {t('adminAvailability.confirmed')} <Time>{block.start}</Time></>
  return <>{estimated()}</>
}

export function PersonAvatar({ person, name, size = 'sm' }: { person: Person; name: string; size?: 'sm' | 'lg' }) {
  const box = size === 'lg' ? 'w-14 h-14 text-xl' : 'w-8 h-8 text-sm'
  const tone = person.role === 'cleaner' ? 'bg-blue-100 text-blue-800' : 'bg-orange-100 text-orange-800'
  return (
    <span className={`${box} ${tone} rounded-full font-bold flex items-center justify-center overflow-hidden shrink-0`}>
      {person.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={person.avatarUrl} alt="" className="w-full h-full object-cover" />
      ) : (
        name.charAt(0).toUpperCase()
      )}
    </span>
  )
}

export function RoleBadge({ role }: { role: Person['role'] }) {
  const { t } = useLanguage()
  return (
    <span className={`inline-block text-xs font-bold rounded-full px-2.5 py-0.5 ${role === 'cleaner' ? 'bg-blue-100 text-blue-800' : 'bg-orange-100 text-orange-800'}`}>
      {t(role === 'cleaner' ? 'adminAvailability.roleCleaner' : 'adminAvailability.roleHost')}
    </span>
  )
}

export function approvalKey(approval: Person['approval']): string | null {
  if (approval === 'approved') return null
  return approval === 'pending' ? 'adminAvailability.pendingApproval' : `adminAvailability.${approval}`
}

export const roundButton =
  'w-8 h-8 rounded-full bg-white hover:bg-gray-50 shadow-sm text-lg font-bold flex items-center justify-center'
