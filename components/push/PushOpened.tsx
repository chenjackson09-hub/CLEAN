"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A tapped phone notification opens an address ending in ?pn=<bell entry>. That entry is
// marked read (with the person's own session, so only their own can change) and the extra
// part is taken off the address.
export default function PushOpened() {
  const pathname = usePathname();

  useEffect(() => {
    // After the router has set itself up, so the address change goes through it.
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      const id = url.searchParams.get("pn");
      if (id === null) return;
      url.searchParams.delete("pn");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      if (!ID.test(id)) return;
      // A query is only sent once something waits for it, hence the then().
      createClient()
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id)
        .is("read_at", null)
        .then(({ error }: { error: { message: string } | null }) => {
          if (error) console.error("push: could not mark the notification read", error.message);
        });
    }, 0);
    return () => clearTimeout(timer);
  }, [pathname]);

  return null;
}
