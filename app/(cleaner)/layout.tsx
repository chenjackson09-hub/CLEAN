import { Suspense } from "react";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { signOut } from "../(auth)/actions";
import { declineExpiredRequests } from "@/lib/expireRequests";
import { sendReminders } from "@/lib/reminders";
import { afterResponse } from "@/lib/afterResponse";
import NavLinks from "./NavLinks";
import { StatusBadge } from "./StatusBadge";
import HelpWidget from "@/components/HelpWidget";
import AutoRefresh from "@/components/AutoRefresh";
import FinishProfileBanner from "@/components/FinishProfileBanner";
import InstallPrompt from "@/components/InstallPrompt";
import { isOwnSignupUnfinished } from "@/lib/onboarding/unfinished";
import PushDeviceSync from "@/components/push/PushDeviceSync";
import PushOpened from "@/components/push/PushOpened";
import PushInvite from "@/components/push/PushInvite";
import { pushPublicKeyFor } from "@/lib/push/config";

export default async function CleanerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const supabase = await createClient();
  const now = new Date().toISOString();

  // Resolve any requests that expired without a response before counting.
  await declineExpiredRequests(user.id);
  // The reminders only add bell entries, so they run after the page has been sent.
  await afterResponse(() => sendReminders(user.id, "cleaner"));

  const [{ data: profile }, { count: pendingCount }, signupUnfinished] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, role, avatar_url")
      .eq("id", user.id)
      .single<{ full_name: string | null; role: string | null; avatar_url: string | null }>(),
    supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("cleaner_id", user.id)
      .eq("status", "pending")
      .gt("response_deadline", now),
    isOwnSignupUnfinished(supabase, user.id),
  ]);

  if (!profile || profile.role !== "cleaner") redirect("/login");

  // Phone notifications, only for accounts they are switched on for (see lib/push/config).
  const pushKey = pushPublicKeyFor(user.email);

  return (
    <div className="min-h-screen bg-white">
      <NavLinks
        signOut={signOut}
        userId={user.id}
        userName={profile.full_name ?? user.email ?? ""}
        avatarUrl={profile.avatar_url}
        pendingCount={pendingCount ?? 0}
        showNotifications={!!pushKey}
        statusBadge={
          <Suspense>
            <StatusBadge userId={user.id} />
          </Suspense>
        }
      />
      <main className="relative p-3 pt-28 pb-[calc(0.75rem+var(--sab))]">
        <InstallPrompt />
        {signupUnfinished && <FinishProfileBanner href="/register/cleaner" />}
        {pushKey && !signupUnfinished && <PushInvite userId={user.id} publicKey={pushKey} role="cleaner" />}
        {children}
      </main>
      <AutoRefresh />
      {pushKey && <PushDeviceSync userId={user.id} publicKey={pushKey} />}
      {pushKey && <PushOpened />}
      <HelpWidget />
    </div>
  );
}
