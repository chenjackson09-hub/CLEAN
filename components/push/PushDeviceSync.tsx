"use client";

import { useEffect } from "react";
import { checkPushDevice } from "@/lib/actions/push";
import { currentSubscription, pushSupport, registerDevice, turnedOnHere } from "./browserPush";

// Runs quietly when the signed-in app opens, and never asks for anything:
// keeps this browser's registration if it is this account's, drops it if it belongs to
// someone else, and brings it back for the same person after they sign in again.
export default function PushDeviceSync({ userId, publicKey }: { userId: string; publicKey: string }) {
  useEffect(() => {
    const language = () => (document.documentElement.dir === "rtl" ? "he" : "en");
    async function sync() {
      if (pushSupport() !== "supported" || Notification.permission !== "granted") return;
      const subscription = await currentSubscription();
      const mine = turnedOnHere(userId);
      if (subscription) {
        const { registered } = await checkPushDevice(subscription.endpoint, language());
        if (registered) return;
        if (!mine) {
          await subscription.unsubscribe();
          return;
        }
      }
      if (mine) await registerDevice(userId, publicKey, language(), true);
    }
    const run = () => void sync().catch(() => {});
    run();
    // Messages follow the app's language.
    const watcher = new MutationObserver(run);
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["dir"] });
    return () => watcher.disconnect();
  }, [userId, publicKey]);
  return null;
}
