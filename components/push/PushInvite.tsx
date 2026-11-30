"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { getPushSettings } from "@/lib/actions/push";
import { installCardDismissed, openInstallGuide, useInstall, wasInstalledHere } from "@/lib/installState";
import { installHintFor } from "@/lib/pwa";
import type { PushRole } from "@/lib/push/categories";
import { useDocLang } from "@/components/chat/useDocLang";
import { pushSupport, turnOnPush, type PushSupport } from "./browserPush";
import { inviteSnoozed, snoozeInvite } from "./inviteSnooze";

// A small invitation to turn notifications on, on the two main pages of each side. It never
// asks the browser for permission by itself: only the button does. Not shown while the
// install card is up, to anyone who blocked or already allowed notifications, or to someone
// who switched all notifications off.

const PAGES: Record<PushRole, string[]> = {
  host: ["/home", "/bookings"],
  cleaner: ["/cleaner/availability", "/cleaner/requests"],
};

const STRINGS = {
  en: {
    host: "Don’t miss an answer",
    cleaner: "Don’t miss a request",
    on: "Turn on notifications",
    later: "Maybe later",
    done: "Notifications are on.",
    failed: "That didn’t work. Please try again.",
  },
  he: {
    host: "לא לפספס תשובה",
    cleaner: "לא לפספס בקשה",
    on: "הפעלת התראות",
    later: "אולי אחר כך",
    done: "ההתראות פועלות.",
    failed: "זה לא הצליח. נסו שוב.",
  },
} as const;

// What this device could do, or null when there is nothing to offer here.
function offerable(): PushSupport | null {
  const support = pushSupport();
  if (support === "unsupported") return null;
  // On an iPhone that already added Cindy, notifications are turned on inside that app.
  if (support === "ios-needs-install") return wasInstalledHere() ? null : support;
  return Notification.permission === "default" ? support : null;
}

export default function PushInvite({ userId, publicKey, role }: { userId: string; publicKey: string; role: PushRole }) {
  const pathname = usePathname();
  const lang = useDocLang();
  const s = STRINGS[lang];
  const [offer, setOffer] = useState<PushSupport | null>(null);
  const [state, setState] = useState<"ask" | "busy" | "done" | "failed">("ask");
  const here = PAGES[role].includes(pathname);
  const install = useInstall();
  // One invitation at a time: wait while the "add to Home Screen" card is up.
  const installCardUp = !install.ready || installHintFor({ ...install, dismissed: installCardDismissed() }) !== "none";

  useEffect(() => {
    let current = true;
    setOffer(null);
    setState("ask");
    if (!here || installCardUp || inviteSnoozed()) return;
    const found = offerable();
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
  }, [here, pathname, installCardUp]);

  if (!here || !offer) return null;

  async function turnOn() {
    if (offer === "ios-needs-install") return openInstallGuide();
    setState("busy");
    // Nothing is awaited before this: the permission question has to follow the tap.
    const result = await turnOnPush(userId, publicKey, lang);
    if (result === "on") setState("done");
    else if (result === "failed") setState("failed");
    else {
      if (result === "dismissed") snoozeInvite();
      setOffer(null);
    }
  }

  function later() {
    snoozeInvite();
    setOffer(null);
  }

  if (state === "done") {
    return (
      <p role="status" className="mb-3 rounded-xl border border-gray-200 px-4 py-3 text-sm font-bold text-green-800">
        {s.done}
      </p>
    );
  }

  return (
    <section aria-label={s.on} className="mb-3 rounded-xl border border-gray-200 px-4 py-3">
      <p className="text-base font-bold text-gray-900">{s[role]}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={turnOn} disabled={state === "busy"} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">
          {s.on}
        </button>
        <button type="button" onClick={later} className="py-1 text-sm text-gray-700 underline">
          {s.later}
        </button>
      </div>
      {state === "failed" && <p role="alert" className="mt-2 text-sm text-red-600">{s.failed}</p>}
    </section>
  );
}
