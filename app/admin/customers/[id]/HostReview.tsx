'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { updateCustomerApprovalStatus } from '@/app/admin/actions'
import HostProfileCard from '@/components/HostProfileCard'
import type { ReviewItem } from '@/components/HostProfileReviews'
import { StatusPill, btnApprove, btnReject } from '@/app/admin/adminTable'
import type { Customer } from '@/types/database'
import type { AreaName } from '@/lib/localities/areaNames'
import type { ApplicationStatus } from '@/lib/types/application'

export function HostReview({
  hostId,
  fullName,
  avatarUrl,
  customer,
  privatePhotoCount,
  reviews,
  town,
  cindyVerified,
  email,
  phone,
  address,
  signedUp,
  status: initialStatus,
  adminNotes,
  unfinished,
  backHref,
}: {
  hostId: string
  fullName: string
  avatarUrl: string | null
  customer: Customer
  privatePhotoCount: number
  reviews: ReviewItem[]
  town: AreaName | null
  cindyVerified: boolean
  email: string
  phone: string
  address: string
  signedUp: string
  status: ApplicationStatus
  adminNotes: string | null
  unfinished: boolean
  backHref: string
}) {
  const { t } = useLanguage()
  const [status, setStatus] = useState(initialStatus)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const canDecide = !unfinished && status === 'pending'

  async function decide(next: 'approved' | 'rejected') {
    setBusy(true)
    setError('')
    const result = await updateCustomerApprovalStatus(hostId, next, adminNotes ?? '')
    if (result.error) setError(result.error)
    else setStatus(next)
    setBusy(false)
  }

  const details = [
    { label: t('admin.hostReview.email'), value: email },
    { label: t('admin.hostReview.phone'), value: phone },
    { label: t('admin.hostReview.address'), value: address },
    { label: t('admin.hostReview.signedUp'), value: signedUp },
  ]

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Link href={backHref} className="text-sm font-semibold text-[#2f7d7c] hover:underline">
          {t('admin.hostReview.back')}
        </Link>
        {!unfinished && <StatusPill status={status} label={t(`admin.applications.status.${status}`)} />}
      </div>

      {unfinished && <p className="rounded-2xl bg-amber-50 text-amber-800 text-sm px-4 py-3">{t('admin.hostReview.unfinished')}</p>}

      <section className="bg-white rounded-2xl shadow-sm p-5">
        <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">{t('admin.hostReview.adminOnly')}</h2>
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          {details.map(d => (
            <div key={d.label} className="min-w-0">
              <dt className="text-xs text-gray-400">{d.label}</dt>
              <dd className="text-sm text-gray-900 break-words">{d.value || t('admin.shared.none')}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div>
        <p className="text-xs text-gray-500 mb-2">{t('admin.hostReview.cardCaption')}</p>
        <HostProfileCard
          fullName={fullName || t('admin.shared.none')}
          avatarUrl={avatarUrl}
          customer={customer}
          reviews={reviews}
          town={town}
          cindyVerified={cindyVerified}
        />
        {privatePhotoCount > 0 && (
          <p className="text-xs text-gray-500 mt-2">{t('admin.hostReview.photos', { count: privatePhotoCount })}</p>
        )}
      </div>

      {canDecide && (
        <div className="sticky bottom-3 flex flex-wrap items-center justify-end gap-2 bg-white rounded-2xl shadow-lg ring-1 ring-[#DED9E2] p-3">
          {error && <p role="alert" className="text-sm text-red-600 me-auto">{error}</p>}
          <button type="button" disabled={busy} onClick={() => decide('approved')} className={btnApprove}>
            {t('admin.applications.approve')}
          </button>
          <button type="button" disabled={busy} onClick={() => decide('rejected')} className={btnReject}>
            {t('admin.applications.reject')}
          </button>
        </div>
      )}
    </div>
  )
}
