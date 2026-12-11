"use client";

import { enablePushOnDevice } from "@/lib/actions/push";
import { isIosDevice, isIosInAppBrowser } from "@/lib/pwa";

// The browser's side of push: what this device can do, and turning it on and off.

export type PushSupport = "supported" | "ios-needs-install" | "unsupported";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const ua = navigator.userAgent;
  if (isIosDevice(ua, navigator.maxTouchPoints ?? 0)) {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    // iPhone and iPad only allow push inside the app saved to the Home Screen.
    if (!standalone) return isIosInAppBrowser(ua) ? "unsupported" : "ios-needs-install";
  }
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window ? "supported" : "unsupported";
}

// Every account that turned push on in this browser and hasn't switched it off here (ids,
// comma-separated). Each one gets it back quietly when they sign in again, and isn't asked
// a second time, even after other accounts used the same phone. Never anyone else's.
const ACCOUNTS_KEY = "cindyPushUser";
function accounts(): string[] {
  try {
    return (localStorage.getItem(ACCOUNTS_KEY) ?? "").split(",").filter(Boolean);
  } catch {
    return [];
  }
}
export function turnedOnHere(userId: string): boolean {
  return accounts().includes(userId);
}
function setTurnedOnHere(userId: string, on: boolean) {
  const others = accounts().filter((id) => id !== userId);
  try {
    localStorage.setItem(ACCOUNTS_KEY, (on ? [...others, userId] : others).join(","));
  } catch {
    /* storage unavailable */
  }
}

export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(current: ArrayBuffer | null | undefined, wanted: Uint8Array): boolean {
  if (!current) return true; // the browser doesn't say: assume it matches
  const have = new Uint8Array(current);
  return have.length === wanted.length && have.every((b, i) => b === wanted[i]);
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function withTimeout<T>(promise: Promise<T>, ms = 15_000): Promise<T> {
  return Promise.race([promise, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}

export type EnableResult = "on" | "denied" | "dismissed" | "failed";

// Registers this browser. Permission must already be granted. `quiet` is the app bringing a
// registration back by itself: it must not change the person's own choices.
export async function registerDevice(userId: string, publicKey: string, lang: "en" | "he", quiet = false): Promise<EnableResult> {
  try {
    await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    const registration = await withTimeout(navigator.serviceWorker.ready);
    const key = keyBytes(publicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription.options?.applicationServerKey, key)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await withTimeout(registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    const json = subscription.toJSON();
    const result = await enablePushOnDevice(
      { endpoint: subscription.endpoint, keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" } },
      lang,
      quiet,
    );
    if ("error" in result) {
      await subscription.unsubscribe();
      return "failed";
    }
    setTurnedOnHere(userId, true);
    return "on";
  } catch (e) {
    console.error("turning notifications on failed", e instanceof Error ? e.name : "");
    return "failed";
  }
}

// MUST be called straight from a tap: the permission question is asked before anything else.
export async function turnOnPush(userId: string, publicKey: string, lang: "en" | "he"): Promise<EnableResult> {
  let permission: NotificationPermission;
  try {
    permission = await Notification.requestPermission();
  } catch {
    return "failed";
  }
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "dismissed";
  return registerDevice(userId, publicKey, lang);
}

export async function turnOffPush(userId: string, disableOnServer: (endpoint: string) => Promise<{ success: true } | { error: string }>): Promise<boolean> {
  try {
    const subscription = await currentSubscription();
    if (subscription) {
      const result = await disableOnServer(subscription.endpoint);
      if ("error" in result) return false;
      await subscription.unsubscribe();
    }
    setTurnedOnHere(userId, false);
    return true;
  } catch (e) {
    console.error("turning notifications off failed", e instanceof Error ? e.name : "");
    return false;
  }
}
