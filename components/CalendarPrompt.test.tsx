import { screen, fireEvent } from '@testing-library/react'
import { renderWithLanguage as render } from '@/lib/i18n/testUtils'
import { CalendarPrompt } from './CalendarPrompt'
import type { CalendarOffer } from '@/lib/calendarOffers'

const offer = (id: string, cleanerName: string): CalendarOffer => ({
  id, status: 'accepted', scheduled_date: '2099-12-03', scheduled_start: '09:00:00', duration_hours: 3,
  cleaning_type: 'regular', area: null, cleanerId: 'c1', cleanerName, hourlyRate: 90,
})

beforeEach(() => localStorage.clear())

describe('CalendarPrompt', () => {
  it('asks about a newly confirmed clean and links to Google Calendar', () => {
    render(<CalendarPrompt offers={[offer('b1', 'Noa R.')]} />)
    expect(screen.getByRole('alertdialog', { name: 'Your clean is confirmed' })).toHaveTextContent('Noa R.')
    expect(screen.getByRole('link', { name: /add to google calendar/i })).toHaveAttribute('href', expect.stringContaining('calendar.google.com'))
  })

  it('does not ask again after "Not now", and moves on to the next clean', () => {
    const offers = [offer('b1', 'Noa R.'), offer('b2', 'Dana L.')]
    const { unmount } = render(<CalendarPrompt offers={offers} />)
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Dana L.')
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    unmount()
    render(<CalendarPrompt offers={offers} />)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('keeps the link on screen after it is tapped, then closes on "Done"', () => {
    render(<CalendarPrompt offers={[offer('b1', 'Noa R.')]} />)
    const link = screen.getByRole('link', { name: /add to google calendar/i })
    link.addEventListener('click', (e) => e.preventDefault())
    fireEvent.click(link)
    expect(link).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
