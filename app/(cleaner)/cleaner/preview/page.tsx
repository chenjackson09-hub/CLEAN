import { fetchCleanerReviews } from "@/lib/cleanerReviews";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { CleanerProfile } from "@/app/(customer)/cleaners/[id]/CleanerProfile";
import type { Profile, Cleaner } from "@/types/database";
import type { CleanerResult } from "@/lib/types/cleaner";
import type { Lang } from "@/lib/lang";
import { t } from "@/lib/lang";
import { computeProfileMissing, profileCompletionPct } from "@/lib/profileCompleteness";
import { ageFromBirthdate } from "@/lib/age";
import { extractArea } from "@/lib/bookingArea";
import { fetchCleanerAreas } from "@/lib/localities/areaNames";
import { fetchCindyVerified } from "@/lib/cindyVerified";
import { createAdminClient } from "@/lib/supabase/admin";

// The cleaner's preview is the customer-facing profile, one-to-one. It reuses the
// same <CleanerProfile> shell and only overrides what's preview-specific: no
// booking section at all (bookingDisabled — a cleaner can't book themselves) and
// the completeness bar/edit pencil. The zoomable avatar + gallery are the default
// in CleanerProfile, shared by both.
export default async function PreviewPage() {
  const [user, supabase] = await Promise.all([getCurrentUser(), createClient()]);
  if (!user) redirect("/login");

  const lang = ((await cookies()).get("lang")?.value === "he" ? "he" : "en") as Lang;
  const today = new Date().toISOString().split("T")[0];

  const [
    { data: profile },
    { data: cleaner },
    { data: galleryRows },
    { data: weeklyAvailability },
    { data: dateAvailability },
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single<Profile>(),
    supabase.from("cleaners").select("*").eq("id", user.id).single<Cleaner>(),
    supabase
      .from("cleaner_gallery")
      .select("photo_url")
      .eq("cleaner_id", user.id)
      .order("id", { ascending: true }),
    supabase
      .from("cleaner_weekly_availability")
      .select("day_of_week, start_time, end_time")
      .eq("cleaner_id", user.id),
    supabase
      .from("cleaner_availability")
      .select("date, start_time, end_time")
      .eq("cleaner_id", user.id)
      .gte("date", today),
  ]);

  const fullName = profile?.full_name ?? t(lang, "prev_no_name");
  const gallery = (galleryRows ?? []).map((r) => r.photo_url as string);

  // Same completeness bar the cleaner sees on their own editable profile
  // (ProfileView.tsx) — shown here too so it's visible on the exact layout a
  // customer would see, with "Edit" routing back to /cleaner/profile.
  const missing = computeProfileMissing((k) => t(lang, k), cleaner, profile);
  const completionPct = profileCompletionPct(missing.length);
  const missingSummary = missing.length > 0 ? t(lang, "prof_still_missing").replace("{list}", missing.join(", ")) : undefined;

  const town = (await fetchCleanerAreas(createAdminClient(), [user.id])).get(user.id);
  const cleanerResult: CleanerResult = {
    id: user.id,
    full_name: fullName,
    avatar_url: profile?.avatar_url ?? null,
    bio: cleaner?.bio ?? "",
    service_types: (cleaner?.service_types ?? []) as string[],
    hourly_rate: cleaner?.hourly_rate ?? 0,
    years_experience: cleaner?.years_experience ?? 0,
    languages: (cleaner?.languages ?? []) as string[],
    area: town?.he ?? extractArea(cleaner?.address ?? '') ?? undefined,
    area_en: town?.en,
    distance_km: 0,
    rating_avg: cleaner?.rating_avg ?? null,
    rating_count: cleaner?.rating_count ?? 0,
    min_hours: cleaner?.min_hours ?? null,
    max_hours: cleaner?.max_hours ?? null,
    age: ageFromBirthdate(cleaner?.birthdate),
    cleaning_categories: (cleaner?.cleaning_categories ?? []) as string[],
    cleaning_category_other: cleaner?.cleaning_category_other ?? null,
    match_preferences: (cleaner?.match_preferences ?? []) as string[],
    match_preference_other: cleaner?.match_preference_other ?? null,
    has_car: cleaner?.has_car ?? null,
    gas_return_enabled: cleaner?.gas_return_enabled ?? false,
    gas_return_rate: cleaner?.gas_return_rate ?? null,
    experience_range: (cleaner as { experience_range?: string | null } | null)?.experience_range ?? null,
    cindy_verified: (await fetchCindyVerified(createAdminClient(), 'cleaners', [user.id])).has(user.id),
  };

  return (
    <div className="max-w-3xl mx-auto">
      <CleanerProfile
        cleaner={cleanerResult}
        gallery={gallery}
        weeklyAvailability={weeklyAvailability ?? []}
        dateAvailability={dateAvailability ?? []}
        bookingDisabled
        reviews={await fetchCleanerReviews(createAdminClient(), user.id)}
        completionPct={completionPct}
        missingSummary={missingSummary}
        editHref="/cleaner/profile?edit=1"
      />
    </div>
  );
}
