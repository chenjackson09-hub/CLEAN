import type { SupabaseClient } from '@supabase/supabase-js'
import { afterResponse } from '@/lib/afterResponse'
import { pushConfig } from '@/lib/push/config'
import type { NotificationRow } from '@/lib/push/dispatch'

// What happened. Text is rendered client-side from the kind + data
// (lib/notificationText.ts) so it follows the viewer's language.
export type NotificationKind =
  | 'request_received' // cleaner: a host sent a request
  | 'request_accepted' // host
  | 'request_declined' // host
  | 'request_expired' // host: the cleaner never answered in 24h
  | 'request_cancelled_by_host' // cleaner: a pending request was cancelled
  | 'request_expiring' // cleaner: a pending request is about to lapse
  | 'clean_tomorrow' // either: reminder the day before a matched clean
  | 'cleaner_available' // host: a cleaner became free on a day they asked about
  | 'chat_message' // either: new chat message(s), grouped per conversation
  | 'choose_area' // either: pick your locality from the official list
  | 'complete_host_profile' // host: new household / cleaning-needs questions to fill in
  | 'area_opened' // either: an admin opened the area they live in
  | 'cindy_verified' // either: an admin Cindy-verified this person (the badge now shows)
  | 'request_taken' // cleaner: the host got matched with someone else
  | 'request_cleaner_unavailable' // host: cleaner deleted the slot it relied on
  | 'availability_changed' // host: cleaner changed their hours — still relevant?
  | 'host_kept_request' // cleaner: host answered ✓ to the changed-hours notice
  | 'booking_cancelled_by_host' // cleaner
  | 'booking_cancelled_by_cleaner' // host
  | 'clean_completed' // host: rate your cleaner
  | 'rating_received' // either
  | 'account_approved' // either (cleaner application / host signup)
  | 'account_rejected' // either

export type NotifyInput = {
  userId: string
  kind: NotificationKind
  actorId?: string | null
  bookingId?: string | null
  data?: Record<string, string | number | null>
  href: string
  // Set for one-shot events so a retry can't notify twice; leave undefined for
  // repeatable ones (e.g. availability_changed).
  once?: boolean
  // An explicit once-per-user key for events that aren't tied to a booking.
  dedupeKey?: string
}

// What phone notifications need to know about a new bell entry (dispatch's NOTIFICATION_COLUMNS).
const PUSH_COLUMNS = 'id, user_id, kind, actor_id, booking_id, data, href, read_at, created_at'

// Hands newly written entries to the phone sender once the response has gone out, so a slow
// or broken push service never delays or fails the action itself. Never throws.
async function queuePush(admin: SupabaseClient, entries: NotificationRow[]): Promise<void> {
  if (entries.length === 0) return
  const task = async () => {
    try {
      // Loaded only here: the sending library is server-only.
      const { dispatchPush } = await import('@/lib/push/dispatch')
      await dispatchPush(admin, entries)
    } catch (e) {
      console.error('push: could not start sending', e)
    }
  }
  try {
    await afterResponse(task)
  } catch {
    void task() // not inside a web request
  }
}

// Writes one notification per input. Best-effort and never throws: a missing
// table (migration not applied) or any write failure must not break the action
// that triggered it. Must be called with the service-role client — users have
// no insert policy. `push: false` keeps an entry in the bell only (used for
// reminders raised by the person's own page load: they are already in the app).
export async function notify(
  admin: SupabaseClient,
  inputs: NotifyInput | NotifyInput[],
  options: { push?: boolean } = {},
): Promise<void> {
  const list = (Array.isArray(inputs) ? inputs : [inputs]).filter((i) => i.userId)
  if (list.length === 0) return
  try {
    // Notifications about another person show their profile picture next to the
    // text (like Facebook). The recipient can't read other users' profiles
    // (RLS), so the picture is stored with the notification when it's written.
    const avatars = await avatarsFor(admin, list.map((i) => i.actorId))
    const rows = list.map((i) => ({
      user_id: i.userId,
      kind: i.kind,
      actor_id: i.actorId ?? null,
      booking_id: i.bookingId ?? null,
      data: { ...(i.data ?? {}), ...(i.actorId && avatars.get(i.actorId) ? { avatar: avatars.get(i.actorId) as string } : {}) },
      href: i.href,
      dedupe_key: i.dedupeKey ?? (i.once && i.bookingId ? `${i.kind}:${i.bookingId}` : null),
    }))
    const write = admin
      .from('notifications')
      .upsert(rows, { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true })
    if (options.push === false || !pushConfig()) {
      const { error } = await write
      if (error) console.error('notify: insert failed', error.message)
      return
    }
    // With duplicates ignored, only the entries that are really new come back.
    const { data, error } = await write.select(PUSH_COLUMNS)
    if (error) console.error('notify: insert failed', error.message)
    else await queuePush(admin, (data ?? []) as NotificationRow[])
  } catch (e) {
    console.error('notify: failed', e)
  }
}

// Like notify() for ONE one-shot notification, but says whether it was really new (true) or had
// already been written (false) — so a follow-up such as an email is sent exactly once, by
// whoever wrote the bell entry first. Needs `once` + `bookingId`, or a `dedupeKey`. Never throws.
export async function notifyNew(admin: SupabaseClient, input: NotifyInput): Promise<boolean> {
  const dedupe = input.dedupeKey ?? (input.once && input.bookingId ? `${input.kind}:${input.bookingId}` : null)
  if (!input.userId || !dedupe) return false
  try {
    const avatars = await avatarsFor(admin, [input.actorId])
    const { data, error } = await admin
      .from('notifications')
      .upsert(
        [{
          user_id: input.userId,
          kind: input.kind,
          actor_id: input.actorId ?? null,
          booking_id: input.bookingId ?? null,
          data: { ...(input.data ?? {}), ...(input.actorId && avatars.get(input.actorId) ? { avatar: avatars.get(input.actorId) as string } : {}) },
          href: input.href,
          dedupe_key: dedupe,
        }],
        { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true },
      )
      .select(PUSH_COLUMNS)
    if (error) {
      console.error('notifyNew: insert failed', error.message)
      return false
    }
    const added = (data ?? []) as unknown as NotificationRow[]
    if (pushConfig()) await queuePush(admin, added)
    return added.length > 0
  } catch (e) {
    console.error('notifyNew: failed', e)
    return false
  }
}

// id -> avatar_url for the people a batch of notifications is about. Never throws.
async function avatarsFor(admin: SupabaseClient, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((x): x is string => !!x)))
  if (unique.length === 0) return new Map()
  try {
    const { data } = await admin.from('profiles').select('id, avatar_url').in('id', unique)
    return new Map(
      (data ?? []).filter((p) => p.avatar_url).map((p) => [p.id as string, p.avatar_url as string]),
    )
  } catch {
    return new Map()
  }
}

// id -> full_name for a handful of profiles (service-role client; RLS hides
// other users' profiles from a normal session).
export async function profileNames(admin: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  if (unique.length === 0) return new Map()
  try {
    const { data } = await admin.from('profiles').select('id, full_name').in('id', unique)
    return new Map((data ?? []).map((p) => [p.id as string, (p.full_name as string | null) ?? '']))
  } catch {
    return new Map()
  }
}

// A new chat message. Grouped per conversation: while the recipient hasn't read
// the earlier one, it is replaced by a single entry with a running count ("sent
// you 3 messages") instead of flooding the bell. Best-effort, never throws.
export async function notifyChatMessage(
  admin: SupabaseClient,
  input: { recipientId: string; senderId: string; conversationId: string; name: string; href: string },
): Promise<void> {
  try {
    const { data: existing } = await admin
      .from('notifications')
      .select('id, data')
      .eq('user_id', input.recipientId)
      .eq('kind', 'chat_message')
      .is('read_at', null)
      .contains('data', { conversation: input.conversationId })
      .limit(1)
    const previous = Number((existing?.[0]?.data as { count?: number } | undefined)?.count ?? 0)
    if (existing && existing.length > 0) await admin.from('notifications').delete().eq('id', existing[0].id)
    await notify(admin, {
      userId: input.recipientId,
      kind: 'chat_message',
      actorId: input.senderId,
      data: { name: input.name, conversation: input.conversationId, count: previous + 1 },
      href: input.href,
    })
  } catch (e) {
    console.error('notifyChatMessage: failed', e)
  }
}
