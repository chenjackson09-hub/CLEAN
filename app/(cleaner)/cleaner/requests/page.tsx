import { getCurrentUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import RequestGroupRow, { type RequestGroup } from "./RequestGroupRow";
import type { CustomerHomeInfo } from "@/lib/bookingSummary";
import type { BookingWithCustomer } from "@/types/database";
import type { Lang } from "@/lib/lang";
import { t } from "@/lib/lang";
import { fetchCustomerAreas } from "@/lib/localities/areaNames";

export default async function RequestsPage({ searchParams }: { searchParams?: Promise<{ host?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const lang = ((await cookies()).get("lang")?.value === "he" ? "he" : "en") as Lang;

  // Use the service-role client so the embedded customer profile (name, avatar)
  // is readable — the "users manage own profile" RLS policy otherwise hides the
  // customer's profile row from the cleaner. The explicit `cleaner_id = user.id`
  // filter still scopes results to this cleaner's requests.
  const supabase = createAdminClient();
  const now = new Date().toISOString();

  const [{ data: pending }, { data: cleanerRow }] = await Promise.all([
    supabase
      .from("bookings")
      .select("*, profiles!customer_id(full_name, avatar_url)")
      .eq("cleaner_id", user.id)
      .eq("status", "pending")
      .gt("response_deadline", now)
      .order("scheduled_date", { ascending: true })
      .order("scheduled_start", { ascending: true })
      .returns<BookingWithCustomer[]>(),
    supabase.from("cleaners").select("hourly_rate").eq("id", user.id).single<{ hourly_rate: number | null }>(),
  ]);
  const hourlyRate = cleanerRow?.hourly_rate ?? null;

  // Home/pet info for the request's "Your home"/"Pets" rows — read live from each
  // requesting customer's profile (see migration 0029: it isn't snapshotted).
  const customerIds = Array.from(new Set((pending ?? []).map((b) => b.customer_id)));
  const { data: homeRows } = customerIds.length
    ? await supabase
        .from("customers")
        .select("id, dwelling_type, bedrooms, num_rooms, bathrooms, pet_types, num_pets")
        .in("id", customerIds)
        .returns<(CustomerHomeInfo & { id: string })[]>()
    : { data: [] as (CustomerHomeInfo & { id: string })[] };
  const homeInfoMap = new Map((homeRows ?? []).map((r) => [r.id, r]));
  // Each host's general area (chosen town, never the street) for the calendar event offered once a
  // request is accepted.
  const areaMap = await fetchCustomerAreas(supabase, customerIds);

  if (!pending || pending.length === 0) {
    return (
      <div className="max-w-md mx-auto pt-24 flex flex-col items-center text-center px-4">
        <div className="text-5xl mb-4">📬</div>
        <p className="text-lg font-semibold text-gray-800">{t(lang, "req_empty")}</p>
        <p className="mt-1 text-base text-gray-500">{t(lang, "req_empty_hint")}</p>
        <Link
          href="/cleaner/availability"
          className="mt-5 inline-flex items-center rounded-xl bg-blue-600 px-5 py-2.5 text-base font-semibold text-white hover:bg-blue-700 transition-colors"
        >
          {t(lang, "req_empty_cta")}
        </Link>
      </div>
    );
  }

  // One entry per host and need: a host who opened several candidate days for one
  // clean sent one request per day (same clean_group_id; ungrouped requests from
  // the same host are one need too, which is also how accepting one closes the
  // rest). The soonest day comes first, so groups are ordered by it.
  const groups = new Map<string, RequestGroup>();
  for (const booking of pending) {
    const b = { ...booking, area: areaMap.get(booking.customer_id) ?? null };
    const key = `${b.customer_id}:${b.clean_group_id ?? ""}`;
    const group = groups.get(key) ?? {
      key,
      customerId: b.customer_id,
      name: b.profiles?.full_name ?? t(lang, "req_customer"),
      avatarUrl: b.profiles?.avatar_url ?? null,
      bookings: [],
    };
    group.bookings.push(b);
    groups.set(key, group);
  }
  const list = Array.from(groups.values());
  // Opened from a notification (?host=<id>): that host's request is shown straight away. Only
  // this cleaner's own pending requests are listed, so any other id opens nothing.
  const linkedHost = (await searchParams)?.host;
  const openKey = linkedHost ? list.find((g) => g.customerId === linkedHost)?.key : undefined;

  return (
    <div className="max-w-3xl mx-auto px-2 sm:px-0 pt-4">
      <h1 className="text-[26px] leading-tight font-bold tracking-tight text-gray-900">{t(lang, "req_title")}</h1>
      <p className="text-sm text-gray-500 mb-6">{t(lang, "req_subtitle")}</p>

      <h2 className="flex items-center gap-1.5 mb-1.5 text-[15px] font-bold text-gray-900">
        {t(lang, "req_awaiting")}
        <span className="font-normal text-gray-500">({list.length})</span>
      </h2>
      <div className="border-y border-gray-200 divide-y divide-gray-200">
        {list.map((g) => (
          <RequestGroupRow key={g.key} group={g} homeInfo={homeInfoMap.get(g.customerId) ?? null} hourlyRate={hourlyRate} initiallyOpen={g.key === openKey} />
        ))}
      </div>
    </div>
  );
}
