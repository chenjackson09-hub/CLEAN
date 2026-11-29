'use client'
import { useLanguage } from '@/lib/i18n/LanguageContext'

type Props = {
  // Days were just saved: the question is whether to be notified about them.
  saved: boolean
  // The host has already allowed notifications, so there's nothing to approve.
  allowed: boolean
  // The host's area isn't open yet, so nothing can be sent until it is.
  areaClosed?: boolean
  // Some of the saved days already have a free cleaner.
  someFree: boolean
  busy: boolean
  failed: boolean
  onYes: () => void
  onNo: () => void
}

// The approval message the first time a host asks to be notified, and the "tell you?"
// question after saving flexible days.
export function NotifyDialog({ saved, allowed, areaClosed, someFree, busy, failed, onYes, onNo }: Props) {
  const { t } = useLanguage()
  const title = saved ? t('browse.askTitle') : t('browse.consentTitle')

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4" onClick={busy ? undefined : onNo}>
      <div role="alertdialog" aria-label={title} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <p aria-hidden="true" className="text-center text-3xl">🔔</p>
        <h2 className="mt-1 text-center text-lg font-bold text-gray-900">{title}</h2>
        {saved && <p className="mt-2 text-center text-sm text-gray-700">{t('browse.askBody')}</p>}
        {!allowed && <p className="mt-2 text-center text-sm text-gray-700">{t('browse.consentBody')}</p>}
        {areaClosed && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-center text-xs text-amber-900">{t('browse.notifyOnClosed')}</p>}
        {saved && someFree && <p className="mt-2 rounded-xl bg-blue-50 px-3 py-2 text-center text-xs text-blue-900">{t('browse.alreadyFree')}</p>}
        {failed && <p role="alert" className="mt-2 text-center text-sm text-red-600">{t('browse.watchError')}</p>}
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" disabled={busy} onClick={onYes} className="rounded-full bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {allowed ? t('browse.askYes') : t('browse.consentYes')}
          </button>
          <button type="button" disabled={busy} onClick={onNo} className="rounded-full px-4 py-2 text-sm font-semibold text-gray-500 hover:bg-gray-50">
            {t('browse.notNow')}
          </button>
        </div>
      </div>
    </div>
  )
}
