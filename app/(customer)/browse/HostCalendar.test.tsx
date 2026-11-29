import { screen, fireEvent, within, waitFor, act } from '@testing-library/react'
import { renderWithLanguage as render } from '@/lib/i18n/testUtils'
import { HostCalendar } from './HostCalendar'
import type { HostBooking } from '@/lib/hostCalendar'
import type { CleanerResult } from '@/lib/types/cleaner'

jest.mock('./CleanerCard', () => ({
  CleanerCard: ({ cleaner, cleanGroupId, duration, location, prefill }: { cleaner: CleanerResult; cleanGroupId?: string; duration?: number; location?: string; prefill?: { notes?: string } }) => (
    <div data-testid="cleaner-card" data-group={cleanGroupId ?? ''} data-duration={duration ?? ''} data-location={location ?? ''} data-notes={prefill?.notes ?? ''}>{cleaner.full_name}</div>
  ),
}))

const mockSave = jest.fn()
const mockClear = jest.fn()
jest.mock('./watchActions', () => ({
  saveDayWatch: (...a: unknown[]) => mockSave(...a),
  clearDayWatch: (...a: unknown[]) => mockClear(...a),
}))

const cleaner = (id: string, name: string): CleanerResult =>
  ({ id, full_name: name, avatar_url: null, bio: '', service_types: [], hourly_rate: 50, years_experience: 1, languages: [], distance_km: 1, rating_avg: null, rating_count: 0 }) as CleanerResult

const booked: HostBooking = {
  id: 'b1', date: '2026-10-15', start: '09:00', durationHours: 3, status: 'accepted',
  cleanerId: 'c1', cleanerName: 'Noa Rosen', groupId: null, slotStart: '09:00', slotEnd: '15:00',
}
const asked: HostBooking = { ...booked, id: 'b2', date: '2026-10-16', status: 'pending', cleanerId: 'c2', cleanerName: 'Dana Levi', slotStart: null, slotEnd: null }

const base = {
  todayStr: '2026-10-05',
  hasLocation: true,
  locationError: false,
  location: 'Tel Aviv',
  cleaners: [cleaner('c3', 'Free Cleaner')],
  dayAvail: { '2026-10-20': [{ id: 'c3', slots: [{ start: '08:00', end: '16:00' }] }] },
  bookings: [booked, asked],
}

const cell = (date: string) => document.querySelector(`[data-date="${date}"]`) as HTMLElement

describe('HostCalendar', () => {
  it('shows a booked day in green with the whole block, and requested days as asked', () => {
    render(<HostCalendar {...base} />)
    expect(within(cell('2026-10-15')).getByText('9-15')).toBeInTheDocument()
    expect(cell('2026-10-15').className).toContain('bg-green-100')
    expect(cell('2026-10-16').className).toContain('bg-orange-100')
  })

  it('opens the day sheet with the booked cleaner linking to their profile and chat', () => {
    render(<HostCalendar {...base} />)
    fireEvent.click(cell('2026-10-15'))
    expect(screen.getByRole('link', { name: 'Noa R.' })).toHaveAttribute('href', '/cleaners/c1')
    expect(screen.getByRole('link', { name: /chat with noa r\./i })).toHaveAttribute('href', '/chat/c1')
  })

  it('lists free cleaners on a free day, without a frame id in single-day mode', () => {
    render(<HostCalendar {...base} />)
    fireEvent.click(cell('2026-10-20'))
    expect(screen.getByTestId('cleaner-card')).toHaveAttribute('data-group', '')
  })

  it('flexible mode collects days and tags requests with one shared frame id', () => {
    render(<HostCalendar {...base} />)
    fireEvent.click(screen.getByRole('button', { name: 'Flexible days' }))
    fireEvent.click(cell('2026-10-20'))
    fireEvent.click(cell('2026-10-21'))
    expect(screen.getByText('2 days selected')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Find cleaners' }))
    expect(screen.getByTestId('cleaner-card').getAttribute('data-group')).not.toBe('')
  })

  it('does not let past days be picked in flexible mode', () => {
    render(<HostCalendar {...base} />)
    fireEvent.click(screen.getByRole('button', { name: 'Flexible days' }))
    fireEvent.click(cell('2026-10-02'))
    expect(screen.getByText('0 days selected')).toBeInTheDocument()
  })

  it('"Find another cleaner" opens the cancelled request’s day with details carried over, without the cleaner who cancelled', () => {
    const props = {
      ...base,
      cleaners: [cleaner('c3', 'Free Cleaner'), cleaner('c9', 'Maya Levi')],
      dayAvail: { '2026-10-20': [
        { id: 'c3', slots: [{ start: '08:00', end: '16:00' }] },
        { id: 'c9', slots: [{ start: '08:00', end: '16:00' }] },
      ] },
      rebook: {
        bookingId: 'old', date: '2026-10-20', cleanerId: 'c9', cleanerName: 'Maya Levi', address: '12 Herzl, Haifa', duration: 3,
        prefill: { startTime: '10:00', notes: 'Key under the mat', extras: ['oven'], petsPresent: false, hostPresent: true },
      },
    }
    render(<HostCalendar {...props} />)
    // the sheet is already open on the right day, with a banner
    expect(screen.getByText(/Maya L\. had to cancel this cleaning/)).toBeInTheDocument()
    const cards = screen.getAllByTestId('cleaner-card')
    expect(cards).toHaveLength(1)
    expect(cards[0]).toHaveTextContent('Free Cleaner')
    expect(cards[0]).toHaveAttribute('data-duration', '3')
    expect(cards[0]).toHaveAttribute('data-location', '12 Herzl, Haifa')
    expect(cards[0]).toHaveAttribute('data-notes', 'Key under the mat')
  })

  it('says why a request is closed', () => {
    const closed = (id: string, reason: HostBooking['closedReason']): HostBooking => ({
      ...asked, id, date: '2026-10-22', status: 'cancelled', closedReason: reason, cleanerName: `Cleaner ${id}`,
    })
    render(<HostCalendar {...base} bookings={[closed('a', 'other_accepted'), closed('b', 'expired'), closed('c', 'you_cancelled')]} />)
    fireEvent.click(cell('2026-10-22'))
    expect(screen.getByText('Another request was accepted')).toBeInTheDocument()
    expect(screen.getByText('No answer in 24 h')).toBeInTheDocument()
    expect(screen.getByText('You cancelled')).toBeInTheDocument()
  })
})

describe('HostCalendar "notify me"', () => {
  const none = { watches: [], allowed: false }

  beforeEach(() => {
    jest.clearAllMocks()
    mockSave.mockResolvedValue({ success: true })
    mockClear.mockResolvedValue({ success: true })
  })

  const click = async (name: RegExp | string) => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name }))
    })
  }

  it('offers it on a future day with no cleaners, and asks for approval the first time', async () => {
    render(<HostCalendar {...base} alerts={none} />)
    fireEvent.click(cell('2026-10-25'))
    await click(/Notify me if a cleaner is free this day/)
    expect(screen.getByRole('alertdialog', { name: 'Allow notifications?' })).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()
    await click('Allow and notify me')
    expect(mockSave).toHaveBeenCalledWith({ days: ['2026-10-25'], group: null, notify: true, consent: true })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(screen.getByText(/We’ll tell you when a cleaner is free this day/)).toBeInTheDocument()
    expect(cell('2026-10-25').querySelector('[data-bell]')).not.toBeNull()
  })

  it('turns on straight away once allowed, and can be stopped', async () => {
    render(<HostCalendar {...base} alerts={{ watches: [], allowed: true }} />)
    fireEvent.click(cell('2026-10-25'))
    await click(/Notify me if a cleaner is free this day/)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(mockSave).toHaveBeenCalledWith({ days: ['2026-10-25'], group: null, notify: true, consent: false })
    await click('Stop notifications')
    expect(mockClear).toHaveBeenCalledWith({ date: '2026-10-25', group: null, remove: false })
    expect(cell('2026-10-25').querySelector('[data-bell]')).toBeNull()
  })

  it('is not offered where there are cleaners, on past days, without an address, or when unavailable', () => {
    const { unmount } = render(<HostCalendar {...base} alerts={none} />)
    fireEvent.click(cell('2026-10-20'))
    expect(screen.queryByRole('button', { name: /Notify me/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(cell('2026-10-02'))
    expect(screen.queryByRole('button', { name: /Notify me/ })).not.toBeInTheDocument()
    unmount()

    const second = render(<HostCalendar {...base} hasLocation={false} alerts={none} />)
    fireEvent.click(cell('2026-10-25'))
    expect(screen.queryByRole('button', { name: /Notify me/ })).not.toBeInTheDocument()
    second.unmount()

    render(<HostCalendar {...base} />)
    fireEvent.click(cell('2026-10-25'))
    expect(screen.getByText('No cleaners are free this day.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Notify me/ })).not.toBeInTheDocument()
  })

  it('saves flexible days, then asks whether to notify about them', async () => {
    render(<HostCalendar {...base} alerts={none} />)
    fireEvent.click(screen.getByRole('button', { name: 'Flexible days' }))
    fireEvent.click(cell('2026-10-25'))
    fireEvent.click(cell('2026-10-26'))
    await click('Save days')
    const first = mockSave.mock.calls[0][0]
    expect(first).toMatchObject({ days: ['2026-10-25', '2026-10-26'], notify: false })
    expect(first.group).toBeTruthy()
    expect(screen.getByRole('alertdialog', { name: 'Your days are saved' })).toBeInTheDocument()
    await click('Allow and notify me')
    expect(mockSave.mock.calls[1][0]).toEqual({ days: ['2026-10-25', '2026-10-26'], group: first.group, notify: true, consent: true })
    expect(cell('2026-10-26').className).toContain('ring-blue-500')
  })

  it('keeps the days saved when the host answers "Not now"', async () => {
    render(<HostCalendar {...base} alerts={none} />)
    fireEvent.click(screen.getByRole('button', { name: 'Flexible days' }))
    fireEvent.click(cell('2026-10-25'))
    fireEvent.click(cell('2026-10-26'))
    await click('Save days')
    await click('Not now')
    expect(mockSave).toHaveBeenCalledTimes(1)
    expect(cell('2026-10-25').className).toContain('ring-blue-500')
    expect(cell('2026-10-25').querySelector('[data-bell]')).toBeNull()
  })

  it('opens a saved day with the whole set, so requests share its frame, and can remove it', async () => {
    const watches = ['2026-10-20', '2026-10-21'].map((date) => ({ date, group: 'g1', notify: false, notified: false }))
    render(<HostCalendar {...base} alerts={{ watches, allowed: true }} />)
    fireEvent.click(cell('2026-10-20'))
    expect(screen.getByTestId('cleaner-card')).toHaveAttribute('data-group', 'g1')
    expect(screen.getByRole('button', { name: /21 Oct/ })).toBeInTheDocument()
    await click('Remove saved days')
    expect(mockClear).toHaveBeenCalledWith({ date: '2026-10-20', group: 'g1', remove: true })
    expect(cell('2026-10-21').className).not.toContain('ring-blue-500')
  })

  // From June to October.
  const toOctober = () => {
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: '›' }))
  }

  it('does not offer it further ahead than it can be saved, and says why', () => {
    render(<HostCalendar {...base} todayStr="2026-06-01" alerts={none} />)
    toOctober()
    fireEvent.click(cell('2026-10-25'))
    expect(screen.queryByRole('button', { name: /Notify me/ })).not.toBeInTheDocument()
    expect(screen.getByText(/days in the next 4 months/)).toBeInTheDocument()
  })

  it('stops flexible picking at the limits and explains them', () => {
    const { unmount } = render(<HostCalendar {...base} todayStr="2026-06-01" alerts={none} />)
    fireEvent.click(screen.getByRole('button', { name: 'Flexible days' }))
    toOctober()
    fireEvent.click(cell('2026-10-25'))
    expect(screen.getByText('0 days selected')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('up to 31 days')
    unmount()

    render(<HostCalendar {...base} alerts={none} />)
    fireEvent.click(screen.getByRole('button', { name: 'Flexible days' }))
    for (let d = 5; d <= 31; d++) fireEvent.click(cell(`2026-10-${String(d).padStart(2, '0')}`))
    fireEvent.click(screen.getByRole('button', { name: '›' }))
    for (let d = 1; d <= 5; d++) fireEvent.click(cell(`2026-11-0${d}`))
    expect(screen.getByText('31 days selected')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('"Notify me" from the cleaners sheet covers all the picked days', async () => {
    render(<HostCalendar {...base} alerts={{ watches: [], allowed: true }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Flexible days' }))
    fireEvent.click(cell('2026-10-25'))
    fireEvent.click(cell('2026-10-26'))
    fireEvent.click(screen.getByRole('button', { name: 'Find cleaners' }))
    await click(/Notify me about these days/)
    expect(mockSave.mock.calls[0][0]).toMatchObject({ days: ['2026-10-25', '2026-10-26'], notify: true })
    expect(mockSave.mock.calls[0][0].group).toBeTruthy()
  })

  it('keeps an existing notification when the day is saved with others', async () => {
    const watches = [{ date: '2026-10-25', group: null, notify: true, notified: false }]
    render(<HostCalendar {...base} alerts={{ watches, allowed: true }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Flexible days' }))
    fireEvent.click(cell('2026-10-25'))
    fireEvent.click(cell('2026-10-26'))
    await click('Save days')
    await click('Not now')
    expect(cell('2026-10-25').querySelector('[data-bell]')).not.toBeNull()
    expect(cell('2026-10-26').querySelector('[data-bell]')).toBeNull()
  })

  it('tells a host in a closed area that alerts wait until it opens', () => {
    const watches = [{ date: '2026-10-25', group: null, notify: true, notified: false }]
    render(<HostCalendar {...base} areaClosed alerts={{ watches, allowed: true }} />)
    fireEvent.click(cell('2026-10-25'))
    expect(screen.getByText(/once your area is open/)).toBeInTheDocument()
  })

  it('does not offer "notify me" again once an alert is on or a cleaner is there', () => {
    const watches = ['2026-10-20', '2026-10-21'].map((date) => ({ date, group: 'g1', notify: true, notified: date === '2026-10-20' }))
    render(<HostCalendar {...base} alerts={{ watches, allowed: true }} />)
    fireEvent.click(cell('2026-10-20'))
    expect(screen.getByTestId('cleaner-card')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Notify me/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /21 Oct/ }))
    expect(screen.queryByRole('button', { name: /Notify me/ })).not.toBeInTheDocument()
  })

  it('drops the flexible days once one of their requests is confirmed', () => {
    const { rerender } = render(<HostCalendar {...base} bookings={[]} alerts={none} />)
    fireEvent.click(screen.getByRole('button', { name: 'Flexible days' }))
    fireEvent.click(cell('2026-10-20'))
    fireEvent.click(cell('2026-10-21'))
    fireEvent.click(screen.getByRole('button', { name: 'Find cleaners' }))
    const groupId = screen.getByTestId('cleaner-card').getAttribute('data-group') as string
    expect(screen.getByRole('button', { name: /21 Oct/ })).toBeInTheDocument()
    rerender(<HostCalendar {...base} bookings={[{ ...booked, date: '2026-10-20', groupId }]} alerts={none} />)
    expect(screen.queryByRole('button', { name: /21 Oct/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Flexible days' })).toHaveAttribute('aria-pressed', 'false')
    expect(cell('2026-10-21').className).not.toContain('ring-blue-500')
  })

  it('opens the day a notification points to', () => {
    render(<HostCalendar {...base} alerts={none} openDay="2026-10-20" />)
    expect(screen.getByRole('dialog', { name: /20 October/ })).toBeInTheDocument()
  })

  it('says so when saving fails', async () => {
    mockSave.mockResolvedValue({ error: 'failed' })
    render(<HostCalendar {...base} alerts={{ watches: [], allowed: true }} />)
    fireEvent.click(cell('2026-10-25'))
    await click(/Notify me if a cleaner is free this day/)
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't save that")
  })
})
