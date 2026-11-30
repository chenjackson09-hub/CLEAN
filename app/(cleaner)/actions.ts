"use server";

import { contactVerificationBlock } from "@/lib/verification";
import { isJobLengthHours, minutesToHours } from "@/lib/hours";
import { EXPERIENCE_RANGES } from "@/lib/onboarding/options";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { sendDayAlerts } from "@/lib/dayAlerts";
import { afterResponse } from "@/lib/afterResponse";
import { findSlotForBooking, restoreAvailability, restoreSlot } from "@/lib/availability";
import { ensureBookingInConversation } from "@/lib/chat";
import { findAffectedRequests, formatSlotTimes } from "@/lib/availabilityImpact";
import { cancelBookingCore } from "@/lib/cancellation";
import { saveRating } from "@/lib/ratings";
import { resolvePlace } from "@/lib/localities/resolve";
import { notify, profileNames } from "@/lib/notifications";
import { clearSettledRequestNotifications } from "@/lib/notificationCleanup";
import { shortName } from "@/lib/chatFormat";
import { sendCancellationEmail } from "@/lib/cancellationEmail";
import { emailRequestAnswered } from "@/lib/appEmails";

function timeToMinutes(t: string): number {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

function minutesToTime(mins: number): string {
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

// Removes a booked time range from the cleaner's specific-date availability for
// that day, re-inserting whatever time is left before/after the booking. A slot
// fully covered by the booking is simply dropped; a booking in the middle of a
// slot splits it into two.
async function carveAvailability(
  supabase: Awaited<ReturnType<typeof createClient>>,
  cleanerId: string,
  date: string,
  bookedStart: number,
  bookedEnd: number,
) {
  const { data: slots } = await supabase
    .from("cleaner_availability")
    .select("id, start_time, end_time")
    .eq("cleaner_id", cleanerId)
    .eq("date", date);

  for (const slot of slots ?? []) {
    const slotStart = timeToMinutes(slot.start_time);
    const slotEnd = timeToMinutes(slot.end_time);
    // Skip slots that don't overlap the booked range.
    if (bookedStart >= slotEnd || bookedEnd <= slotStart) continue;

    await supabase.from("cleaner_availability").delete().eq("id", slot.id);

    const leftEnd = Math.min(bookedStart, slotEnd);
    const rightStart = Math.max(bookedEnd, slotStart);
    const remainders: Array<{ start: number; end: number }> = [];
    if (leftEnd > slotStart) remainders.push({ start: slotStart, end: leftEnd });
    if (slotEnd > rightStart) remainders.push({ start: rightStart, end: slotEnd });

    for (const r of remainders) {
      await supabase.from("cleaner_availability").insert({
        cleaner_id: cleanerId,
        date,
        start_time: minutesToTime(r.start),
        end_time: minutesToTime(r.end),
      });
    }
  }
}

export async function updateCleanerProfile(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const fullName = formData.get("full_name") as string;
  const phone = formData.get("phone") as string;
  const bio = formData.get("bio") as string;
  const hourlyRate = parseFloat(formData.get("hourly_rate") as string) || null;
  const serviceRadius = Math.min(100, Math.max(1, parseInt(formData.get("service_radius_km") as string) || 10));
  // Experience is one of five ranges (see lib/onboarding/options.ts). years_experience keeps the
  // range's lower bound so sorting and older screens work; an unanswered field changes nothing.
  const experienceRaw = (formData.get("experience_range") as string) || "";
  const experience = EXPERIENCE_RANGES.find((r) => r.value === experienceRaw) ?? null;
  // Job lengths are typed in whole MINUTES on the profile form (any 5-minute step, at least
  // 20 minutes) and stored as hours (migrations 0046-0048); 20 min is stored as 0.33.
  const minutesField = (name: string) => {
    const raw = parseFloat(formData.get(name) as string);
    return Number.isFinite(raw) && raw > 0 ? minutesToHours(raw) : null;
  };
  const minHours = minutesField("min_minutes");
  const maxHours = minutesField("max_minutes");
  for (const v of [minHours, maxHours]) {
    if (v != null && (v > 24 || !isJobLengthHours(v))) {
      return { error: "Job lengths must be at least 20 minutes, in steps of 5 minutes." };
    }
  }
  if (minHours != null && maxHours != null && minHours > maxHours) {
    return { error: "Minimum hours can't be greater than maximum hours." };
  }
  const languagesRaw = formData.get("languages") as string;
  const languages = languagesRaw.split(",").map((l) => l.trim()).filter(Boolean);
  const streetInput = (formData.get("address") as string) ?? "";

  const cleaningCategories = formData.getAll("cleaning_categories") as string[];
  const cleaningCategoryOther = (formData.get("cleaning_category_other") as string) || null;

  // Richer profile fields added alongside the redesigned signup flow (see
  // migration 0018_cleaner_profile_v2). All optional — a cleaner filling in
  // this form isn't required to have answered every signup question.
  const birthD = formData.get("birth_d") as string;
  const birthM = formData.get("birth_m") as string;
  const birthY = formData.get("birth_y") as string;
  const birthdate =
    birthD && birthM && birthY
      ? `${birthY}-${String(birthM).padStart(2, "0")}-${String(birthD).padStart(2, "0")}`
      : null;

  const freqType = formData.get("freq_type") as string;
  const freqVal = parseInt(formData.get("freq_val") as string) || 3;
  const freqOtherText = (formData.get("freq_other") as string) || null;
  const weeklyCleanTarget = freqType === "num" ? freqVal : 0;
  const weeklyCleanOther = freqType === "monthly" ? "monthly" : freqType === "other" ? freqOtherText : null;

  const hasCarRaw = formData.get("has_car") as string;
  const hasCar = hasCarRaw === "yes" ? true : hasCarRaw === "no" ? false : null;

  const gasReturnEnabled = hasCar === true && formData.get("gas_return_enabled") === "yes";
  const gasReturnRate = gasReturnEnabled ? parseFloat(formData.get("gas_return_rate") as string) || 1 : null;

  const matchPreferences = (formData.getAll("match_preferences") as string[]).filter(
    (v) => v === "recurring" || v === "occasional" || v === "other"
  );
  const matchPreferenceOther = matchPreferences.includes("other") ? (formData.get("match_preference_other") as string) || null : null;


  const avatarFile = formData.get("avatar") as File;

  // Place resolution (picked locality + optional street → address text and
  // coordinates) and the avatar upload are independent — run in parallel.
  const [place, avatarResult] = await Promise.all([
    resolvePlace(createAdminClient(), {
      localityId: (formData.get("locality_id") as string | null) || null,
      street: streetInput,
    }),
    avatarFile && avatarFile.size > 0
      ? (async () => {
          const ext = avatarFile.name.split(".").pop();
          const path = `${user.id}/avatar.${ext}`;
          const { error } = await supabase.storage
            .from("avatars")
            .upload(path, avatarFile, { upsert: true, contentType: avatarFile.type });
          if (error) return { url: null, error: error.message };
          const { data } = supabase.storage.from("avatars").getPublicUrl(path);
          // The storage path is stable (upsert overwrites the same file), so the
          // public URL never changes between uploads — the browser and next/image
          // would keep serving the cached old photo. A unique version query string
          // forces a fresh fetch each time the photo is replaced.
          return { url: `${data.publicUrl}?v=${Date.now()}`, error: null };
        })()
      : Promise.resolve({ url: null, error: null }),
  ]);

  if (avatarResult.error) return { error: avatarResult.error };
  const avatarUrl = avatarResult.url;
  const address = place.address;
  const geocodeResult = place.coords;

  const cleanerUpdate: Record<string, unknown> = {
    bio,
    hourly_rate: hourlyRate,
    service_radius_km: serviceRadius,
    ...(experience ? { years_experience: experience.years } : {}),
    min_hours: minHours,
    max_hours: maxHours,
    languages,
    cleaning_categories: cleaningCategories,
    cleaning_category_other: cleaningCategoryOther,
    address,
    birthdate,
    weekly_clean_target: weeklyCleanTarget,
    weekly_clean_other: weeklyCleanOther,
    has_car: hasCar,
    gas_return_enabled: gasReturnEnabled,
    gas_return_rate: gasReturnRate,
    match_preferences: matchPreferences,
    match_preference_other: matchPreferenceOther,
  };
  if (geocodeResult) {
    cleanerUpdate.location = `POINT(${geocodeResult.lng} ${geocodeResult.lat})`;
  }

  // Both DB updates target different tables — run in parallel
  const [profileResult, cleanerResult] = await Promise.all([
    supabase
      .from("profiles")
      .update({ full_name: fullName, phone, ...(avatarUrl && { avatar_url: avatarUrl }) })
      .eq("id", user.id),
    supabase.from("cleaners").update(cleanerUpdate).eq("id", user.id),
  ]);

  if (profileResult.error) return { error: profileResult.error.message };
  if (cleanerResult.error) return { error: cleanerResult.error.message };

  // The experience range needs migration 0043: its own best-effort write, so the rest of the
  // profile has already saved if the column isn't there yet.
  if (experience) {
    const { error: expErr } = await supabase.from("cleaners").update({ experience_range: experience.value }).eq("id", user.id);
    if (expErr) console.error("experience range not saved (migration 0043?)", expErr.message);
  }

  // The locality link is its own best-effort write: if migration 0039 hasn't been
  // applied the rest of the profile has already saved and nothing fails.
  if (place.localityId) {
    const { error: linkErr } = await supabase.from("cleaners").update({ locality_id: place.localityId }).eq("id", user.id);
    if (linkErr) console.error("locality link not saved (migration 0039?)", linkErr.message);
  }

  // Both the edit form and the public preview render the avatar, so refresh both
  // — revalidating only the profile page left the preview showing the old photo.
  revalidatePath("/cleaner/profile");
  revalidatePath("/cleaner/preview");
  // An address we couldn't place keeps the previous point (if any): tell the form,
  // since the cleaner would otherwise never learn that hosts can't find them.
  return { success: true, avatarUrl: avatarUrl ?? undefined, locationFailed: !!address && !geocodeResult };
}

export async function addAvailability(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const date = formData.get("date") as string;
  const startTime = formData.get("start_time") as string;
  const endTime = formData.get("end_time") as string;
  const noteRaw = (formData.get("note") as string | null)?.trim();
  const note = noteRaw ? noteRaw : null;

  if (endTime <= startTime) {
    return { error: "End time must be after start time." };
  }

  const newStart = timeToMinutes(startTime);
  const newEnd = timeToMinutes(endTime);

  // Reject a slot that overlaps an already-submitted availability slot or an
  // already-accepted booking on the same date. Touching edges (e.g. 08:00–10:00
  // then 10:00–12:00) don't count as a clash — only true overlap does.
  const [{ data: existingSlots }, { data: acceptedBookings }] = await Promise.all([
    supabase
      .from("cleaner_availability")
      .select("start_time, end_time")
      .eq("cleaner_id", user.id)
      .eq("date", date),
    supabase
      .from("bookings")
      .select("scheduled_start, duration_hours")
      .eq("cleaner_id", user.id)
      .eq("scheduled_date", date)
      .eq("status", "accepted"),
  ]);

  const overlapsSlot = (existingSlots ?? []).some(
    (s) => newStart < timeToMinutes(s.end_time) && newEnd > timeToMinutes(s.start_time)
  );
  if (overlapsSlot) {
    return { error: "This time overlaps availability you already added." };
  }

  const overlapsBooking = (acceptedBookings ?? []).some((b) => {
    const s = timeToMinutes(b.scheduled_start);
    const e = s + b.duration_hours * 60;
    return newStart < e && newEnd > s;
  });
  if (overlapsBooking) {
    return { error: "This time overlaps a booking you already accepted." };
  }

  const { error } = await supabase.from("cleaner_availability").insert({
    cleaner_id: user.id,
    date,
    start_time: startTime,
    end_time: endTime,
    note,
  });

  if (error) return { error: error.message };

  // Hosts waiting for a cleaner on this day hear about it now (the half-hourly job also checks).
  // Sent after the cleaner already has their answer; a failure never undoes their change.
  await afterResponse(async () => {
    try {
      await sendDayAlerts(createAdminClient(), [date]);
    } catch (e) {
      console.error("free-day alerts failed", e);
    }
  });

  revalidatePath("/cleaner/availability");
  return { success: true };
}

export async function uploadGalleryPhoto(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const file = formData.get("photo") as File;
  if (!file || file.size === 0) return { error: "No file selected." };
  if (!file.type.startsWith("image/")) return { error: "File must be an image." };
  if (file.size > 5 * 1024 * 1024) return { error: "Image must be under 5 MB." };

  const ext = file.name.split(".").pop();
  const path = `${user.id}/${Date.now()}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from("gallery")
    .upload(path, file);
  if (uploadErr) return { error: uploadErr.message };

  const { data: urlData } = supabase.storage.from("gallery").getPublicUrl(path);

  const { error } = await supabase.from("cleaner_gallery").insert({
    cleaner_id: user.id,
    photo_url: urlData.publicUrl,
  });
  if (error) return { error: error.message };

  revalidatePath("/cleaner/profile");
  revalidatePath("/cleaner/preview");
  return { success: true };
}

export async function deleteGalleryPhoto(id: string, photoUrl: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  // Extract storage path from the public URL
  const url = new URL(photoUrl);
  const storagePath = url.pathname.split("/object/public/gallery/")[1];
  if (storagePath) {
    await supabase.storage.from("gallery").remove([storagePath]);
  }

  const { error } = await supabase
    .from("cleaner_gallery")
    .delete()
    .eq("id", id)
    .eq("cleaner_id", user.id);
  if (error) return { error: error.message };

  revalidatePath("/cleaner/profile");
  revalidatePath("/cleaner/preview");
  return { success: true };
}

export async function addWeeklyAvailability(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const dayOfWeek = parseInt(formData.get("day_of_week") as string);
  const startTime = formData.get("start_time") as string;
  const endTime = formData.get("end_time") as string;

  if (isNaN(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    return { error: "Invalid day." };
  }
  if (endTime <= startTime) {
    return { error: "End time must be after start time." };
  }

  const { error } = await supabase.from("cleaner_weekly_availability").insert({
    cleaner_id: user.id,
    day_of_week: dayOfWeek,
    start_time: startTime,
    end_time: endTime,
  });

  if (error) return { error: error.message };

  revalidatePath("/cleaner/availability");
  return { success: true };
}

export async function deleteWeeklyAvailability(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const { error } = await supabase
    .from("cleaner_weekly_availability")
    .delete()
    .eq("id", id)
    .eq("cleaner_id", user.id);

  if (error) return { error: error.message };

  revalidatePath("/cleaner/availability");
  return { success: true };
}

// What a slot change does to the OTHER users. Pending requests that the old
// availability covered but the new one doesn't:
//   - slot deleted  -> the request is cancelled with reason 'cleaner_unavailable'
//     (the host sees "Cleaner no longer available", same place as a request
//     the cleaner gave up on by accepting a different one),
//   - slot changed  -> the request stays pending but gets a notice with the new
//     times that the host must confirm (v) or cancel (x).
// Either way a schedule_events row is written for the admin "Recent activity"
// feed (flagged "!"). All best-effort: it runs after the slot change itself has
// succeeded, so a failure (e.g. migration 0033 not applied yet) is logged and
// never undoes the cleaner's edit.
async function applySlotChangeImpact(opts: {
  cleanerId: string;
  date: string;
  mode: "deleted" | "changed";
  beforeSlots: { start_time: string; end_time: string }[];
  afterSlots: { start_time: string; end_time: string }[];
}) {
  try {
    const { cleanerId, date, mode, beforeSlots, afterSlots } = opts;
    const admin = createAdminClient();
    const { data: pending } = await admin
      .from("bookings")
      .select("id, customer_id, scheduled_start, duration_hours")
      .eq("cleaner_id", cleanerId)
      .eq("scheduled_date", date)
      .eq("status", "pending")
      .gt("response_deadline", new Date().toISOString());

    const affected = findAffectedRequests(pending ?? [], beforeSlots, afterSlots);
    if (affected.length === 0) return;

    const now = new Date().toISOString();
    const newTimes = formatSlotTimes(afterSlots);
    // Per-row updates by id: bulk status-filtered updates hang on this DB.
    for (const b of affected) {
      await admin
        .from("bookings")
        .update(
          mode === "deleted"
            ? { status: "cancelled", status_reason: "cleaner_unavailable", responded_at: now, cleaner_ack_cancelled: true }
            : { availability_notice: newTimes, availability_notice_at: now },
        )
        .eq("id", b.id);
    }

    // Each affected host hears about it in their bell, too.
    const names = await profileNames(admin, [cleanerId]);
    const cleanerName = shortName(names.get(cleanerId) ?? "");
    await notify(
      admin,
      affected.map((b) => ({
        userId: (b as { customer_id: string }).customer_id,
        kind: mode === "deleted" ? ("request_cleaner_unavailable" as const) : ("availability_changed" as const),
        actorId: cleanerId,
        bookingId: b.id,
        data: { name: cleanerName, date, times: newTimes },
        href: "/bookings",
        once: mode === "deleted",
      })),
    );

    if (mode === "deleted") {
      await clearSettledRequestNotifications(
        admin,
        affected.map((b) => ({ cleanerId, hostId: (b as { customer_id: string }).customer_id })),
      );
    }

    await admin.from("schedule_events").insert({
      kind: mode === "deleted" ? "slot_deleted" : "slot_changed",
      cleaner_id: cleanerId,
      affected_count: affected.length,
      detail: mode === "deleted" ? date : `${date} · ${newTimes}`,
    });
  } catch (e) {
    console.error("schedule: failed to apply slot change impact", e);
  }
}

// The cleaner's date slots for `date` plus the weekly slots that apply to that
// weekday — the full availability picture used to judge coverage.
async function slotsForImpact(supabase: Awaited<ReturnType<typeof createClient>>, cleanerId: string, date: string) {
  const dow = new Date(date + "T12:00:00").getDay();
  const [{ data: dateSlots }, { data: weeklySlots }] = await Promise.all([
    supabase.from("cleaner_availability").select("id, start_time, end_time").eq("cleaner_id", cleanerId).eq("date", date),
    supabase.from("cleaner_weekly_availability").select("start_time, end_time").eq("cleaner_id", cleanerId).eq("day_of_week", dow),
  ]);
  return { dateSlots: dateSlots ?? [], weeklySlots: weeklySlots ?? [] };
}

export async function deleteAvailability(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const { data: slot } = await supabase
    .from("cleaner_availability")
    .select("date")
    .eq("id", id)
    .eq("cleaner_id", user.id)
    .maybeSingle<{ date: string }>();
  const before = slot ? await slotsForImpact(supabase, user.id, slot.date) : null;

  const { error } = await supabase
    .from("cleaner_availability")
    .delete()
    .eq("id", id)
    .eq("cleaner_id", user.id);

  if (error) return { error: error.message };

  if (slot && before) {
    await applySlotChangeImpact({
      cleanerId: user.id,
      date: slot.date,
      mode: "deleted",
      beforeSlots: [...before.dateSlots, ...before.weeklySlots],
      afterSlots: [...before.dateSlots.filter((s) => s.id !== id), ...before.weeklySlots],
    });
  }

  revalidatePath("/cleaner/availability");
  return { success: true };
}

// Edit an existing date slot's hours and/or note without deleting it. Same
// overlap rules as addAvailability (other slots and accepted bookings), minus
// the slot itself. Shrinking or moving it can break pending requests — see
// applySlotChangeImpact.
export async function updateAvailability(id: string, startTime: string, endTime: string, noteInput: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) return { error: "Invalid time." };
  if (endTime <= startTime) return { error: "End time must be after start time." };
  const note = noteInput?.trim() ? noteInput.trim() : null;

  const { data: slot } = await supabase
    .from("cleaner_availability")
    .select("date, start_time, end_time")
    .eq("id", id)
    .eq("cleaner_id", user.id)
    .maybeSingle<{ date: string; start_time: string; end_time: string }>();
  if (!slot) return { error: "Slot not found." };
  if (slot.date < new Date().toISOString().split("T")[0]) return { error: "Past days can't be edited." };

  const newStart = timeToMinutes(startTime);
  const newEnd = timeToMinutes(endTime);

  const { dateSlots, weeklySlots } = await slotsForImpact(supabase, user.id, slot.date);
  const { data: acceptedBookings } = await supabase
    .from("bookings")
    .select("scheduled_start, duration_hours")
    .eq("cleaner_id", user.id)
    .eq("scheduled_date", slot.date)
    .eq("status", "accepted");

  const overlapsSlot = dateSlots
    .filter((s) => s.id !== id)
    .some((s) => newStart < timeToMinutes(s.end_time) && newEnd > timeToMinutes(s.start_time));
  if (overlapsSlot) return { error: "This time overlaps availability you already added." };

  const overlapsBooking = (acceptedBookings ?? []).some((b) => {
    const s = timeToMinutes(b.scheduled_start);
    return newStart < s + b.duration_hours * 60 && newEnd > s;
  });
  if (overlapsBooking) return { error: "This time overlaps a booking you already accepted." };

  const { error } = await supabase
    .from("cleaner_availability")
    .update({ start_time: startTime, end_time: endTime, note })
    .eq("id", id)
    .eq("cleaner_id", user.id);
  if (error) return { error: error.message };

  const timesChanged =
    timeToMinutes(slot.start_time) !== newStart || timeToMinutes(slot.end_time) !== newEnd;
  if (timesChanged) {
    await applySlotChangeImpact({
      cleanerId: user.id,
      date: slot.date,
      mode: "changed",
      beforeSlots: [...dateSlots, ...weeklySlots],
      afterSlots: [
        ...dateSlots.map((s) => (s.id === id ? { start_time: startTime, end_time: endTime } : s)),
        ...weeklySlots,
      ],
    });
  }

  revalidatePath("/cleaner/availability");
  return { success: true };
}

export async function respondToBooking(
  bookingId: string,
  response: "accepted" | "declined"
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const { data: booking, error: fetchErr } = await supabase
    .from("bookings")
    .select("*, profiles!customer_id(full_name, phone, avatar_url)")
    .eq("id", bookingId)
    .eq("cleaner_id", user.id)
    .single();

  if (fetchErr || !booking) return { error: "Booking not found." };
  if (booking.status !== "pending") return { error: "Booking already responded to." };
  if (new Date(booking.response_deadline) < new Date()) {
    return { error: "Response deadline has passed." };
  }

  const bookedStart = timeToMinutes(booking.scheduled_start);
  const bookedEnd = bookedStart + booking.duration_hours * 60;

  if (response === "accepted") {
    // Switched off today (lib/features.ts REQUIRE_VERIFIED_CONTACT); see docs/verification-architecture.md.
    const notVerified = await contactVerificationBlock(createAdminClient(), user.id);
    if (notVerified) return { error: notVerified };

    // Guard against double-booking: the slot must still be within the cleaner's
    // availability and must not overlap a booking already accepted for that day.
    const dayOfWeek = new Date(booking.scheduled_date + "T12:00:00").getDay();
    const [{ data: dateSlots }, { data: weeklySlots }, { data: acceptedBookings }] =
      await Promise.all([
        supabase
          .from("cleaner_availability")
          .select("start_time, end_time")
          .eq("cleaner_id", user.id)
          .eq("date", booking.scheduled_date),
        supabase
          .from("cleaner_weekly_availability")
          .select("start_time, end_time")
          .eq("cleaner_id", user.id)
          .eq("day_of_week", dayOfWeek),
        supabase
          .from("bookings")
          .select("scheduled_start, duration_hours")
          .eq("cleaner_id", user.id)
          .eq("scheduled_date", booking.scheduled_date)
          .eq("status", "accepted"),
      ]);

    const slots = [...(dateSlots ?? []), ...(weeklySlots ?? [])];
    const stillAvailable = slots.some(
      (s) => timeToMinutes(s.start_time) <= bookedStart && timeToMinutes(s.end_time) >= bookedEnd
    );
    if (!stillAvailable) {
      return { error: "This time is no longer available." };
    }

    const overlapsExisting = (acceptedBookings ?? []).some((b) => {
      const s = timeToMinutes(b.scheduled_start);
      const e = s + b.duration_hours * 60;
      return bookedStart < e && bookedEnd > s;
    });
    if (overlapsExisting) {
      return { error: "This time overlaps a booking you already accepted." };
    }
  }

  const { error } = await supabase
    .from("bookings")
    .update({ status: response, responded_at: new Date().toISOString() })
    .eq("id", bookingId);

  if (error) return { error: error.message };

  // Tell the host the answer in their bell.
  {
    const notifyAdmin = createAdminClient();
    const names = await profileNames(notifyAdmin, [user.id]);
    await notify(notifyAdmin, {
      userId: booking.customer_id,
      kind: response === "accepted" ? "request_accepted" : "request_declined",
      actorId: user.id,
      bookingId,
      data: { name: shortName(names.get(user.id) ?? ""), date: booking.scheduled_date },
      href: "/bookings",
      once: true,
    });
  }

  // This request is answered: the cleaner's "new request" bell entries about this host are settled.
  await clearSettledRequestNotifications(createAdminClient(), [{ cleanerId: user.id, hostId: booking.customer_id }]);

  // On approval, remove the booked time from the cleaner's availability so the
  // remaining hours stay open (e.g. 08:00–12:00 booked 08:00–10:00 → 10:00–12:00).
  if (response === "accepted") {
    // The whole slot that holds this booking is now taken — a booking only has a
    // start and an estimated length, so whatever is left of the slot is not
    // "free time" (the cleaner adds another slot if they really are free). The
    // slot's range is remembered on the booking so a cancellation can put it
    // back. If that can't be recorded (migration 0035 not applied yet) fall back
    // to the old carve-out, so availability is never left bookable by mistake.
    const takenSlot = await findSlotForBooking(supabase, user.id, booking.scheduled_date, bookedStart);
    if (takenSlot) {
      const { error: slotErr } = await supabase
        .from("bookings")
        .update({ slot_start: takenSlot.start_time, slot_end: takenSlot.end_time })
        .eq("id", bookingId);
      if (slotErr) {
        await carveAvailability(supabase, user.id, booking.scheduled_date, bookedStart, bookedEnd);
      } else {
        await supabase.from("cleaner_availability").delete().eq("id", takenSlot.id);
      }
    }

    // The customer typically fans the same need out to several cleaners (and
    // may have requested other days too). Now that one cleaner has accepted,
    // cancel the customer's other still-pending requests for that *same*
    // need so they stop showing as actionable elsewhere. These belong to
    // other cleaners, so the acting cleaner's RLS-scoped session can't touch
    // them — use the service-role client to bypass RLS for this cross-cleaner
    // cleanup.
    const admin = createAdminClient();
    // Who else had a pending request from this host that's about to be closed?
    // They get told in their bell instead of the request silently vanishing.
    let siblingQuery = admin
      .from("bookings")
      .select("id, cleaner_id, scheduled_date")
      .eq("status", "pending")
      .neq("id", bookingId);
    siblingQuery = booking.clean_group_id
      ? siblingQuery.eq("clean_group_id", booking.clean_group_id)
      : siblingQuery.eq("customer_id", booking.customer_id).eq("scheduled_date", booking.scheduled_date);
    const { data: siblings } = await siblingQuery;

    if (booking.clean_group_id) {
      // "Add a clean" (migration 0031): this request was one of several
      // candidate days the host marked for one specific need. Only cancel
      // the other candidate days in that *same* group — the host may have an
      // entirely separate, unrelated clean group (or an ungrouped request)
      // pending at the same time, and that must not be touched.
      await admin
        .from("bookings")
        .update({ status: "cancelled", responded_at: new Date().toISOString() })
        .eq("clean_group_id", booking.clean_group_id)
        .eq("status", "pending")
        .neq("id", bookingId);
    } else {
      // Ungrouped request (a single specific day): the host may have asked
      // several cleaners for that one day, so accepting any one resolves the
      // others for the SAME day. Requests for other days are separate cleans
      // now — "flexible days" (a frame, above) is how a host says "any of
      // these days", so an ungrouped request never cancels another day.
      await admin
        .from("bookings")
        .update({ status: "cancelled", responded_at: new Date().toISOString() })
        .eq("customer_id", booking.customer_id)
        .eq("scheduled_date", booking.scheduled_date)
        .eq("status", "pending")
        .neq("id", bookingId);
    }

    // The accepting cleaner's own other days close too, but nobody took those from them.
    const toTell = (siblings ?? []).filter((sib) => sib.cleaner_id !== user.id);
    if (toTell.length > 0) {
      const hostName = (await profileNames(admin, [booking.customer_id])).get(booking.customer_id) ?? "";
      await notify(
        admin,
        toTell.map((sib) => ({
          userId: sib.cleaner_id as string,
          kind: "request_taken" as const,
          actorId: booking.customer_id,
          bookingId: sib.id as string,
          data: { name: hostName, date: sib.scheduled_date as string },
          href: "/cleaner/requests",
          once: true,
        })),
      );
    }

    // Other cleaners' requests from this host were just closed: their "new request" entries are stale too.
    await clearSettledRequestNotifications(
      admin,
      (siblings ?? []).map((sib) => ({ cleanerId: sib.cleaner_id as string, hostId: booking.customer_id })),
    );

    // The match is now confirmed: make sure the host<->cleaner conversation
    // exists (one per pair, reused for every rebooking) and that this booking
    // is attached to it as a card. Idempotent (unique constraints + upserts)
    // and best-effort — the chat page also re-syncs on open, so a failure
    // here must never undo or block the approval itself.
    try {
      await ensureBookingInConversation(admin, {
        id: bookingId,
        customer_id: booking.customer_id,
        cleaner_id: user.id,
        responded_at: new Date().toISOString(),
      });
    } catch (e) {
      console.error("chat: failed to attach booking to conversation", e);
    }
  }

  // The host also gets an email with the answer (best-effort, never fails the response).
  await emailRequestAnswered(createAdminClient(), {
    kind: response,
    bookingId,
    hostId: booking.customer_id,
    cleanerId: user.id,
    date: booking.scheduled_date,
    time: booking.scheduled_start,
  });

  // Note: intentionally NOT calling revalidatePath here at all. Any revalidatePath
  // inside a Server Action forces the *current* route (/cleaner/requests) to refetch
  // and re-render — which unmounts the just-answered row and slams the "accepted —
  // open chat" panel shut before the cleaner can use it. Instead
  // RequestGroupRow.close() calls router.refresh() once the cleaner dismisses it,
  // which both drops the answered request and invalidates the client Router Cache
  // so /cleaner/availability re-fetches fresh on next navigation.
  // The dashboard self-updates via its RealtimeBookings subscription.
  return { success: true };
}

export async function completeBooking(bookingId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const { data: booking, error: fetchErr } = await supabase
    .from("bookings")
    .select("status, scheduled_date, scheduled_start, customer_id")
    .eq("id", bookingId)
    .eq("cleaner_id", user.id)
    .single();

  if (fetchErr || !booking) return { error: "Booking not found." };
  if (booking.status !== "accepted") return { error: "Only accepted cleans can be completed." };

  const startDt = new Date(`${booking.scheduled_date}T${booking.scheduled_start}`);
  if (startDt > new Date()) return { error: "This clean hasn't started yet." };

  const { error } = await supabase
    .from("bookings")
    .update({ status: "completed" })
    .eq("id", bookingId)
    .eq("cleaner_id", user.id);

  if (error) return { error: error.message };

  {
    const notifyAdmin = createAdminClient();
    const names = await profileNames(notifyAdmin, [user.id]);
    await notify(notifyAdmin, {
      userId: booking.customer_id,
      kind: "clean_completed",
      actorId: user.id,
      bookingId,
      data: { name: shortName(names.get(user.id) ?? ""), date: booking.scheduled_date },
      href: "/bookings",
      once: true,
    });
  }

  revalidatePath("/cleaner/dashboard");
  return { success: true };
}

// Lets a cleaner cancel a clean they already accepted (the dashboard's
// CleanDetailModal). Only confirmed cleans can be cancelled by the cleaner. All
// the work lives in cancelBookingCore (shared with the host's cancelBooking):
// the booking is kept and marked cancelled with who/when/why, the time it held is
// released back to the cleaner's own availability (never more than they marked),
// and the host is told. A repeat or stale cancel reports "already cancelled".
export async function cancelClean(
  bookingId: string,
  input?: { reason?: string | null; message?: string | null },
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const admin = createAdminClient();
  const result = await cancelBookingCore(admin, { bookingId, actorId: user.id, input });
  if (!result.ok) {
    return result.code === "already_cancelled"
      ? { error: result.error, alreadyCancelled: true as const }
      : { error: result.error };
  }
  // The host also gets an email (best-effort, never blocks the cancel).
  await sendCancellationEmail(admin, result);

  revalidatePath("/cleaner/availability");
  revalidatePath("/cleaner/dashboard");
  return { success: true as const };
}

// Cleaner rates the customer of a completed clean (1-5) and can optionally
// leave a free-text review alongside it (see migration 0028) — shown as
// "Reviews from cleaners" on /cleaner/customers/[id]. Upserts one rating per
// cleaner per customer; re-submitting updates the score/review. The DB
// trigger recomputes the customer's rating_avg/rating_count (review_text
// isn't part of that aggregate). RLS allows the insert only when
// rater_id = auth.uid(); we also verify the booking is the cleaner's own and
// `completed`. `reviewText` is optional — when omitted, any existing review
// text is left untouched (only the score is (re)written).
export async function rateCustomer(bookingId: string, score: number, reviewText?: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };
  if (!Number.isInteger(score) || score < 1 || score > 5) return { error: "Rating must be 1-5." };

  const { data: booking, error: fetchErr } = await supabase
    .from("bookings")
    .select("status, customer_id")
    .eq("id", bookingId)
    .eq("cleaner_id", user.id)
    .single();

  if (fetchErr || !booking) return { error: "Booking not found." };
  if (booking.status !== "completed") return { error: "You can only rate a completed clean." };

  // One rating per clean (see lib/ratings.ts).
  const { error: rErr } = await saveRating(supabase, {
    bookingId,
    raterId: user.id,
    rateeId: booking.customer_id,
    rateeRole: "customer",
    score,
    reviewText,
  });

  if (rErr) return { error: rErr };

  {
    const notifyAdmin = createAdminClient();
    const names = await profileNames(notifyAdmin, [user.id]);
    await notify(notifyAdmin, {
      userId: booking.customer_id,
      kind: "rating_received",
      actorId: user.id,
      bookingId,
      data: { name: shortName(names.get(user.id) ?? ""), score },
      href: "/profile",
      once: true,
    });
  }

  revalidatePath("/cleaner/dashboard");
  return { success: true };
}
