import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { signOut } from "../(auth)/actions";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import CustomerNav from "./CustomerNav";
import RealtimeCustomerBookings from "./RealtimeCustomerBookings";
import HelpWidget from "@/components/HelpWidget";
import { sendReminders } from "@/lib/reminders";
import { afterResponse } from "@/lib/afterResponse";
import AutoRefresh from "@/components/AutoRefresh";
import FinishProfileBanner from "@/components/FinishProfileBanner";
import InstallPrompt from "@/components/InstallPrompt";
import { isOwnSignupUnfinished } from "@/lib/onboarding/unfinished";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCalendarOffers } from "@/lib/calendarOffers";
import { CalendarPrompt } from "@/components/CalendarPrompt";
import PushDeviceSync from "@/components/push/PushDeviceSync";
import PushOpened from "@/components/push/PushOpened";
import PushInvite from "@/components/push/PushInvite";
import { pushPublicKeyFor } from "@/lib/push/config";

export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const [user, supabase] = await Promise.all([getCurrentUser(), createClient()])
  if (!user) redirect("/login")

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role, avatar_url")
    .eq("id", user.id)
    .single()

  // Admins are let in too, but only as far as middleware's ADMIN_READABLE_CUSTOMER_PATHS
  // allows (currently just /cleaners/[id]) — the admin panel links a cleaner's row
  // straight to the exact profile a customer sees, so this defense-in-depth check
  // (mirroring admin/layout.tsx's own) has to allow that role through too.
  if (!profile || (profile.role !== "customer" && profile.role !== "admin")) redirect("/login")

  // The reminders only add bell entries, so they run after the page has been sent.
  if (profile.role === "customer") await afterResponse(() => sendReminders(user.id, "host"))

  // Count bookings a cleaner accepted since the customer last opened /bookings,
  // to show a red badge on the Bookings nav item (cleared on visit).
  const seenAt = (await cookies()).get("bookings_seen_at")?.value
  let acceptedQuery = supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("customer_id", user.id)
    .eq("status", "accepted")
  if (seenAt) acceptedQuery = acceptedQuery.gt("responded_at", seenAt)
  const [{ count: acceptedCount }, signupUnfinished, calendarOffers] = await Promise.all([
    acceptedQuery,
    profile.role === "customer" ? isOwnSignupUnfinished(supabase, user.id) : Promise.resolve(false),
    profile.role === "customer" ? fetchCalendarOffers(createAdminClient(), user.id) : Promise.resolve([]),
  ])

  // Phone notifications, only for accounts they are switched on for (see lib/push/config).
  const pushKey = profile.role === "customer" ? pushPublicKeyFor(user.email) : null

  return (
    <div className="min-h-screen bg-white">
      <RealtimeCustomerBookings customerId={user.id} />
      <CustomerNav
        signOut={signOut}
        userId={user.id}
        userName={profile.full_name ?? user.email ?? ""}
        avatarUrl={profile.avatar_url ?? null}
        acceptedCount={acceptedCount ?? 0}
        showNotifications={!!pushKey}
      />
      <main className="px-3 pb-[calc(1rem+var(--sab))] pt-28 sm:px-8 sm:pb-8">
        <InstallPrompt />
        {signupUnfinished && <FinishProfileBanner href="/register/customer" />}
        {pushKey && !signupUnfinished && <PushInvite userId={user.id} publicKey={pushKey} role="host" />}
        {children}
      </main>
      <CalendarPrompt offers={calendarOffers} />
      <AutoRefresh />
      {pushKey && <PushDeviceSync userId={user.id} publicKey={pushKey} />}
      {pushKey && <PushOpened />}
      <HelpWidget />
    </div>
  )
}
