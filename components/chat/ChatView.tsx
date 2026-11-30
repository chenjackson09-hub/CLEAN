"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useDocLang } from "./useDocLang";
import { reasonLabel } from "@/lib/cancellationText";
import { sendMessage, loadOlderMessages } from "@/lib/actions/chat";
import {
  buildTimeline,
  firstName,
  formatBookingDate,
  formatDividerLabel,
  mergeMessages,
  type ChatBookingCard,
  type ChatMessage,
} from "@/lib/chatFormat";
import { isolateName } from "@/lib/bidi";

// Own EN/HE strings (the chat spans both i18n systems; see useDocLang).
const STRINGS = {
  en: {
    matchedCleaner: "Matched cleaner",
    matchedHost: "Matched host",
    placeholder: "Message {name}…",
    send: "Send message",
    back: "Back to messages",
    upcoming: "Upcoming Clean",
    completed: "Clean Completed",
    cancelled: "Clean Cancelled",
    cancelledByYou: "Cleaning cancelled by you",
    cancelledByName: "Cleaning cancelled by {name}",
    reasonLabel: "Reason",
    findAnother: "Find another cleaner",
    start: "Start",
    rate: "Rate",
    location: "Location",
    perHour: "/hr",
    loadEarlier: "Load earlier messages",
    loading: "Loading…",
    empty: "You're matched! Say hello.",
    failed: "Not sent. Tap to retry.",
    sending: "Sending…",
    showBookings: "Show booking summaries",
    hideBookings: "Hide booking summaries",
    expand: "Show details",
    collapse: "Hide details",
  },
  he: {
    matchedCleaner: "המנקה שלכם",
    matchedHost: "המארח שלכם",
    placeholder: "הודעה ל{name}…",
    send: "שליחת הודעה",
    back: "חזרה להודעות",
    upcoming: "ניקיון קרוב",
    completed: "הניקיון הושלם",
    cancelled: "הניקיון בוטל",
    cancelledByYou: "הניקיון בוטל על ידך",
    cancelledByName: "הניקיון בוטל על ידי {name}",
    reasonLabel: "סיבה",
    findAnother: "מצאו מנקה אחר/ת",
    start: "התחלה",
    rate: "תעריף",
    location: "מיקום",
    perHour: "/שעה",
    loadEarlier: "טעינת הודעות קודמות",
    loading: "טוען…",
    empty: "יש התאמה! אפשר להגיד שלום.",
    failed: "לא נשלחה. הקישו לניסיון חוזר.",
    sending: "שולח…",
    showBookings: "הצגת סיכומי הזמנות",
    hideBookings: "הסתרת סיכומי הזמנות",
    expand: "הצגת פרטים",
    collapse: "הסתרת פרטים",
  },
} as const;

type Lang = keyof typeof STRINGS;

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function BookingCard({ card, lang }: { card: ChatBookingCard; lang: Lang }) {
  const s = STRINGS[lang];
  const isCompleted = card.status === "completed";
  const isCancelled = card.status === "cancelled";
  // Upcoming (accepted) cards open by default; past ones start collapsed.
  const [open, setOpen] = useState(!isCompleted && !isCancelled);
  const panelId = `chat-card-${card.booking_id}`;
  const title = `${isCompleted ? s.completed : isCancelled ? s.cancelled : s.upcoming} — ${formatBookingDate(card.scheduled_date, lang)}`;

  const rows: [string, string][] = [
    [s.start, card.scheduled_start.slice(0, 5)],
  ];
  if (card.hourly_rate != null) rows.push([s.rate, `₪${card.hourly_rate}${s.perHour}`]);
  if (card.address) rows.push([s.location, card.address]);

  return (
    // Only an upcoming clean is tinted (sage); finished and cancelled ones are quiet outlines.
    <div
      className={`rounded-xl border overflow-hidden ${
        isCancelled ? "bg-gray-100 border-gray-200 text-gray-500" : isCompleted ? "border-gray-200 text-gray-500" : "border-green-200 text-gray-900"
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${title}. ${open ? s.collapse : s.expand}`}
        className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 text-start ${
          isCompleted || isCancelled ? "text-sm font-normal" : "text-[15px] font-bold bg-green-50 text-green-800"
        }`}
      >
        <span className="min-w-0 truncate">{title}</span>
        <svg aria-hidden viewBox="0 0 24 24" className={`w-4 h-4 shrink-0 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div id={panelId} className="mx-3.5 py-1 text-[15px] flex flex-col divide-y divide-gray-200">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 py-2">
              <span className="shrink-0 text-gray-500">{label}</span>
              <span className="font-semibold text-end break-words min-w-0">{value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// The permanent "cleaning cancelled" entry in the thread: who, which clean, why,
// and their note. Quiet and neutral. When the cleaner cancelled, the host also
// gets the way forward — "Find another cleaner" reopens the same request.
function CancellationEvent({
  card,
  lang,
  viewerRole,
  otherName,
  canRebook,
}: {
  card: ChatBookingCard;
  lang: Lang;
  viewerRole: "host" | "cleaner";
  otherName: string;
  canRebook: boolean;
}) {
  const s = STRINGS[lang];
  const by = card.cancelled_by as "host" | "cleaner";
  const title = by === viewerRole ? s.cancelledByYou : s.cancelledByName.replace("{name}", isolateName(otherName, lang));
  const reason = reasonLabel(card.cancellation_reason, by, lang);
  return (
    <div className="mx-auto w-full max-w-[90%] rounded-xl border border-gray-200 px-4 py-3 text-center text-sm text-gray-600">
      <p className="font-semibold text-gray-700">{title}</p>
      <p className="mt-0.5">
        {formatBookingDate(card.scheduled_date, lang)} · {card.scheduled_start.slice(0, 5)}
      </p>
      {reason && (
        <p className="mt-1 text-gray-500">
          {s.reasonLabel}: {reason}
        </p>
      )}
      {card.cancellation_message && <p className="mt-1 italic text-gray-500 whitespace-pre-wrap break-words">“{card.cancellation_message}”</p>}
      {canRebook && (
        <Link
          href={`/browse?rebook=${card.booking_id}`}
          className="mt-3 inline-block rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
        >
          {s.findAnother}
        </Link>
      )}
    </div>
  );
}

export default function ChatView({
  conversationId,
  currentUserId,
  currentUserRole,
  other,
  initialMessages,
  initialHasMore,
  cards,
  backHref,
}: {
  conversationId: string;
  currentUserId: string;
  currentUserRole: "host" | "cleaner";
  other: { id: string; name: string; displayName: string; avatarUrl: string | null };
  initialMessages: ChatMessage[];
  initialHasMore: boolean;
  cards: ChatBookingCard[];
  backHref: string;
}) {
  const lang = useDocLang();
  const s = STRINGS[lang];
  const router = useRouter();

  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [draft, setDraft] = useState("");
  const [mounted, setMounted] = useState(false);
  // A per-viewer preference: hide the small booking summaries so the thread reads like a plain conversation.
  const [hideBookings, setHideBookings] = useState(false);
  const [loadingOlder, startLoadingOlder] = useTransition();
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  useEffect(() => setMounted(true), []);
  // Being in the chat means its message notification has been seen — now, and for every
  // message that arrives while it stays open and in view (see the realtime effect below).
  const markChatNotificationsRead = useCallback(() => {
    // A Supabase query is only sent once something waits for its answer, hence the `then`.
    createClient()
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("kind", "chat_message")
      .is("read_at", null)
      .contains("data", { conversation: conversationId })
      .then(({ error }) => {
        if (error) console.error("marking the chat notification read failed", error.message);
      });
  }, [conversationId]);
  useEffect(() => {
    markChatNotificationsRead();
    // Coming back to this tab: whatever arrived while it was hidden has been seen too.
    const onVisible = () => {
      if (document.visibilityState === "visible") markChatNotificationsRead();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [markChatNotificationsRead]);
  useEffect(() => {
    try {
      setHideBookings(localStorage.getItem("chatHideBookings") === "1");
    } catch {
      /* storage unavailable — keep the default */
    }
  }, []);
  const toggleBookings = () =>
    setHideBookings((prev) => {
      try {
        localStorage.setItem("chatHideBookings", prev ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !prev;
    });

  // Server re-renders (router.refresh after a booking change / reconnect)
  // hand us fresh rows; merge them in rather than replacing local state.
  useEffect(() => {
    setMessages((prev) => mergeMessages(prev, initialMessages));
  }, [initialMessages]);

  // Live updates: new messages, new booking cards, and booking status changes
  // (the cards read `bookings`, so a refresh re-renders them from the source
  // of truth). Realtime honours the tables' RLS, so only participants get rows.
  useEffect(() => {
    const supabase = createClient();
    const bookingFilter =
      currentUserRole === "host" ? `customer_id=eq.${currentUserId}` : `cleaner_id=eq.${currentUserId}`;
    let hasConnected = false;

    const channel = supabase
      .channel(`chat-${conversationId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const m = payload.new as ChatMessage;
          setMessages((prev) => mergeMessages(prev, [m]));
        }
      )
      // A message in THIS chat just raised a bell entry for me: I'm looking at the chat,
      // so it's already seen (skipped while the tab is hidden — that one stays unread).
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${currentUserId}` },
        (payload) => {
          const n = payload.new as { kind?: string; data?: { conversation?: string } | null };
          if (n.kind === "chat_message" && n.data?.conversation === conversationId && document.visibilityState === "visible") {
            markChatNotificationsRead();
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "conversation_bookings", filter: `conversation_id=eq.${conversationId}` },
        () => router.refresh()
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "bookings", filter: bookingFilter },
        () => router.refresh()
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // After a reconnect, pull anything we missed while offline.
        if (hasConnected) router.refresh();
        hasConnected = true;
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId, currentUserId, currentUserRole, router, markChatNotificationsRead]);

  const fullTimeline = useMemo(() => buildTimeline(messages, cards, mounted), [messages, cards, mounted]);
  // Without the booking summaries, a date divider that only introduced a summary
  // would be left hanging — keep a divider only when a message follows it.
  const timeline = useMemo(() => {
    if (!hideBookings) return fullTimeline;
    const withoutCards = fullTimeline.filter((i) => i.kind !== "card");
    return withoutCards.filter((item, idx) => item.kind !== "divider" || withoutCards[idx + 1]?.kind === "message");
  }, [fullTimeline, hideBookings]);

  // Keep the newest message in view unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [timeline]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const deliver = useCallback(
    async (clientId: string, body: string) => {
      const res = await sendMessage(conversationId, body, clientId);
      if ("error" in res) {
        setMessages((prev) => prev.map((m) => (m.client_id === clientId ? { ...m, status: "failed" } : m)));
        return;
      }
      setMessages((prev) => mergeMessages(prev, [res.message]));
    },
    [conversationId]
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    const clientId = crypto.randomUUID();
    stickToBottom.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: `local-${clientId}`,
        client_id: clientId,
        sender_id: currentUserId,
        body,
        created_at: new Date().toISOString(),
        status: "sending",
      },
    ]);
    setDraft("");
    void deliver(clientId, body);
  };

  const retry = (m: ChatMessage) => {
    if (!m.client_id) return;
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, status: "sending" } : x)));
    void deliver(m.client_id, m.body);
  };

  const loadEarlier = () => {
    const oldest = messages.find((m) => !m.status);
    if (!oldest) return;
    startLoadingOlder(async () => {
      const res = await loadOlderMessages(conversationId, oldest.created_at);
      if ("error" in res) return;
      stickToBottom.current = false;
      setMessages((prev) => mergeMessages(prev, res.messages));
      setHasMore(res.hasMore);
    });
  };

  const now = new Date();
  const subtitle = currentUserRole === "host" ? s.matchedCleaner : s.matchedHost;

  return (
    <div className="flex flex-col h-[calc(100dvh-8.25rem-var(--sab))] -mx-3 sm:mx-auto sm:max-w-xl bg-white sm:rounded-2xl sm:border sm:border-gray-200 overflow-hidden">
      <header className="flex items-center gap-2.5 bg-white px-2.5 py-2.5 border-b border-gray-200 shrink-0">
        <Link href={backHref} aria-label={s.back} className="w-9 h-10 shrink-0 rounded-xl flex items-center justify-center text-gray-900 hover:bg-gray-100 rtl:rotate-180">
          <svg aria-hidden viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </Link>
        <div className="w-10 h-10 rounded-full bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center text-gray-700 font-semibold">
          {other.avatarUrl ? (
            <Image src={other.avatarUrl} alt="" width={40} height={40} className="object-cover w-full h-full" />
          ) : (
            other.displayName.charAt(0).toUpperCase()
          )}
        </div>
        <div className="min-w-0">
          <p className="text-[16.5px] font-bold text-gray-900 truncate"><bdi>{other.displayName}</bdi></p>
          <p className="text-[13.5px] font-semibold text-green-800">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={toggleBookings}
          aria-pressed={hideBookings}
          aria-label={hideBookings ? s.showBookings : s.hideBookings}
          title={hideBookings ? s.showBookings : s.hideBookings}
          className={`ms-auto shrink-0 w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
            hideBookings ? "bg-blue-600 text-white" : "text-gray-700 hover:bg-gray-100"
          }`}
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <rect x="4" y="5" width="16" height="15" rx="2" />
            <path strokeLinecap="round" d="M4 10h16M8 3v4M16 3v4" />
            {hideBookings && <path strokeLinecap="round" d="M3 3l18 18" />}
          </svg>
        </button>
      </header>

      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-3 [&>*]:shrink-0">
        {hasMore && (
          <button
            type="button"
            onClick={loadEarlier}
            disabled={loadingOlder}
            className="self-center text-xs text-gray-500 hover:text-gray-800 disabled:opacity-60"
          >
            {loadingOlder ? s.loading : s.loadEarlier}
          </button>
        )}
        {timeline.length === 0 && <p className="text-center text-sm text-gray-500 my-auto">{s.empty}</p>}
        {timeline.map((item) => {
          if (item.kind === "divider") {
            return (
              <p key={item.key} data-divider className="text-center text-xs text-gray-500 my-1">
                {formatDividerLabel(item.date, now, lang)}
              </p>
            );
          }
          if (item.kind === "card") return <BookingCard key={item.key} card={item.card} lang={lang} />;
          if (item.kind === "cancellation") {
            return (
              <CancellationEvent
                key={item.key}
                card={item.card}
                lang={lang}
                viewerRole={currentUserRole}
                otherName={other.displayName}
                // Only after mount (a local date can't hydrate-mismatch), and only while the day hasn't passed.
                canRebook={
                  mounted &&
                  currentUserRole === "host" &&
                  item.card.cancelled_by === "cleaner" &&
                  item.card.scheduled_date >= localToday()
                }
              />
            );
          }

          const m = item.message;
          const mine = m.sender_id === currentUserId;
          // Host messages are always right-aligned and blue-tinted, cleaner messages
          // always left-aligned grey — regardless of who is viewing.
          const fromHost = currentUserRole === "host" ? mine : !mine;
          return (
            <div key={item.key} className={`flex flex-col ${fromHost ? "items-end" : "items-start"}`}>
              <div
                className={`max-w-[80%] rounded-[14px] px-3.5 py-2 text-[15.5px] text-gray-900 whitespace-pre-wrap break-words ${
                  fromHost ? "bg-blue-50" : "bg-gray-100"
                } ${m.status ? "opacity-70" : ""}`}
              >
                {m.body}
              </div>
              {m.status === "failed" && (
                <button type="button" onClick={() => retry(m)} className="mt-1 text-xs text-red-600">
                  {s.failed}
                </button>
              )}
              {m.status === "sending" && <span className="mt-1 text-[11px] text-gray-500">{s.sending}</span>}
            </div>
          );
        })}
      </div>

      <form
        onSubmit={submit}
        className="flex items-center gap-2 bg-white px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-gray-200 shrink-0"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={2000}
          placeholder={s.placeholder.replace("{name}", firstName(other.name))}
          aria-label={s.placeholder.replace("{name}", firstName(other.name))}
          className="flex-1 min-w-0 h-11 rounded-xl bg-gray-100 px-3.5 text-base text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label={s.send}
          className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 disabled:opacity-40 rtl:rotate-180"
        >
          <svg aria-hidden viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 12h15M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>
    </div>
  );
}
