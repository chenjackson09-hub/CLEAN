import { redirect } from 'next/navigation'
import { unstable_noStore as noStore } from 'next/cache'
import { israelToday, monthRange, parseParams } from '@/lib/adminAvailability'
import { isAdmin } from '@/app/admin/requireAdmin'
import { loadMissing, loadMissingCounts, loadRange } from './data'
import { AvailabilityView } from './AvailabilityView'

export const dynamic = 'force-dynamic'

// Read-only: who has availability (cleaners) or asked for a day (hosts), by month, day and person.
export default async function AdminAvailabilityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  noStore()
  // The layout checks this too, but pages render alongside layouts — so check here as well.
  if (!(await isAdmin())) redirect('/login')

  const today = israelToday()
  const params = parseParams(await searchParams, today)

  let range = null
  let missing = null
  let missingCounts = { cleaner: 0, host: 0 }
  if (params.view === 'missing') {
    missing = await loadMissing(today)
    for (const row of missing) missingCounts[row.person.role] += 1
  } else {
    const { from, to } = params.day ? { from: params.day, to: params.day } : monthRange(params.month)
    ;[range, missingCounts] = await Promise.all([loadRange(from, to), loadMissingCounts(today)])
  }

  return (
    <div className="px-4 py-6 sm:px-6">
      <AvailabilityView today={today} params={params} range={range} missing={missing} missingCounts={missingCounts} />
    </div>
  )
}
