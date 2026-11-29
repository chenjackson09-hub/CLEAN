"use client";

import type { ReactNode } from "react";
import { isSameWeek, weekdayOf } from "@/lib/dateMath";
import { MONTHS_SHORT, WEEKDAYS_SHORT } from "@/lib/dateLabels";

// Shared building blocks for the host and cleaner home screens: a compact date
// chip, a row, a scrolling box and a "today & tomorrow" strip. i18n-agnostic
// (the two sides use different translation systems) — callers pass strings and
// a plain `lang`.

export type ChipLang = "en" | "he";

// Day number big, with a tiny label above it: the weekday when the date is in
// the same week as today ("Wed 8"), otherwise the month ("16 Sep"). Pure string
// math + fixed word lists, so server and client always render the same text.
export function DateChip({
  dateStr,
  todayStr,
  lang,
  tone = "default",
}: {
  dateStr: string;
  todayStr: string;
  lang: ChipLang;
  tone?: "default" | "active" | "accent" | "amber";
}) {
  const [, m, d] = dateStr.split("-").map(Number);
  const label = isSameWeek(dateStr, todayStr) ? WEEKDAYS_SHORT[lang][weekdayOf(dateStr)] : MONTHS_SHORT[lang][m - 1];
  // The tone is only the colour of the date: sage for today/tomorrow, amber while waiting, full
  // navy for a clean still ahead of us, grey once it is in the past.
  const toneClass =
    tone === "accent"
      ? "text-green-800"
      : tone === "amber"
        ? "text-amber-700"
        : tone === "active"
          ? "text-gray-900"
          : "text-gray-500";
  return (
    <div className={`w-10 shrink-0 text-center leading-tight ${toneClass}`}>
      <div className="text-xs font-semibold whitespace-nowrap">{label}</div>
      <div className="text-[22px] font-bold tabular-nums">{d}</div>
    </div>
  );
}

// One compact line: date · title / subtitle · trailing. Rows are separated by thin dividers, not
// boxed, so a list shows several at once.
export function ScheduleRow({
  dateStr,
  todayStr,
  lang,
  title,
  subtitle,
  trailing,
  chipTone,
  faded,
  onClick,
}: {
  dateStr: string;
  todayStr: string;
  lang: ChipLang;
  title: string;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  chipTone?: "default" | "active" | "accent" | "amber";
  faded?: boolean;
  onClick?: () => void;
}) {
  // Rows in the tinted "today & tomorrow" block sit indented inside it.
  const inset = chipTone === "accent" ? "px-3" : "";
  const subtitleColor = chipTone === "accent" ? "text-green-800" : chipTone === "amber" ? "text-amber-700" : "text-gray-500";
  return (
    <div className={`flex items-center gap-3 py-3 ${inset} ${faded ? "opacity-60 hover:opacity-100 transition-opacity" : ""}`}>
      <button type="button" onClick={onClick} className="flex flex-1 min-w-0 items-center gap-3.5 text-start">
        <DateChip dateStr={dateStr} todayStr={todayStr} lang={lang} tone={chipTone} />
        <span className="min-w-0 flex-1">
          <span className="block text-[16.5px] font-semibold text-gray-900 truncate">{title}</span>
          {subtitle && <span className={`block text-[14.5px] truncate ${subtitleColor}`}>{subtitle}</span>}
        </span>
      </button>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  );
}

// A titled box that scrolls inside itself, so a long list never pushes the next
// section off screen. By default it's capped (`maxH`, ~20% of the screen) and
// shrinks to its content when short. With `fill` it's the flexible one: it takes
// whatever height the page has left (the page is a fixed-height column) down to
// the bottom of the screen, never grows past its content, and scrolls inside.
export function ScheduleBox({
  title,
  count,
  empty,
  fill = false,
  maxH = "max-h-[20vh]",
  emptyAction,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  fill?: boolean;
  maxH?: string;
  // Shown under the empty-state text (e.g. a "Find a cleaner" button).
  emptyAction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`mb-7 ${fill ? "flex flex-col min-h-0" : "shrink-0"}`}>
      <h2 className="shrink-0 flex items-center gap-1.5 mb-1.5 text-[15px] font-bold text-gray-900">
        {title}
        {count > 0 && <span className="font-normal text-gray-500">({count})</span>}
      </h2>
      {count > 0 ? (
        <div className={`${fill ? "min-h-0" : maxH} overflow-y-auto overscroll-contain border-y border-gray-200 divide-y divide-gray-200`}>
          {children}
        </div>
      ) : (
        <div className="border-y border-gray-200 py-5 text-center text-sm text-gray-500">
          {empty}
          {emptyAction && <div className="mt-3">{emptyAction}</div>}
        </div>
      )}
    </section>
  );
}

// The "now" band between Upcoming and Past: whatever is today or tomorrow,
// highlighted. Renders nothing when there's nothing to show.
export function NextUpStrip({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section className="mb-7 shrink-0">
      <h2 className="mb-2 text-[15px] font-bold text-gray-900">{title}</h2>
      <div className="-mx-3 rounded-xl bg-green-50 divide-y divide-green-200">{children}</div>
    </section>
  );
}
