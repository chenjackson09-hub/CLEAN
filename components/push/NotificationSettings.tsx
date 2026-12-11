"use client";

import { useCallback, useEffect, useState } from "react";
import { disablePushOnDevice, getPushSettings, savePushPreferences, sendTestPush, type PushSettings } from "@/lib/actions/push";
import { PUSH_CATEGORIES, categoryText, type PushCategory, type PushRole } from "@/lib/push/categories";
import { openInstallGuide } from "@/lib/installState";
import { useDocLang } from "@/components/chat/useDocLang";
import { currentSubscription, pushSupport, turnOffPush, turnOnPush, type PushSupport } from "./browserPush";
import { neverInvite } from "./inviteSnooze";

const STRINGS = {
  en: {
    title: "Notifications",
    intro: "Choose what Cindy sends to your phone or computer. Everything also stays under the bell.",
    loading: "Loading…",
    unavailable: "Phone notifications aren’t available for your account yet.",
    unsupported: "This browser can’t show notifications from Cindy. Everything else works as usual.",
    install: "On iPhone and iPad, first add Cindy to your Home Screen. Then open it from there and turn notifications on here.",
    installHow: "Show me how",
    blocked: "Notifications are blocked for Cindy on this device. Allow them in your phone’s or browser’s settings, then come back here.",
    device: "This device",
    deviceHint: "Receive notifications here",
    all: "All notifications",
    allHint: "For your account, on every device",
    on: "On",
    off: "Off",
    notAllowed: "Notifications were not allowed.",
    failed: "That didn’t work. Please try again.",
    test: "Send me a test",
    testSent: "Sent. It should appear in a few seconds.",
    note: "Delivery isn’t guaranteed: your phone’s settings, battery saving or connection can delay or hide a notification.",
  },
  he: {
    title: "התראות",
    intro: "בחרו מה Cindy שולחת לטלפון או למחשב. הכול נשמר גם בפעמון.",
    loading: "טוען…",
    unavailable: "התראות לטלפון עדיין לא זמינות בחשבון שלכם.",
    unsupported: "הדפדפן הזה לא יכול להציג התראות מ-Cindy. כל השאר עובד כרגיל.",
    install: "באייפון ובאייפד מוסיפים קודם את Cindy למסך הבית. אחר כך פותחים משם ומפעילים התראות כאן.",
    installHow: "איך עושים את זה",
    blocked: "ההתראות מ-Cindy חסומות במכשיר הזה. אפשרו אותן בהגדרות הטלפון או הדפדפן וחזרו לכאן.",
    device: "המכשיר הזה",
    deviceHint: "קבלת התראות כאן",
    all: "כל ההתראות",
    allHint: "לחשבון שלכם, בכל המכשירים",
    on: "פועל",
    off: "כבוי",
    notAllowed: "ההתראות לא אושרו.",
    failed: "זה לא הצליח. נסו שוב.",
    test: "שליחת התראת בדיקה",
    testSent: "נשלחה. היא אמורה להופיע בתוך כמה שניות.",
    note: "אין הבטחה שהתראה תגיע: הגדרות הטלפון, חיסכון בסוללה או החיבור עלולים לעכב או להסתיר אותה.",
  },
} as const;

function Row({ title, hint, checked, disabled, words, onChange }: {
  title: string; hint: string; checked: boolean; disabled?: boolean; words: { on: string; off: string }; onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      className="flex w-full items-center justify-between gap-4 border-b border-gray-200 py-3.5 text-start disabled:opacity-50"
    >
      <span className="min-w-0">
        <span className="block text-base font-bold text-gray-900">{title}</span>
        <span className="block text-sm text-gray-500">{hint}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <span aria-hidden="true" className="text-sm text-gray-500">{checked ? words.on : words.off}</span>
        <span aria-hidden="true" className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${checked ? "justify-end bg-blue-600" : "justify-start bg-gray-300"}`}>
          <span className="h-5 w-5 rounded-full bg-white" />
        </span>
      </span>
    </button>
  );
}

export default function NotificationSettings({ userId, role }: { userId: string; role: PushRole }) {
  const lang = useDocLang();
  const s = STRINGS[lang];
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"notAllowed" | "failed" | "testSent" | null>(null);

  const load = useCallback(async () => {
    const found = pushSupport();
    let endpoint: string | null = null;
    if (found === "supported") {
      setPermission(Notification.permission);
      endpoint = (await currentSubscription().catch(() => null))?.endpoint ?? null;
    }
    const next = await getPushSettings(endpoint, document.documentElement.dir === "rtl" ? "he" : "en");
    setSupport(found);
    setSettings(next);
  }, []);

  useEffect(() => {
    void load().catch(() => setSettings({ available: false }));
    // Someone who allows notifications in the phone's settings comes straight back to this
    // screen, so look again instead of still saying they are blocked.
    const back = () => {
      if (document.visibilityState !== "visible") return;
      setMessage((shown) => (shown === "notAllowed" ? null : shown));
      void load().catch(() => {});
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  async function toggleDevice() {
    if (!settings?.available || busy) return;
    setBusy(true);
    setMessage(null);
    if (settings.thisDevice && permission === "granted") {
      if (await turnOffPush(userId, disablePushOnDevice)) {
        neverInvite(userId); // their own choice: the pop-up mustn't ask again here
        setSettings({ ...settings, thisDevice: false });
      } else setMessage("failed");
    } else {
      const result = await turnOnPush(userId, settings.publicKey, lang);
      setPermission(Notification.permission);
      // "On" is shown only once both the permission and the registration succeeded.
      if (result === "on") setSettings({ ...settings, thisDevice: true, enabled: true });
      else if (result === "denied" || result === "dismissed") setMessage("notAllowed");
      else setMessage("failed");
    }
    setBusy(false);
  }

  // Shows the choice at once and puts it back if saving fails.
  async function save(changes: { enabled?: boolean; disabled?: PushCategory[] }) {
    if (!settings?.available) return;
    const before = settings;
    setMessage(null);
    setSettings({ ...settings, ...changes });
    const result = await savePushPreferences(changes).catch(() => ({ error: "failed" as const }));
    if ("error" in result) {
      setSettings(before);
      setMessage("failed");
    }
  }

  // Only offered while push is limited to test accounts.
  async function test() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const endpoint = (await currentSubscription().catch(() => null))?.endpoint;
    const result = endpoint ? await sendTestPush(endpoint, lang).catch(() => ({ error: "failed" as const })) : { error: "failed" as const };
    setMessage("error" in result ? "failed" : "testSent");
    setBusy(false);
  }

  const words = { on: s.on, off: s.off };

  return (
    <div className="mx-auto max-w-lg">
      <h1 className="text-xl font-bold text-gray-900">{s.title}</h1>
      {!settings ? (
        <p className="mt-3 text-sm text-gray-500">{s.loading}</p>
      ) : !settings.available ? (
        <p className="mt-3 text-base text-gray-700">{s.unavailable}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-gray-500">{s.intro}</p>
          <div className="mt-3">
            {support === "supported" && permission !== "denied" && (
              <Row title={s.device} hint={s.deviceHint} words={words} disabled={busy} checked={settings.thisDevice && permission === "granted"} onChange={toggleDevice} />
            )}
            {support === "supported" && permission === "denied" && <p className="border-b border-gray-200 py-3.5 text-sm text-gray-700">{s.blocked}</p>}
            {support === "unsupported" && <p className="border-b border-gray-200 py-3.5 text-sm text-gray-700">{s.unsupported}</p>}
            {support === "ios-needs-install" && (
              <div className="border-b border-gray-200 py-3.5">
                <p className="text-sm text-gray-700">{s.install}</p>
                <button type="button" onClick={openInstallGuide} className="mt-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white">{s.installHow}</button>
              </div>
            )}
            {settings.canTest && settings.thisDevice && permission === "granted" && (
              <div className="border-b border-gray-200 py-3">
                <button type="button" onClick={test} disabled={busy} className="rounded-lg border border-field bg-white px-4 py-2 text-sm font-bold text-gray-900 hover:bg-gray-100 disabled:opacity-50">
                  {s.test}
                </button>
              </div>
            )}
            {message && (
              <p role={message === "testSent" ? "status" : "alert"} className={`pt-2 text-sm ${message === "testSent" ? "text-green-800" : "text-red-600"}`}>{s[message]}</p>
            )}
            <Row title={s.all} hint={s.allHint} words={words} checked={settings.enabled} onChange={() => save({ enabled: !settings.enabled })} />
            {PUSH_CATEGORIES[role].map((category) => {
              const on = !settings.disabled.includes(category);
              const text = categoryText(role, category, lang);
              return (
                <Row
                  key={category}
                  title={text.title}
                  hint={text.hint}
                  words={words}
                  disabled={!settings.enabled}
                  checked={settings.enabled && on}
                  onChange={() => save({ disabled: on ? [...settings.disabled, category] : settings.disabled.filter((c) => c !== category) })}
                />
              );
            })}
          </div>
          <p className="mt-3 text-sm text-gray-500">{s.note}</p>
        </>
      )}
    </div>
  );
}
