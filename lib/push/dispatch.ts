import type { SupabaseClient } from '@supabase/supabase-js'
import { pushConfig, userMayUsePush, type PushConfig } from './config'
import { loadPreferences } from './devices'
import { buildMessage, type MessageEntry } from './messages'
import { HOURLY_LIMIT, expiresAtMs, isQuietTime, pushRule, quietEndsAt, tagFor, type PushBooking, type PushRule } from './policy'
import { sendPush, type SendOutcome } from './send'
import type { PushRole } from './categories'

// Turns new bell entries into push messages. SERVER ONLY, service-role client.
//
// Each (bell entry, device) pair is first claimed by inserting a row in push_deliveries; the
// database refuses a second one, so nothing is sent twice. Immediately before sending, the
// rules are checked again: the person's choices, whether it is still true, whether it has
// expired, night hours and limits. Nothing here ever throws to its caller.

export type NotificationRow = MessageEntry & { user_id: string; read_at: string | null; created_at: string }
export const NOTIFICATION_COLUMNS = 'id, user_id, kind, actor_id, booking_id, data, href, read_at, created_at'

type Device = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; lang: string }
const DEVICE_COLUMNS = 'id, user_id, endpoint, p256dh, auth, lang'

type Item = { deliveryId: string; attempts: number; entry: NotificationRow }
// One message to one device: one or several bell entries of the same kind.
type Unit = { device: Device; items: Item[]; later: boolean }

export type PushClock = { now: () => Date; sleep: (ms: number) => Promise<void> }
const REAL_CLOCK: PushClock = { now: () => new Date(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }

const CHAT_PAUSE_MS = 5_000 // a message read within this time sends nothing
const QUICK_RETRY_MS = 1_500
const RETRY_LATER_MS = 10 * 60 * 1000
const MAX_ROUNDS = 3 // the first try and two more from the timer
const STUCK_AFTER_MS = 15 * 60 * 1000
const BATCH = 200

const groupKey = (entry: NotificationRow) => (entry.kind === 'chat_message' ? entry.id : entry.kind)

function groupBy<T>(list: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>()
  for (const item of list) groups.set(key(item), [...(groups.get(key(item)) ?? []), item])
  return Array.from(groups.values())
}

async function mark(
  admin: SupabaseClient,
  items: Item[],
  status: string,
  now: Date,
  extra: Record<string, unknown> = {},
): Promise<void> {
  if (items.length === 0) return
  const { error } = await admin
    .from('push_deliveries')
    .update({ status, updated_at: now.toISOString(), ...extra })
    .in('id', items.map((i) => i.deliveryId))
  if (error) console.error('push: could not record a delivery', error.message)
}

// Sends the new bell entries that qualify. Called right after they are written.
export async function dispatchPush(admin: SupabaseClient, entries: NotificationRow[], clock: PushClock = REAL_CLOCK): Promise<void> {
  const config = pushConfig()
  if (!config) return
  try {
    // Never to the person who did the thing.
    const wanted = entries.filter((e) => pushRule(e.kind) && e.user_id !== e.actor_id)
    if (wanted.length === 0) return
    const people = Array.from(new Set(wanted.map((e) => e.user_id)))
    const { data, error } = await admin.from('push_subscriptions').select(DEVICE_COLUMNS).in('user_id', people)
    if (error) return // migration not applied
    const devices = (data ?? []) as Device[]

    const units: Unit[] = []
    for (const userId of people) {
      const mine = devices.filter((d) => d.user_id === userId)
      if (mine.length === 0 || !(await userMayUsePush(admin, config, userId))) continue
      for (const group of groupBy(wanted.filter((e) => e.user_id === userId), groupKey)) {
        for (const device of mine) {
          const { data: claimed, error: claimError } = await admin
            .from('push_deliveries')
            .upsert(
              group.map((entry) => ({
                notification_id: entry.id,
                subscription_id: device.id,
                user_id: userId,
                kind: entry.kind,
                tag: tagFor(entry),
                status: 'sending',
              })),
              { onConflict: 'notification_id,subscription_id', ignoreDuplicates: true },
            )
            .select('id, notification_id')
          if (claimError) {
            console.error('push: could not claim a delivery', claimError.message)
            continue
          }
          const items = ((claimed ?? []) as { id: string; notification_id: string }[]).map((row) => ({
            deliveryId: row.id,
            attempts: 0,
            entry: group.find((e) => e.id === row.notification_id)!,
          }))
          if (items.length > 0) units.push({ device, items, later: false })
        }
      }
    }
    await Promise.all(units.map((unit) => deliver(admin, config, unit, clock)))
  } catch (e) {
    console.error('push: sending failed', e instanceof Error ? e.message : e)
  }
}

// For the timer: sends what was held for the night and retries temporary failures.
export async function processDuePushes(admin: SupabaseClient, clock: PushClock = REAL_CLOCK): Promise<number> {
  const config = pushConfig()
  if (!config) return 0
  const now = clock.now()

  // A send that was cut off half way is closed rather than repeated.
  await admin
    .from('push_deliveries')
    .update({ status: 'failed', error_code: 'interrupted', updated_at: now.toISOString() })
    .eq('status', 'sending')
    .lt('updated_at', new Date(now.getTime() - STUCK_AFTER_MS).toISOString())

  const { data: due, error } = await admin
    .from('push_deliveries')
    .select('id, notification_id, subscription_id, user_id, status, attempts')
    .in('status', ['held', 'retry'])
    .lte('send_after', now.toISOString())
    .order('send_after', { ascending: true })
    .limit(BATCH)
  if (error || !due || due.length === 0) return 0

  type Due = { id: string; notification_id: string; subscription_id: string | null; user_id: string; status: string; attempts: number }
  const claimed: Due[] = []
  for (const row of due as Due[]) {
    // Only one run may take each row.
    const { data: won } = await admin
      .from('push_deliveries')
      .update({ status: 'sending', updated_at: now.toISOString() })
      .eq('id', row.id)
      .eq('status', row.status)
      .select('id')
    if (won && won.length > 0) claimed.push(row)
  }
  if (claimed.length === 0) return 0

  const [{ data: entries, error: entryError }, { data: devices, error: deviceError }] = await Promise.all([
    admin.from('notifications').select(NOTIFICATION_COLUMNS).in('id', claimed.map((r) => r.notification_id)),
    admin.from('push_subscriptions').select(DEVICE_COLUMNS).in('id', claimed.map((r) => r.subscription_id).filter(Boolean) as string[]),
  ])
  const asItem = (row: Due, entry: NotificationRow): Item => ({ deliveryId: row.id, attempts: row.attempts, entry })
  if (entryError || deviceError) {
    await later(admin, claimed.map((r) => asItem(r, {} as NotificationRow)), now, 'lookup')
    return 0
  }

  const ready: { device: Device; item: Item }[] = []
  for (const row of claimed) {
    const entry = ((entries ?? []) as NotificationRow[]).find((e) => e.id === row.notification_id)
    const device = ((devices ?? []) as Device[]).find((d) => d.id === row.subscription_id && d.user_id === row.user_id)
    if (!entry) await mark(admin, [asItem(row, {} as NotificationRow)], 'skipped_stale', now)
    else if (!device) await mark(admin, [asItem(row, entry)], 'removed', now)
    else if (!(await userMayUsePush(admin, config, row.user_id))) await mark(admin, [asItem(row, entry)], 'skipped_preference', now)
    else ready.push({ device, item: asItem(row, entry) })
  }
  const units = groupBy(ready, (r) => `${r.device.id}:${groupKey(r.item.entry)}`).map((group) => ({
    device: group[0].device,
    items: group.map((r) => r.item),
    later: true,
  }))
  for (const unit of units) await deliver(admin, config, unit, clock)
  return units.length
}

async function deliver(admin: SupabaseClient, config: PushConfig, unit: Unit, clock: PushClock): Promise<void> {
  let items = unit.items
  try {
    const kind = items[0].entry.kind
    const rule = pushRule(kind)
    if (!rule) return await mark(admin, items, 'skipped_stale', clock.now())

    // A chat message gets a moment to be read in the app first. Anything sent later is
    // dropped if the person has already seen it under the bell.
    const checkRead = unit.later || kind === 'chat_message'
    if (!unit.later && kind === 'chat_message') await clock.sleep(CHAT_PAUSE_MS)
    const now = clock.now()
    if (checkRead) {
      const { data, error } = await admin.from('notifications').select('id, read_at').in('id', items.map((i) => i.entry.id))
      if (error) return await later(admin, items, now, 'lookup')
      const state = new Map(((data ?? []) as { id: string; read_at: string | null }[]).map((r) => [r.id, r.read_at]))
      await mark(admin, items.filter((i) => state.get(i.entry.id)), 'skipped_read', now)
      // Gone from the bell: a newer chat entry took its place.
      await mark(admin, items.filter((i) => !state.has(i.entry.id)), 'skipped_stale', now)
      items = items.filter((i) => state.has(i.entry.id) && !state.get(i.entry.id))
      if (items.length === 0) return
    }

    const userId = unit.device.user_id
    const preferences = await loadPreferences(admin, userId)
    if (!preferences) return await later(admin, items, now, 'lookup')
    if (!preferences.enabled || (rule.category && preferences.disabled.includes(rule.category))) {
      return await mark(admin, items, 'skipped_preference', now)
    }

    const { data: profile, error: profileError } = await admin.from('profiles').select('role').eq('id', userId).maybeSingle<{ role: string }>()
    if (profileError) return await later(admin, items, now, 'lookup')
    const role: PushRole | null = profile?.role === 'customer' ? 'host' : profile?.role === 'cleaner' ? 'cleaner' : null
    if (!role) return await mark(admin, items, 'skipped_stale', now)

    // Account state: suspended or rejected accounts get no booking messages, and an
    // approval message is only sent while it is still the decision.
    const { data: account, error: accountError } = await admin
      .from(role === 'host' ? 'customers' : 'cleaners')
      .select('status')
      .eq('id', userId)
      .maybeSingle<{ status: string | null }>()
    if (accountError) return await later(admin, items, now, 'lookup')
    const status = account?.status ?? null
    const blocked = status === 'suspended' || status === 'rejected'
    const outdatedDecision =
      (kind === 'account_approved' && status !== null && status !== 'approved') ||
      (kind === 'account_rejected' && status !== null && status !== 'rejected')
    if ((rule.aboutBooking && blocked) || outdatedDecision) {
      return await mark(admin, items, 'skipped_stale', now, { error_code: 'account' })
    }

    // Still true, and not expired?
    const fresh: (Item & { expiresAt: number })[] = []
    const stale: Item[] = []
    for (const item of items) {
      const check = await bookingCheck(admin, rule, item.entry, now)
      if (check === 'unknown') return await later(admin, items, now, 'lookup')
      const expiresAt = check === 'stale' ? 0 : expiresAtMs(rule, item.entry, check.booking)
      if (expiresAt > now.getTime()) fresh.push({ ...item, expiresAt })
      else stale.push(item)
    }
    await mark(admin, stale, 'skipped_stale', now)
    if (fresh.length === 0) return
    items = fresh

    if (rule.holdAtNight && isQuietTime(now)) {
      const morning = quietEndsAt(now)
      await mark(admin, fresh.filter((i) => i.expiresAt <= morning.getTime()), 'skipped_stale', now)
      return await mark(admin, fresh.filter((i) => i.expiresAt > morning.getTime()), 'held', now, { send_after: morning.toISOString() })
    }

    const allowed = await withinLimits(admin, rule, unit.device.id, fresh, now)
    await mark(admin, fresh.filter((i) => !allowed.includes(i)), 'skipped_limit', now)
    if (allowed.length === 0) return
    items = allowed

    const message = buildMessage(allowed.map((i) => i.entry), role, unit.device.lang === 'en' ? 'en' : 'he', config.origin)
    if (!message) return await mark(admin, allowed, 'skipped_stale', now)
    const options = { ttlSeconds: (Math.min(...allowed.map((i) => i.expiresAt)) - now.getTime()) / 1000, urgency: rule.urgency }
    let outcome = await sendPush(config, unit.device, message, options)
    if (outcome.status === 'temporary') {
      await clock.sleep(QUICK_RETRY_MS)
      outcome = await sendPush(config, unit.device, message, options)
    }
    await record(admin, unit.device, allowed, outcome, clock.now())
  } catch (e) {
    console.error('push: delivery failed', e instanceof Error ? e.message : e)
    await mark(admin, items, 'failed', clock.now(), { error_code: 'error' })
  }
}

// A temporary problem: the timer tries again, a limited number of times.
async function later(admin: SupabaseClient, items: Item[], now: Date, code: string): Promise<void> {
  for (const item of items) {
    const attempts = item.attempts + 1
    await mark(admin, [item], attempts >= MAX_ROUNDS ? 'failed' : 'retry', now, {
      attempts,
      error_code: code,
      send_after: new Date(now.getTime() + RETRY_LATER_MS).toISOString(),
    })
  }
}

async function bookingCheck(
  admin: SupabaseClient,
  rule: PushRule,
  entry: NotificationRow,
  now: Date,
): Promise<{ booking: PushBooking | null } | 'stale' | 'unknown'> {
  if (!rule.stillTrueWhile) return { booking: null }
  const columns = 'id, status, response_deadline, scheduled_date, scheduled_start'
  // "New request" covers all the days a host asked this cleaner for: it stays true while any is open.
  if (entry.kind === 'request_received' && entry.actor_id) {
    const { data, error } = await admin
      .from('bookings')
      .select(columns)
      .eq('cleaner_id', entry.user_id)
      .eq('customer_id', entry.actor_id)
      .eq('status', 'pending')
      .gt('response_deadline', now.toISOString())
      .order('response_deadline', { ascending: false })
      .limit(1)
    if (error) return 'unknown'
    const booking = (data?.[0] as PushBooking | undefined) ?? null
    return booking ? { booking } : 'stale'
  }
  if (!entry.booking_id) return 'stale'
  const { data, error } = await admin.from('bookings').select(columns).eq('id', entry.booking_id).maybeSingle<PushBooking>()
  if (error) return 'unknown'
  return data && rule.stillTrueWhile.includes(data.status) ? { booking: data } : 'stale'
}

async function withinLimits<T extends Item>(admin: SupabaseClient, rule: PushRule, deviceId: string, items: T[], now: Date): Promise<T[]> {
  const sentSince = (minutes: number) =>
    admin
      .from('push_deliveries')
      .select('id')
      .eq('subscription_id', deviceId)
      .eq('status', 'sent')
      .gt('updated_at', new Date(now.getTime() - minutes * 60_000).toISOString())

  const allowed: T[] = []
  for (const item of items) {
    const isChat = item.entry.kind === 'chat_message'
    if (isChat) {
      const { data } = await sentSince(60).limit(HOURLY_LIMIT)
      if ((data ?? []).length >= HOURLY_LIMIT) {
        console.warn('push: hourly limit reached, chat messages paused for one device')
        continue
      }
      // The first unread message of a chat always goes; further ones are spaced out.
      if (Number(item.entry.data?.count ?? 1) <= 1) {
        allowed.push(item)
        continue
      }
    }
    if (rule.atMostEveryMinutes) {
      const { data } = await sentSince(rule.atMostEveryMinutes).eq('tag', tagFor(item.entry)).limit(1)
      if ((data ?? []).length > 0) continue
    }
    allowed.push(item)
  }
  return allowed
}

async function record(admin: SupabaseClient, device: Device, items: Item[], outcome: SendOutcome, now: Date): Promise<void> {
  if (outcome.status === 'sent') {
    for (const item of items) await mark(admin, [item], 'sent', now, { attempts: item.attempts + 1, error_code: null })
    await admin.from('push_subscriptions').update({ last_success_at: now.toISOString() }).eq('id', device.id)
  } else if (outcome.status === 'gone') {
    await mark(admin, items, 'removed', now, { error_code: outcome.code })
    await admin.from('push_subscriptions').delete().eq('id', device.id)
  } else if (outcome.status === 'temporary') {
    await later(admin, items, now, outcome.code)
  } else {
    console.error('push: the push service refused a message', outcome.code)
    await mark(admin, items, 'failed', now, { error_code: outcome.code })
  }
}
