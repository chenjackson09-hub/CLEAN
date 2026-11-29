"use client";

import Image from "next/image";
import Link from "next/link";
import { shortName } from "@/lib/chatFormat";
import type { ConversationSummary } from "@/lib/chat";
import { useDocLang } from "./useDocLang";

const STRINGS = {
  en: { title: "Chat", empty: "No conversations yet. Once a cleaner accepts a booking, your chat appears here.", noMessages: "Say hello 👋" },
  he: { title: "צ'אט", empty: "אין שיחות עדיין. ברגע שמנקה מאשר/ת הזמנה, הצ'אט יופיע כאן.", noMessages: "אפשר להגיד שלום 👋" },
} as const;

export default function ConversationListView({
  rows,
  role,
  basePath,
}: {
  rows: ConversationSummary[];
  role: "host" | "cleaner";
  basePath: string;
}) {
  const s = STRINGS[useDocLang()];
  return (
    <div className="max-w-xl mx-auto px-2 sm:px-0 pt-4">
      <h1 className="text-[26px] leading-tight font-bold tracking-tight text-gray-900 mb-4">{s.title}</h1>
      {rows.length === 0 ? (
        <p className="border-y border-gray-200 text-sm text-gray-500 py-6 text-center">{s.empty}</p>
      ) : (
        <ul className="border-y border-gray-200 divide-y divide-gray-200">
          {rows.map((r) => {
            const name = role === "host" ? shortName(r.name) : r.name;
            return (
              <li key={r.otherId}>
                <Link href={`${basePath}/${r.otherId}`} className="flex items-center gap-3.5 py-3 hover:bg-gray-50">
                  <div className="w-11 h-11 rounded-full bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center text-gray-700 font-semibold">
                    {r.avatarUrl ? (
                      <Image src={r.avatarUrl} alt="" width={44} height={44} className="object-cover w-full h-full" />
                    ) : (
                      name.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[16.5px] font-semibold text-gray-900 truncate"><bdi>{name}</bdi></p>
                    <p className="text-sm text-gray-500 truncate">{r.lastBody ?? s.noMessages}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
