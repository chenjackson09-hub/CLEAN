import { notFound, redirect } from 'next/navigation'
import { unstable_noStore as noStore } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdmin } from '@/app/admin/requireAdmin'
import { fetchUnfinishedIds } from '@/lib/onboarding/unfinished'
import { fetchCustomerAreas } from '@/lib/localities/areaNames'
import { fetchCindyVerified } from '@/lib/cindyVerified'
import type { ReviewItem } from '@/components/HostProfileReviews'
import type { Customer } from '@/types/database'
import type { ApplicationStatus } from '@/lib/types/application'
import { HostReview } from './HostReview'

export const dynamic = 'force-dynamic'

// A host's profile for the admin, so a sign-up can be read before approving or rejecting it.
export default async function AdminHostPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string }>
}) {
  noStore()
  if (!(await isAdmin())) redirect('/login')

  const { id } = await params
  const { from } = await searchParams
  const admin = createAdminClient()

  const [{ data: profile }, { data: customer }, { data: authData }, { data: reviewRows }, unfinished] = await Promise.all([
    admin.from('profiles').select('role, full_name, phone, avatar_url').eq('id', id).maybeSingle<{
      role: string
      full_name: string | null
      phone: string | null
      avatar_url: string | null
    }>(),
    admin.from('customers').select('*').eq('id', id).maybeSingle<Customer>(),
    admin.auth.admin.getUserById(id),
    admin
      .from('ratings')
      .select('id, score, review_text, updated_at, rater:profiles!rater_id(full_name)')
      .eq('ratee_id', id)
      .eq('ratee_role', 'customer')
      .not('review_text', 'is', null)
      .order('updated_at', { ascending: false })
      .returns<{ id: string; score: number; review_text: string; rater: { full_name: string | null } | null }[]>(),
    fetchUnfinishedIds(admin),
  ])

  if (!profile || profile.role !== 'customer' || !customer) notFound()

  const town = (await fetchCustomerAreas(admin, [id])).get(id)?.en ?? null
  const cindyVerified = (await fetchCindyVerified(admin, 'customers', [id])).has(id)

  const reviews: ReviewItem[] = (reviewRows ?? []).map(r => ({
    id: r.id,
    score: r.score,
    reviewText: r.review_text,
    reviewerName: r.rater?.full_name ?? '',
  }))

  const createdAt = authData?.user?.created_at
  // The paths of the private home photos stay on the server; only how many there are goes out.
  const { home_photos: homePhotos, ...host } = customer as Customer & { home_photos?: string[] | null }

  return (
    <div className="px-6 py-6">
      <HostReview
        hostId={id}
        fullName={profile.full_name ?? ''}
        avatarUrl={profile.avatar_url}
        // Home notes are a private booking detail and aren't needed to review a sign-up, and
        // private home photos are promised to requested cleaners only: neither is sent here.
        customer={{ ...host, home_instructions: null }}
        privatePhotoCount={homePhotos?.length ?? 0}
        reviews={reviews}
        town={town}
        cindyVerified={cindyVerified}
        email={authData?.user?.email ?? ''}
        phone={profile.phone ?? ''}
        address={customer.address ?? ''}
        signedUp={createdAt ? new Date(createdAt).toLocaleDateString() : ''}
        status={(customer.status ?? 'approved') as ApplicationStatus}
        adminNotes={(customer as { admin_notes?: string | null }).admin_notes ?? null}
        unfinished={unfinished.has(id)}
        backHref={from === 'hosts' ? '/admin/customers' : '/admin/applications'}
      />
    </div>
  )
}
