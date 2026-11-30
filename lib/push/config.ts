import type { SupabaseClient } from '@supabase/supabase-js'
import { publicOrigin } from '@/lib/siteOrigin'

// Whether phone push notifications are on, and for whom. SERVER ONLY.
//
//   PUSH_ENABLED      unset or "off" = no push at all (the default)
//                     "test"         = only the accounts in PUSH_TEST_EMAILS
//                     "on"           = everyone who turns it on
//   PUSH_TEST_EMAILS  comma-separated sign-in emails, used in "test"
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY   the sending key pair. The private one is a secret.
//
// Anything missing or malformed means "off", so a half-set-up server behaves
// exactly as it did before push existed.

export type PushConfig = {
  mode: 'test' | 'on'
  publicKey: string
  privateKey: string
  subject: string
  origin: string // the site that tapped messages open
  testEmails: string[]
}

type Env = Record<string, string | undefined>

// A contact address the push services require. A website address, never a person's email.
const FALLBACK_SUBJECT = 'https://clean-roan.vercel.app'

// Unpadded base64url: a 65-byte public key and a 32-byte private key.
const PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/
const PRIVATE_KEY = /^[A-Za-z0-9_-]{43}$/

export function pushConfig(env: Env = process.env): PushConfig | null {
  const mode = (env.PUSH_ENABLED ?? '').trim().toLowerCase()
  if (mode !== 'test' && mode !== 'on') return null
  const publicKey = (env.VAPID_PUBLIC_KEY ?? '').trim()
  const privateKey = (env.VAPID_PRIVATE_KEY ?? '').trim()
  if (!PUBLIC_KEY.test(publicKey) || !PRIVATE_KEY.test(privateKey)) {
    console.error('push: PUSH_ENABLED is set but the VAPID keys are missing or malformed')
    return null
  }
  const origin = publicOrigin(env)
  return {
    mode,
    publicKey,
    privateKey,
    subject: origin?.startsWith('https://') ? origin : FALLBACK_SUBJECT,
    origin: origin?.startsWith('https://') ? origin : FALLBACK_SUBJECT,
    testEmails: (env.PUSH_TEST_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
  }
}

export function emailMayUsePush(config: PushConfig, email: string | null | undefined): boolean {
  if (config.mode === 'on') return true
  return !!email && config.testEmails.includes(email.trim().toLowerCase())
}

// May this account use push right now? The email is read from the sign-in system, never
// taken from the browser. Anything unclear means no.
export async function userMayUsePush(admin: SupabaseClient, config: PushConfig, userId: string): Promise<boolean> {
  if (config.mode === 'on') return true
  try {
    const { data, error } = await admin.auth.admin.getUserById(userId)
    return !error && emailMayUsePush(config, data.user?.email)
  } catch {
    return false
  }
}

// The public key, for an account that may use push; null means push doesn't exist for them.
export function pushPublicKeyFor(email: string | null | undefined, env: Env = process.env): string | null {
  const config = pushConfig(env)
  return config && emailMayUsePush(config, email) ? config.publicKey : null
}
