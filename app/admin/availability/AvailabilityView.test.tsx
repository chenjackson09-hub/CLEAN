import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LanguageProvider } from '@/lib/i18n/LanguageContext'
import { parseParams, type Block, type MissingRow, type Person } from '@/lib/adminAvailability'
import { AvailabilityView } from './AvailabilityView'
import { getPersonAvailability } from './actions'

const push = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
jest.mock('./actions', () => ({ getPersonAvailability: jest.fn() }))
const getPerson = getPersonAvailability as jest.Mock

const TODAY = '2026-12-02'
const person = (id: string, role: Person['role'], name: string, extra: Partial<Person> = {}): Person => ({
  id, role, name, avatarUrl: null, approval: 'approved', town: null, joinedAt: '2026-11-01', ...extra,
})
const sarah = person('c1', 'cleaner', 'Sarah Mor')
const james = person('c2', 'cleaner', 'James Lev')
const emma = person('c3', 'cleaner', 'Emma Ron', { approval: 'pending' })
const anna = person('h1', 'host', 'Anna Katz')
const block = (personId: string, state: Block['state'], extra: Partial<Block> = {}): Block => ({
  personId, date: '2026-12-04', state, start: '09:00', end: state === 'free' ? '12:00' : null, hours: state === 'free' ? null : 3, note: null, weekly: false, ...extra,
})
const range = { people: [sarah, james, emma, anna], blocks: [block('c1', 'free'), block('c2', 'free'), block('c3', 'free'), block('h1', 'requested')] }

function show(raw: Record<string, string> = {}, extra: { range?: typeof range | null; missing?: MissingRow[] } = {}) {
  return render(
    <LanguageProvider>
      <AvailabilityView
        today={TODAY}
        params={parseParams(raw, TODAY)}
        range={extra.range === undefined ? range : extra.range}
        missing={extra.missing ?? null}
        missingCounts={{ cleaner: 2, host: 1 }}
      />
    </LanguageProvider>,
  )
}

const cell = (container: HTMLElement, date: string) => container.querySelector(`[data-date="${date}"]`) as HTMLElement

beforeEach(() => {
  jest.clearAllMocks()
  window.localStorage.clear()
  window.history.replaceState(null, '', '/admin/availability')
  getPerson.mockResolvedValue({
    data: { person: sarah, month: '2026-12', monthBlocks: [block('c1', 'free')], upcoming: [block('c1', 'free', { note: 'Mornings only' })], status: 'upcoming', usual: null },
  })
})

describe('month', () => {
  it('shows names, with "+N more" and a host kept visible', () => {
    const { container } = show()
    const day = within(cell(container, '2026-12-04'))
    expect(day.getByRole('button', { name: 'James L.' })).toBeInTheDocument()
    expect(day.getByRole('button', { name: 'Anna K.' })).toHaveAttribute('data-state', 'requested')
    expect(day.queryByRole('button', { name: 'Sarah M.' })).toBeNull()
    expect(day.getByText('+1 more')).toBeInTheDocument()
  })

  it('filters by role and name, keeps it in the address, and clears', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Hosts' }))
    expect(screen.queryByRole('button', { name: 'James L.' })).toBeNull()
    expect(window.location.search).toBe('?role=host')
    await user.type(screen.getByRole('searchbox'), 'zzz')
    expect(screen.getByText('Nobody matches your search or filter.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getByRole('button', { name: 'James L.' })).toBeInTheDocument()
    expect(window.location.search).toBe('')
    expect(push).not.toHaveBeenCalled()
  })

  it('moves between months and opens a day, keeping the filter', async () => {
    const user = userEvent.setup()
    show({ role: 'cleaner' })
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(push).toHaveBeenLastCalledWith('/admin/availability?month=2027-01&role=cleaner', { scroll: false })
    await user.click(screen.getByRole('button', { name: 'Open Friday, 4 December 2026' }))
    expect(push).toHaveBeenLastCalledWith('/admin/availability?day=2026-12-04&role=cleaner', { scroll: false })
  })

  it('says so when the month has nothing', () => {
    show({}, { range: { people: [], blocks: [] } })
    expect(screen.getByText('No availability or requests in this month.')).toBeInTheDocument()
  })

  it('shows the number of people without upcoming dates for the chosen role', async () => {
    const user = userEvent.setup()
    show()
    expect(screen.getByRole('button', { name: /Without upcoming dates/ })).toHaveTextContent('3')
    await user.click(screen.getByRole('button', { name: 'Hosts' }))
    expect(screen.getByRole('button', { name: /Without upcoming dates/ })).toHaveTextContent('1')
  })
})

describe('day', () => {
  it('shows stored hours for cleaners and only a start and estimate for a request', () => {
    show({ day: '2026-12-04' })
    expect(screen.getByRole('heading', { name: 'Friday, 4 December 2026' })).toBeInTheDocument()
    expect(screen.getByText('3 cleaners')).toBeInTheDocument()
    expect(screen.getByText('1 host asked for this day')).toBeInTheDocument()
    expect(screen.getAllByText('09:00–12:00')).toHaveLength(3)
    expect(document.querySelector('[data-state="requested"]')).toHaveTextContent('09:00 · about 3 h')
    expect(document.querySelector('[data-state="requested"]')).not.toHaveTextContent('12:00')
    expect(screen.getByRole('button', { name: /Emma R\./ })).toHaveTextContent('Not approved yet')
  })

  it('goes back to the month with the search kept', async () => {
    const user = userEvent.setup()
    show({ day: '2026-12-04', q: 'anna' })
    await user.click(screen.getByRole('button', { name: /Back to December 2026/ }))
    expect(push).toHaveBeenLastCalledWith('/admin/availability?q=anna', { scroll: false })
  })
})

describe('person panel', () => {
  it('opens from a name, shows dates and notes, and closes with Escape', async () => {
    const user = userEvent.setup()
    show({ day: '2026-12-04' })
    await user.click(screen.getByRole('button', { name: /Sarah M\./ }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(await dialog.findByText('“Mornings only”')).toBeInTheDocument()
    expect(getPerson).toHaveBeenCalledWith('c1', '2026-12')
    expect(dialog.getByRole('link', { name: 'View full profile' })).toHaveAttribute('href', '/cleaners/c1')
    expect(window.location.search).toContain('user=c1')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers no profile link for a host and shows usual days', async () => {
    const user = userEvent.setup()
    getPerson.mockResolvedValue({
      data: { person: anna, month: '2026-12', monthBlocks: [], upcoming: [], status: 'none', usual: { days: ['thu', 'sun'], flexible: true, hours: 3 } },
    })
    show()
    await user.click(screen.getByRole('button', { name: 'Anna K.' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(await dialog.findByText('No requests yet')).toBeInTheDocument()
    expect(dialog.getByText('Sunday, Thursday · flexible')).toBeInTheDocument()
    expect(dialog.queryByRole('link', { name: 'View full profile' })).toBeNull()
  })

  it('shows an error with a retry', async () => {
    const user = userEvent.setup()
    getPerson.mockResolvedValueOnce({ error: 'failed' })
    show()
    await user.click(screen.getByRole('button', { name: 'James L.' }))
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(getPerson).toHaveBeenCalledTimes(2)
  })
})

describe('without upcoming dates', () => {
  const missing: MissingRow[] = [
    { person: sarah, status: 'none', lastDate: null },
    { person: anna, status: 'none', lastDate: null },
    { person: james, status: 'noUpcoming', lastDate: '2026-11-18' },
  ]

  it('words each status by role and filters by status', async () => {
    const user = userEvent.setup()
    show({ view: 'missing' }, { range: null, missing })
    expect(screen.getByRole('button', { name: /Sarah M\./ })).toHaveTextContent('No dates on record')
    expect(screen.getByRole('button', { name: /Anna K\./ })).toHaveTextContent('No requests yet')
    expect(screen.getByRole('button', { name: /James L\./ })).toHaveTextContent('18 Nov 2026')
    await user.selectOptions(screen.getByRole('combobox'), 'noUpcoming')
    expect(screen.queryByRole('button', { name: /Sarah M\./ })).toBeNull()
  })

  it('reads in Hebrew', () => {
    window.localStorage.setItem('clean_lang', 'he')
    show({ view: 'missing' }, { range: null, missing })
    expect(screen.getByRole('heading', { name: 'לוח זמינות' })).toBeInTheDocument()
  })
})
