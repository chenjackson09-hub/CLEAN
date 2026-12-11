"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { getPushSettings } from "@/lib/actions/push";
import { installCardDismissed, openInstallGuide, useInstall, wasInstalledHere } from "@/lib/installState";
import { installHintFor } from "@/lib/pwa";
import type { PushRole } from "@/lib/push/categories";
import { useDocLang } from "@/components/chat/useDocLang";
import { pushSupport, turnedOnHere, turnOnPush, type PushSupport } from "./browserPush";
import { inviteSnoozed, snoozeInvite } from "./inviteSnooze";

// A pop-up inviting a host or cleaner to turn notifications on, on whichever page they are on.
// It never asks the browser for permission by itself: only the button does. Not shown while
// the install card is up, to anyone who blocked notifications, already has them on here, or
// switched all notifications off.

// Pages where it would get in the way: the notification settings themselves, and addresses
// that open one particular booking, request or day on top of the page.
const SETTINGS_PAGES = ["/profile/notifications", "/cleaner/notifications"];
const OPENS_SOMETHING = ["booking", "host", "day", "rebook", "welcome"];

const STRINGS = {
  en: {
    host: "Don’t miss an answer",
    cleaner: "Don’t miss a request",
    on: "Turn on notifications",
    later: "Maybe later",
    done: "Notifications are on.",
    failed: "That didn’t work. Please try again.",
    ok: "OK",
  },
  he: {
    host: "לא לפספס תשובה",
    cleaner: "לא לפספס בקשה",
    on: "הפעלת התראות",
    later: "אולי אחר כך",
    done: "ההתראות פועלות.",
    failed: "זה לא הצליח. נסו שוב.",
    ok: "אישור",
  },
} as const;

// What this device could do for this account, or null when there is nothing to offer here.
function offerable(userId: string): PushSupport | null {
  const support = pushSupport();
  if (support === "unsupported") return null;
  // On an iPhone that already added Cindy, notifications are turned on inside that app.
  if (support === "ios-needs-install") return wasInstalledHere() ? null : support;
  if (Notification.permission === "default") return support;
  // Allowed on this device, but this account never turned them on here (another one did).
  return Notification.permission === "granted" && !turnedOnHere(userId) ? support : null;
}

type DialogProps = {
  role: PushRole;
  lang: "en" | "he";
  state: "ask" | "busy" | "done" | "failed";
  onTurnOn: () => void;
  onLater: () => void;
  onClose: () => void;
};

export function InviteDialog({ role, lang, state, onTurnOn, onLater, onClose }: DialogProps) {
  const s = STRINGS[lang];
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-6"
      onKeyDown={(e) => e.key === "Escape" && (state === "done" ? onClose() : onLater())}
    >
      <div role="dialog" aria-modal="true" aria-label={s[role]} className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-md">
        {state === "done" ? (
          <>
            <p role="status" className="text-lg font-bold text-green-800">{s.done}</p>
            <button type="button" autoFocus onClick={onClose} className="mt-5 w-full rounded-lg bg-blue-600 px-4 py-3 text-base font-bold text-white hover:bg-blue-700">
              {s.ok}
            </button>
          </>
        ) : (
          <>
            <p className="text-lg font-bold text-gray-900">{s[role]}</p>
            <button type="button" autoFocus onClick={onTurnOn} disabled={state === "busy"} className="mt-5 w-full rounded-lg bg-blue-600 px-4 py-3 text-base font-bold text-white hover:bg-blue-700 disabled:opacity-50">
              {s.on}
            </button>
            <button type="button" onClick={onLater} className="mt-3 w-full py-2 text-sm text-gray-700 underline">
              {s.later}
            </button>
            {state === "failed" && <p role="alert" className="mt-2 text-sm text-red-600">{s.failed}</p>}
          </>
        )}
      </div>
    </div>
  );
}

export default function PushInvite({ userId, publicKey, role }: { userId: string; publicKey: string; role: PushRole }) {
  const pathname = usePathname();
  const lang = useDocLang();
  const [offer, setOffer] = useState<PushSupport | null>(null);
  const [state, setState] = useState<DialogProps["state"]>("ask");
  const install = useInstall();
  // One invitation at a time: wait while the "add to Home Screen" card is up.
  const installCardUp = !install.ready || installHintFor({ ...install, dismissed: installCardDismissed() }) !== "none";

  useEffect(() => {
    let current = true;
    setOffer(null);
    setState("ask");
    if (SETTINGS_PAGES.includes(pathname) || installCardUp || inviteSnoozed(userId)) return;
    const query = new URLSearchParams(window.location.search);
    if (OPENS_SOMETHING.some((name) => query.has(name))) return;
    const found = offerable(userId);
    if (!found) return;
    // Only when the account can use push and hasn't switched everything off.
    getPushSettings(null, document.documentElement.dir === "rtl" ? "he" : "en")
      .then((settings) => {
        if (current && settings.available && settings.enabled) setOffer(found);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [pathname, installCardUp, userId]);

  if (!offer) return null;

  function later() {
    snoozeInvite(userId);
    setOffer(null);
  }

  async function turnOn() {
    if (offer === "ios-needs-install") {
      later(); // the pop-up would cover the install steps
      return openInstallGuide();
    }
    setState("busy");
    // Nothing is awaited before this: the permission question has to follow the tap.
    const result = await turnOnPush(userId, publicKey, lang);
    if (result === "on") setState("done");
    else if (result === "failed") setState("failed");
    else {
      if (result === "dismissed") snoozeInvite(userId);
      setOffer(null);
    }
  }

  return <InviteDialog role={role} lang={lang} state={state} onTurnOn={turnOn} onLater={later} onClose={() => setOffer(null)} />;
}
