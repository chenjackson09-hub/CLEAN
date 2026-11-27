'use client'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import type { MissingRow, MissingStatus } from '@/lib/adminAvailability'
import { PersonAvatar, RoleBadge, approvalKey, useDateText } from './parts'

type Props = {
  // Already filtered by role, search and status.
  rows: MissingRow[]
  everyoneHasDates: boolean
  names: Map<string, string>
  status: MissingStatus | 'all'
  onStatus: (status: MissingStatus | 'all') => void
  onPerson: (userId: string) => void
}

export function missingStatusKey(row: MissingRow): string {
  if (row.status === 'noUpcoming') return 'adminAvailability.statusNoUpcoming'
  return row.person.role === 'cleaner' ? 'adminAvailability.statusNone' : 'adminAvailability.statusNoRequests'
}

const COLUMNS = 'grid-cols-[minmax(11rem,1.4fr)_6rem_7rem_minmax(10rem,1.2fr)_7rem_1.5rem]'

export function MissingList({ rows, everyoneHasDates, names, status, onStatus, onPerson }: Props) {
  const { t } = useLanguage()
  const dates = useDateText()

  return (
    <section className="mt-3">
      <select
        value={status}
        onChange={(e) => onStatus(e.target.value as Props['status'])}
        aria-label={t('adminAvailability.colStatus')}
        className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#75C9C8]"
      >
        <option value="all">{t('adminAvailability.allStatuses')}</option>
        <option value="none">{`${t('adminAvailability.statusNone')} / ${t('adminAvailability.statusNoRequests')}`}</option>
        <option value="noUpcoming">{t('adminAvailability.statusNoUpcoming')}</option>
      </select>

      {rows.length === 0 ? (
        <p role="status" className="mt-3 rounded-2xl bg-white p-10 text-center text-gray-600 shadow-sm">
          {t(everyoneHasDates ? 'adminAvailability.everyoneHasDates' : 'adminAvailability.noMatch')}
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-2xl bg-white shadow">
          <div className="min-w-[44rem]">
            <div className={`grid ${COLUMNS} gap-3 bg-[#F7F4EA] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500`} aria-hidden="true">
              <span>{t('adminAvailability.colName')}</span>
              <span>{t('adminAvailability.colRole')}</span>
              <span>{t('adminAvailability.colJoined')}</span>
              <span>{t('adminAvailability.colStatus')}</span>
              <span>{t('adminAvailability.colLast')}</span>
              <span />
            </div>
            <ul>
              {rows.map((row) => {
                const name = names.get(row.person.id) as string
                const approval = approvalKey(row.person.approval)
                return (
                  <li key={row.person.id} className="border-t border-gray-100">
                    <button type="button" onClick={() => onPerson(row.person.id)} className={`grid w-full ${COLUMNS} items-center gap-3 px-4 py-2.5 text-start text-sm hover:bg-[#F7F4EA]/60`}>
                      <span className="flex min-w-0 items-center gap-2">
                        <PersonAvatar person={row.person} name={name} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-gray-900"><bdi>{name}</bdi></span>
                          {approval && <span className="block truncate text-xs text-gray-500">{t(approval)}</span>}
                        </span>
                      </span>
                      <span><RoleBadge role={row.person.role} /></span>
                      <span className="text-gray-600">{row.person.joinedAt ? dates.numeric(row.person.joinedAt) : '—'}</span>
                      <span>
                        <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${row.status === 'none' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}`}>
                          {t(missingStatusKey(row))}
                        </span>
                      </span>
                      <span className="text-gray-600">{row.lastDate ? dates.numeric(row.lastDate) : '—'}</span>
                      <span className="text-lg text-gray-400" aria-hidden="true">›</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      )}
    </section>
  )
}
