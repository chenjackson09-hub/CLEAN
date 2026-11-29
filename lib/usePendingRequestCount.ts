'use client'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

// The number on the cleaner's Requests tab. The layout that first counts it isn't rendered again
// when the cleaner moves between pages, so it is counted again on every page change — otherwise
// the badge can show a request that has already been answered (or miss a new one).
export function usePendingRequestCount(cleanerId: string, fromServer: number): number {
  const pathname = usePathname()
  const [count, setCount] = useState(fromServer)

  useEffect(() => setCount(fromServer), [fromServer])

  useEffect(() => {
    let live = true
    async function recount() {
      try {
        const { count: now, error } = await createClient()
          .from('bookings')
          .select('id', { count: 'exact', head: true })
          .eq('cleaner_id', cleanerId)
          .eq('status', 'pending')
          .gt('response_deadline', new Date().toISOString())
        if (live && !error && now != null) setCount(now)
      } catch {
        // The number from the page load stays.
      }
    }
    void recount()
    return () => {
      live = false
    }
  }, [pathname, cleanerId])

  return count
}
