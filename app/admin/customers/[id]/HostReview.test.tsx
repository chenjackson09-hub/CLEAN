import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithLanguage as render } from '@/lib/i18n/testUtils'
import { updateCustomerApprovalStatus } from '@/app/admin/actions'
import { HostReview } from './HostReview'
import type { Customer } from '@/types/database'

jest.mock('@/app/admin/actions', () => ({ updateCustomerApprovalStatus: jest.fn().mockResolvedValue({}) }))

const props = {
  hostId: 'h1',
  fullName: 'Test Host',
  avatarUrl: null,
  customer: { id: 'h1', bio: 'We are a small family.', dwelling_type: 'house' } as unknown as Customer,
  privatePhotoCount: 0,
  reviews: [],
  town: { he: 'בית הלל', en: 'Beit Hillel' },
  cindyVerified: false,
  email: 'host@example.com',
  phone: '050',
  address: 'Beit Hillel',
  signedUp: '28/11/2026',
  status: 'pending' as const,
  adminNotes: 'note',
  unfinished: false,
  backHref: '/admin/applications',
}

describe('HostReview', () => {
  beforeEach(() => jest.clearAllMocks())

  it('shows the profile and the contact details', () => {
    render(<HostReview {...props} />)
    expect(screen.getByRole('heading', { name: 'Test Host' })).toBeInTheDocument()
    expect(screen.getByText('We are a small family.')).toBeInTheDocument()
    expect(screen.getByText('host@example.com')).toBeInTheDocument()
  })

  it('approves from the page, keeping the saved notes, then removes the buttons', async () => {
    const user = userEvent.setup()
    render(<HostReview {...props} />)
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    expect(updateCustomerApprovalStatus).toHaveBeenCalledWith('h1', 'approved', 'note')
    expect(screen.getByText('Approved')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })

  it('keeps the buttons and says why when the decision fails', async () => {
    ;(updateCustomerApprovalStatus as jest.Mock).mockResolvedValueOnce({ error: 'Nope' })
    const user = userEvent.setup()
    render(<HostReview {...props} />)
    await user.click(screen.getByRole('button', { name: 'Reject' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Nope')
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument()
  })

  it('offers no decision for an unfinished sign-up or a decided one', () => {
    const { unmount } = render(<HostReview {...props} unfinished />)
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    unmount()
    render(<HostReview {...props} status="approved" />)
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })
})
