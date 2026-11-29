"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useLang } from "@/context/LangContext";
import { NextUpStrip, ScheduleBox } from "@/components/home/ScheduleParts";
import { PastCleanRow, UpcomingCleanRow } from "./CleanRows";
import DashboardGreeting from "./DashboardGreeting";
import type { BookingWithCustomer } from "@/types/database";

type UpcomingBooking = BookingWithCustomer & { daysUntil: number };

// Client-side only, no server round-trip — matches admin's SearchInput
// pattern (app/admin/SearchInput.tsx), just against the customer's name or
// address instead of an admin list's rows.
function matchesSearch(booking: BookingWithCustomer, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const name = booking.profiles?.full_name?.toLowerCase() ?? "";
  const address = booking.address?.toLowerCase() ?? "";
  return name.includes(q) || address.includes(q);
}

// Greeting, the search bar under the name, then everything in order of what needs attention: requests
// waiting for an answer, finished cleans to mark complete, today & tomorrow (highlighted), upcoming cleans,
// and past cleans (collapsed). The page just grows with its content, so nothing is pushed to the bottom.
// Today/tomorrow cleans live only in the strip so nothing shows twice.
export default function DashboardLists({
  name,
  todayStr,
  upcoming,
  past,
  hourlyRate,
  waitingRequests = 0,
}: {
  name: string;
  todayStr: string;
  upcoming: UpcomingBooking[];
  past: BookingWithCustomer[];
  hourlyRate: number | null;
  // Requests this cleaner has not answered yet (they are answered on the Requests tab).
  waitingRequests?: number;
}) {
  const { t } = useLang();
  const [query, setQuery] = useState("");
  const [showPast, setShowPast] = useState(false);

  const filteredUpcoming = useMemo(() => upcoming.filter((b) => matchesSearch(b, query)), [upcoming, query]);
  const filteredPast = useMemo(() => past.filter((b) => matchesSearch(b, query)), [past, query]);
  const nextUp = filteredUpcoming.filter((b) => b.daysUntil <= 1);
  const later = filteredUpcoming.filter((b) => b.daysUntil > 1);
  const noResults = t("dash_no_search_results");
  // A clean that has happened but is not marked complete yet is something to DO, so it never hides in the
  // collapsed past list; completed and cancelled ones are history.
  const toComplete = filteredPast.filter((b) => b.status === "accepted");
  const history = filteredPast.filter((b) => b.status !== "accepted");
  // Searching opens the history so a match is never hidden behind a closed section.
  const historyOpen = showPast || query.trim() !== "";

  return (
    <div className="max-w-xl mx-auto px-2 sm:px-0 pb-8">
      <DashboardGreeting name={name} />

      <div className="relative mb-6 shrink-0">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="w-[18px] h-[18px] absolute top-1/2 -translate-y-1/2 start-3 text-gray-500 pointer-events-none"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("dash_search_placeholder")}
          aria-label={t("dash_search_placeholder")}
          className="w-full rounded-xl bg-gray-100 ps-10 pe-4 py-2.5 text-base text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      {waitingRequests > 0 && !query && (
        <Link
          href="/cleaner/requests"
          className="mb-6 flex items-center justify-between gap-3 rounded-xl bg-amber-100 px-3.5 py-3 text-[15px] font-bold text-amber-700 hover:bg-amber-200"
        >
          <span>{waitingRequests === 1 ? t("dash_waiting_one") : t("dash_waiting_many", { n: waitingRequests })}</span>
          <svg aria-hidden viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0 rtl:rotate-180" fill="none" stroke="currentColor" strokeWidth={2.2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </Link>
      )}

      {toComplete.length > 0 && (
        <ScheduleBox maxH="max-h-[40vh]" title={t("dash_to_complete")} count={toComplete.length} empty="">
          {toComplete.map((b) => (
            <PastCleanRow key={b.id} booking={b} todayStr={todayStr} hourlyRate={hourlyRate} />
          ))}
        </ScheduleBox>
      )}

      <NextUpStrip title={t("dash_today_tomorrow")} count={nextUp.length}>
        {nextUp.map((b) => (
          <UpcomingCleanRow key={b.id} booking={b} todayStr={todayStr} daysUntil={b.daysUntil} hourlyRate={hourlyRate} inStrip />
        ))}
      </NextUpStrip>

      <ScheduleBox
        maxH="max-h-[50vh]"
        title={t("dash_upcoming")}
        count={later.length}
        empty={query ? noResults : t("dash_no_upcoming")}
        emptyAction={
          !query && (
            <Link href="/cleaner/availability" className="inline-block rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
              {t("dash_find_days")}
            </Link>
          )
        }
      >
        {later.map((b) => (
          <UpcomingCleanRow key={b.id} booking={b} todayStr={todayStr} daysUntil={b.daysUntil} hourlyRate={hourlyRate} />
        ))}
      </ScheduleBox>

      {/* History is secondary: one quiet line until it is opened (or searched). */}
      {history.length > 0 ? (
        <section>
          <button
            type="button"
            onClick={() => setShowPast((o) => !o)}
            aria-expanded={historyOpen}
            className="flex items-center gap-1.5 text-[15px] font-semibold text-gray-700"
          >
            {t("dash_past_count", { n: history.length })}
            <svg aria-hidden viewBox="0 0 24 24" className={`w-4 h-4 transition-transform ${historyOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
            </svg>
          </button>
          {historyOpen && (
            <div className="mt-2 max-h-[40vh] overflow-y-auto overscroll-contain border-y border-gray-200 divide-y divide-gray-200">
              {history.map((b) => (
                <PastCleanRow key={b.id} booking={b} todayStr={todayStr} hourlyRate={hourlyRate} />
              ))}
            </div>
          )}
        </section>
      ) : toComplete.length === 0 ? (
        <p className="text-sm text-gray-500">{query ? noResults : t("dash_past_count", { n: 0 })}</p>
      ) : null}
    </div>
  );
}
