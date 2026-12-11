"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushConfig, pushPublicKeyFor } from "@/lib/push/config";
import { sendPush } from "@/lib/push/send";
import {
  claimCheck,
  findDevice,
  loadPreferences,
  removeAllDevices,
  removeDevice,
  saveDevice,
  storePreferences,
  type BrowserSubscription,
  type PushPreferences,
} from "@/lib/push/devices";
import { forgetDeviceCookie, rememberDevice } from "@/lib/push/deviceCookie";

// What a signed-in person can do with push on their own account. The account always comes
// from the session. Turning things on needs push to be available to the account; removing
// a device always works.

async function sessionUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

async function eligibleUser() {
  const user = await sessionUser();
  const publicKey = user ? pushPublicKeyFor(user.email) : null;
  return user && publicKey ? { user, publicKey } : null;
}

export type PushSettings =
  | { available: false }
  | ({ available: true; publicKey: string; thisDevice: boolean; canTest: boolean } & PushPreferences);

export async function getPushSettings(endpoint: string | null, lang: "en" | "he"): Promise<PushSettings> {
  try {
    const who = await eligibleUser();
    if (!who) return { available: false };
    const admin = createAdminClient();
    const preferences = await loadPreferences(admin, who.user.id);
    if (!preferences) return { available: false };
    const device = endpoint ? await claimCheck(admin, who.user.id, endpoint, lang) : null;
    if (device) await rememberDevice(device.id);
    const canTest = pushConfig()?.mode === "test";
    return { available: true, publicKey: who.publicKey, thisDevice: !!device, canTest, ...preferences };
  } catch (e) {
    console.error("push: could not read settings", e);
    return { available: false };
  }
}

// Registers this browser. When the person turned it on themselves, that also turns the main
// switch on; when the app is only bringing it back (`quiet`), their choices stay as they are.
// The choices per type are never changed here.
export async function enablePushOnDevice(
  subscription: BrowserSubscription,
  lang: "en" | "he",
  quiet = false,
): Promise<{ success: true } | { error: "unavailable" | "failed" }> {
  try {
    const who = await eligibleUser();
    if (!who) return { error: "unavailable" };
    const admin = createAdminClient();
    const id = await saveDevice(admin, who.user.id, subscription, lang);
    if (!id) return { error: "failed" };
    if (!quiet) await storePreferences(admin, who.user.id, { enabled: true });
    await rememberDevice(id);
    return { success: true };
  } catch (e) {
    console.error("push: could not turn on", e);
    return { error: "failed" };
  }
}

// Called when the app opens: keeps a registration that is this account's, drops one that isn't.
export async function checkPushDevice(endpoint: string, lang: "en" | "he"): Promise<{ registered: boolean }> {
  try {
    const who = await eligibleUser();
    if (!who) return { registered: false };
    const device = await claimCheck(createAdminClient(), who.user.id, endpoint, lang);
    if (device) await rememberDevice(device.id);
    return { registered: !!device };
  } catch (e) {
    console.error("push: could not check the device", e);
    return { registered: true }; // unsure: change nothing
  }
}

export async function disablePushOnDevice(endpoint: string): Promise<{ success: true } | { error: "failed" }> {
  try {
    const user = await sessionUser();
    if (!user) return { error: "failed" };
    await removeDevice(createAdminClient(), user.id, { endpoint });
    await forgetDeviceCookie();
    return { success: true };
  } catch (e) {
    console.error("push: could not turn off", e);
    return { error: "failed" };
  }
}

export async function savePushPreferences(changes: Partial<PushPreferences>): Promise<{ success: true } | { error: "failed" }> {
  try {
    const who = await eligibleUser();
    if (!who) return { error: "failed" };
    const clean: Partial<PushPreferences> = {};
    if (typeof changes?.enabled === "boolean") clean.enabled = changes.enabled;
    if (Array.isArray(changes?.disabled)) clean.disabled = changes.disabled;
    return (await storePreferences(createAdminClient(), who.user.id, clean)) ? { success: true } : { error: "failed" };
  } catch (e) {
    console.error("push: could not save settings", e);
    return { error: "failed" };
  }
}

// "Send me a test": only while push is limited to test accounts, and only to the asker's
// own registration of this browser.
export async function sendTestPush(endpoint: string, lang: "en" | "he"): Promise<{ success: true } | { error: "failed" }> {
  try {
    const who = await eligibleUser();
    const config = pushConfig();
    if (!who || config?.mode !== "test") return { error: "failed" };
    const admin = createAdminClient();
    const device = await findDevice(admin, who.user.id, endpoint);
    if (!device) return { error: "failed" };
    const { data: profile } = await admin.from("profiles").select("role").eq("id", who.user.id).maybeSingle<{ role: string }>();
    const outcome = await sendPush(
      config,
      device,
      {
        title: lang === "he" ? "בדיקה מ-Cindy" : "Cindy test",
        body: lang === "he" ? "ההתראות פועלות במכשיר הזה." : "Notifications are working on this device.",
        url: `${config.origin}${profile?.role === "cleaner" ? "/cleaner/notifications" : "/profile/notifications"}`,
        tag: "test",
        lang,
      },
      { ttlSeconds: 600, urgency: "high" },
    );
    if (outcome.status === "sent") return { success: true };
    if (outcome.status === "gone") await removeDevice(admin, who.user.id, { endpoint });
    else console.error("push: the test message was not accepted", outcome.code);
    return { error: "failed" };
  } catch (e) {
    console.error("push: could not send a test", e);
    return { error: "failed" };
  }
}

// After a password reset: every device has to be turned on again by signing in on it.
export async function removeAllMyPushDevices(): Promise<void> {
  try {
    const user = await sessionUser();
    if (!user) return;
    await removeAllDevices(createAdminClient(), user.id);
    await forgetDeviceCookie();
  } catch (e) {
    console.error("push: could not remove devices", e);
  }
}
