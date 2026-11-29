'use client'

import TermsConsent from '@/components/legal/TermsConsent'
import { TERMS_VERSION } from '@/lib/legal/content'
import { useEffect, useState } from 'react'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { LanguageToggle } from '@/lib/i18n/LanguageToggle'
import { BrandMark } from '@/components/BrandMark'
import { createClient } from '@/lib/supabase/client'
import { completeOnboarding } from '@/app/(auth)/actions'

type Role = 'customer' | 'cleaner'

export default function OnboardingPage() {
  const { t } = useLanguage()
  const [role, setRole] = useState<Role | null>(null)
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [agreed, setAgreed] = useState(false)

  // Prefill the name Google gave us.
  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(({ data }) => {
      const meta = data.user?.user_metadata as { full_name?: string; name?: string } | undefined
      if (meta?.full_name || meta?.name) setFullName(meta.full_name ?? meta.name ?? '')
    })
  }, [])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!role) {
      setError(t('onboarding.chooseRole'))
      return
    }
    if (!agreed) {
      setError(t('legal.consentRequired'))
      return
    }
    setLoading(true)
    setError(null)
    try {
      const result = await completeOnboarding({ role, full_name: fullName, phone, termsVersion: TERMS_VERSION })
      if (result?.error) {
        setError(result.error)
        setLoading(false)
        return
      }
      // Full-page load so middleware re-evaluates with the newly-written role
      // (avoids any client-router/session-cache races). A Google sign-up now goes through the
      // SAME wizard as an email sign-up (already signed in), so they end up with a real
      // profile — a town included — instead of a thin one.
      window.location.href = `/register/${role}`
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
      setLoading(false)
    }
  }

  const roleCard = (value: Role, title: string, desc: string) => (
    <button
      type="button"
      onClick={() => setRole(value)}
      className={`flex-1 text-start rounded-2xl border-2 p-4 transition-colors ${
        role === value ? 'border-blue-600 bg-blue-50' : 'border-gray-200 hover:border-gray-300'
      }`}
    >
      <p className="font-semibold text-gray-900">{title}</p>
      <p className="text-xs text-gray-500 mt-0.5">{desc}</p>
    </button>
  )

  return (
    <div className="min-h-screen flex items-center justify-center px-7 py-12 bg-white">
      <div className="w-full max-w-sm">
        <div className="flex items-center justify-between mb-9">
          <BrandMark />
          <LanguageToggle />
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-1">{t('onboarding.title')}</h1>
        <p className="text-sm text-gray-600 mb-6">{t('onboarding.subtitle')}</p>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <span className="block text-sm font-medium text-gray-700 mb-2">{t('onboarding.roleLabel')}</span>
            <div className="flex gap-3">
              {roleCard('customer', t('onboarding.customer'), t('onboarding.customerDesc'))}
              {roleCard('cleaner', t('onboarding.cleaner'), t('onboarding.cleanerDesc'))}
            </div>
          </div>

          <div>
            <label htmlFor="full_name" className="block text-sm font-medium text-gray-700 mb-1">
              {t('onboarding.fullName')}
            </label>
            <input
              id="full_name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              autoComplete="name"
              required
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label htmlFor="phone" className="block text-sm font-medium text-gray-700 mb-1">
              {t('onboarding.phone')}
            </label>
            <input
              id="phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <TermsConsent checked={agreed} onChange={(v) => { setAgreed(v); if (error) setError(null) }} disabled={loading} />

          {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}

          <button
            type="submit"
            disabled={loading || !agreed}
            className="w-full bg-blue-600 text-white rounded-xl py-3 text-base font-bold hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {loading ? t('onboarding.finishing') : t('onboarding.finish')}
          </button>
        </form>
      </div>
    </div>
  )
}
