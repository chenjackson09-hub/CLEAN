"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { respondToBooking } from "../../actions";
import { deadlineLabel, type DeadlineLabel } from "@/lib/deadline";
import { useLang } from "@/context/LangContext";
import BookingRequestSummary from "@/components/BookingRequestSummary";
import { buildBookingSummaryData, type CustomerHomeInfo } from "@/lib/bookingSummary";
import type { BookingWithCustomer } from "@/types/database";
import { shortDateLabel } from "@/lib/dateLabels";
import { AddToCalendarButton } from "@/components/AddToCalendarButton";

// One host's still-pending requests for this cleaner. A host who opened up
// several candidate days for one clean sends one request per day; the cleaner
// sees them as one entry and picks the day that works.
export type RequestGroup = {
  key: string;
  customerId: string;
  name: string;
  avatarUrl: string | null;
  bookings: BookingWithCustomer[];
};

function Countdown({ deadline }: { deadline: string }) {
  const { t } = useLang();
  const [label, setLabel] = useState<DeadlineLabel | null>(null);

  useEffect(() => {
    const update = () => setLabel(deadlineLabel(new Date(deadline).getTime() - Date.now()));
    update();
    const id = setInterval(update, 60000);
    return () => clearInterval(id);
  }, [deadline]);

  if (!label) return null;
  if (label.kind === "expired") {
    return <span className="text-xs font-medium text-gray-400 whitespace-nowrap">{t("req_expired")}</span>;
  }
  const text = (label.kind === "hours" ? t("req_to_accept_h") : t("req_to_accept_m")).replace("{n}", String(label.n));
  const tone =
    label.tone === "calm" ? "text-gray-500" : label.tone === "soon" ? "text-amber-700" : "text-red-600 font-semibold";
  return <span className={`text-xs font-medium whitespace-nowrap ${tone}`}>{text}</span>;
}

function Avatar({ url, name, size }: { url: string | null; name: string; size: number }) {
  return (
    <div
      className="shrink-0 rounded-full bg-gray-100 overflow-hidden flex items-center justify-center text-gray-700 font-semibold"
      style={{ width: size, height: size }}
    >
      {url ? (
        <Image src={url} alt={name} width={size} height={size} className="object-cover w-full h-full" />
      ) : (
        name.trim().charAt(0).toUpperCase()
      )}
    </div>
  );
}

export default function RequestGroupRow({
  group,
  homeInfo,
  hourlyRate,
  initiallyOpen = false,
}: {
  group: RequestGroup;
  homeInfo?: CustomerHomeInfo | null;
  hourlyRate?: number | null;
  initiallyOpen?: boolean;
}) {
  const { t, lang } = useLang();
  const router = useRouter();
  const [open, setOpen] = useState(initiallyOpen);
  // Also when a notification is tapped while this page is already showing.
  useEffect(() => {
    if (initiallyOpen) setOpen(true);
  }, [initiallyOpen]);
  // Days already answered in this session drop out of the list.
  const [answered, setAnswered] = useState<Record<string, "accepted" | "declined">>({});
  const remaining = group.bookings.filter((b) => !answered[b.id]);
  const [selectedId, setSelectedId] = useState(group.bookings[0].id);
  const [loading, setLoading] = useState<"accepted" | "declined" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDecline, setConfirmingDecline] = useState(false);

  const accepted = group.bookings.find((b) => answered[b.id] === "accepted") ?? null;
  const selected = remaining.find((b) => b.id === selectedId) ?? remaining[0] ?? null;
  const dayLabel = (b: BookingWithCustomer) => shortDateLabel(b.scheduled_date, lang === "he" ? "he" : "en");

  // Rows in the list read "Thu 15 Oct · 09:00 · 4h", or the dates when there are several.
  const first = group.bookings[0];
  const subtitle =
    group.bookings.length === 1
      ? `${dayLabel(first)} · ${first.scheduled_start.slice(0, 5)} · ${first.duration_hours}${t("req_h")}`
      : group.bookings.map(dayLabel).join(" · ");
  const earliestDeadline = group.bookings.map((b) => b.response_deadline).sort()[0];

  async function respond(response: "accepted" | "declined") {
    if (!selected) return;
    setLoading(response);
    setError(null);
    const result = await respondToBooking(selected.id, response);
    setLoading(null);
    if (result?.error) {
      setError(result.error);
      return;
    }
    setConfirmingDecline(false);
    setAnswered((prev) => ({ ...prev, [selected.id]: response }));
    if (response === "declined") {
      const left = remaining.filter((b) => b.id !== selected.id);
      if (left.length > 0) setSelectedId(left[0].id);
      else {
        setOpen(false);
        router.refresh();
      }
    }
  }

  // Closing after an answer refreshes the list so answered requests drop off. We
  // deliberately don't refresh while the "accepted" panel is showing, so the chat
  // button stays put until the cleaner dismisses it.
  function close() {
    setOpen(false);
    setConfirmingDecline(false);
    if (Object.keys(answered).length > 0) router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full flex items-center gap-3.5 py-3 text-start hover:bg-gray-50 transition-colors"
      >
        <Avatar url={group.avatarUrl} name={group.name} size={44} />
        <span className="min-w-0 flex-1">
          <span className="block text-[16.5px] font-semibold text-gray-900 truncate">{group.name}</span>
          <span className="block text-sm text-gray-500 truncate">{subtitle}</span>
        </span>
        <span className="shrink-0 text-end">
          {group.bookings.length > 1 && (
            <span className="block mb-0.5 text-[13.5px] font-semibold text-blue-700 whitespace-nowrap">
              {t("req_days_n").replace("{n}", String(group.bookings.length))}
            </span>
          )}
          <Countdown deadline={earliestDeadline} />
        </span>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={close}>
          <div
            className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 ps-5 pe-3 pt-4 pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar url={group.avatarUrl} name={group.name} size={48} />
                <div className="min-w-0">
                  <h2 className="text-xl font-bold text-gray-900 truncate">{group.name}</h2>
                  <Link
                    href={`/cleaner/customers/${group.customerId}`}
                    className="inline-block text-sm font-semibold text-blue-700 underline underline-offset-[3px] hover:text-blue-900"
                  >
                    {t("req_view_profile")}
                  </Link>
                </div>
              </div>
              <button onClick={close} aria-label={t("nav_cancel")} className="w-11 h-11 shrink-0 self-start rounded-xl text-xl leading-none text-gray-700 hover:bg-gray-100">
                ✕
              </button>
            </div>

            {accepted ? (
              <div className="px-5 pb-5 pt-2 space-y-4 text-center">
                <p className="text-lg font-bold text-green-700">{t("req_accepted_title")}</p>
                <p className="text-gray-600">{t("req_accepted_body").replace("{name}", group.name)}</p>
                <Link
                  href={`/cleaner/chat/${group.customerId}`}
                  className="block w-full rounded-xl bg-blue-600 py-3 text-[17px] font-bold text-white hover:bg-blue-700"
                >
                  {t("req_open_chat")}
                </Link>
                {/* The same "Add to Google Calendar" the confirmed clean offers later, right here. The booking
                    in this list still says pending, so it is shown as the accepted clean it now is. */}
                <AddToCalendarButton
                  booking={{ ...accepted, status: "accepted" }}
                  role="cleaner"
                  lang={lang === "he" ? "he" : "en"}
                  withName={group.name}
                  hourlyRate={hourlyRate}
                  otherUserId={group.customerId}
                  fullWidth
                />
                <button onClick={close} className="w-full rounded-xl border border-field bg-white py-3 text-[17px] font-bold text-gray-900 hover:bg-gray-100">
                  {t("req_done")}
                </button>
              </div>
            ) : selected ? (
              <div className="px-5 pb-3">
                {remaining.length > 1 && (
                  <div className="border-t border-gray-200 py-3">
                    <p className="text-sm font-bold text-gray-900 mb-1.5">{t("req_days_title")}</p>
                    <div className="flex flex-wrap gap-2">
                      {remaining.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(b.id);
                            setConfirmingDecline(false);
                            setError(null);
                          }}
                          aria-pressed={b.id === selected.id}
                          className={`flex-1 min-h-10 whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm font-bold transition-colors ${
                            b.id === selected.id ? "border-blue-600 bg-blue-600 text-white" : "border-field bg-white text-gray-900 hover:bg-gray-100"
                          }`}
                        >
                          {dayLabel(b)} · {b.scheduled_start.slice(0, 5)}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-gray-500 mt-1.5">{t("req_days_hint")}</p>
                  </div>
                )}

                <div className="border-t border-gray-200 py-3">
                  <BookingRequestSummary
                    data={buildBookingSummaryData(selected, homeInfo, hourlyRate)}
                    cleanerName={group.name}
                    lang={lang}
                    readerIsHost={false}
                  />
                  {selected.duration_flexible && <p className="mt-3 text-sm font-semibold text-red-600">{t("req_duration_not_sure")}</p>}
                </div>

                <div className="border-t border-gray-200 py-3">
                  <p className="text-sm font-bold text-gray-900 mb-0.5">{t("req_address")}</p>
                  <p className="text-base text-gray-700">{selected.address}</p>
                </div>

                {error && <p className="text-base text-red-600 bg-red-50 rounded-xl px-4 py-3">{error}</p>}

                {/* Pinned to the bottom of the modal so Accept/Decline never scroll out of reach. */}
                <div className="sticky bottom-0 -mx-5 border-t border-gray-200 bg-white px-5 pt-3 pb-1">
                {confirmingDecline ? (
                    <div className="space-y-2">
                      <p className="text-sm text-gray-600 text-center">{t("req_decline_confirm")}</p>
                      <div className="flex gap-3">
                        <button
                          onClick={() => setConfirmingDecline(false)}
                          disabled={!!loading}
                          className="flex-1 min-h-[50px] rounded-xl border border-field bg-white py-3 text-[17px] font-bold text-gray-900 hover:bg-gray-100 disabled:opacity-50"
                        >
                          {t("req_decline_no")}
                        </button>
                        <button
                          onClick={() => respond("declined")}
                          disabled={!!loading}
                          className="flex-1 min-h-[50px] rounded-xl bg-red-600 py-3 text-[17px] font-bold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {loading === "declined" ? t("req_declining") : t("req_decline_yes")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-3">
                      <button
                        onClick={() => respond("accepted")}
                        disabled={!!loading}
                        className="flex-1 min-h-[50px] rounded-xl bg-green-600 py-3 text-[17px] font-bold text-white hover:bg-green-700 disabled:opacity-50"
                      >
                        {loading === "accepted" ? t("req_accepting") : t("req_accept")}
                      </button>
                      <button
                        onClick={() => setConfirmingDecline(true)}
                        disabled={!!loading}
                        className="flex-1 min-h-[50px] rounded-xl border border-field bg-white py-3 text-[17px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        {t("req_decline")}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}
