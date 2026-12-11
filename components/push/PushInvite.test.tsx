import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PushInvite from './PushInvite'
import { getPushSettings } from '@/lib/actions/push'
import { inviteSnoozed, neverInvite, snoozeInvite } from './inviteSnooze'

let mockPath = '/home'
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }))
jest.mock('@/lib/actions/push', () => ({ getPushSettings: jest.fn() }))
const mockSupport = jest.fn()
const mockTurnOn = jest.fn()
const mockTurnedOn = jest.fn()
jest.mock('./browserPush', () => ({ turnedOnHere: (id: string) => mockTurnedOn(id), pushSupport: () => mockSupport(), turnOnPush: (...a: unknown[]) => mockTurnOn(...a) }))
const mockGuide = jest.fn()
const mockInstalled = jest.fn()
const mockCardDismissed = jest.fn()
let mockDevice = { ready: true, standalone: false, ios: false, android: false, canPrompt: false }
jest.mock('@/lib/installState', () => ({
  useInstall: () => mockDevice,
  openInstallGuide: () => mockGuide(),
  wasInstalledHere: () => mockInstalled(),
  installCardDismissed: () => mockCardDismissed(),
}))

const permission = (value: string) => Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: value } })
const iphone = () => { mockDevice = { ...mockDevice, ios: true }; mockSupport.mockReturnValue('ios-needs-install') }
const settings = { available: true, enabled: true }

beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
  mockPath = '/home'
  mockDevice = { ready: true, standalone: false, ios: false, android: false, canPrompt: false }
  permission('default')
  mockSupport.mockReturnValue('supported')
  mockInstalled.mockReturnValue(false)
  mockTurnedOn.mockReturnValue(false)
  window.history.replaceState(null, '', '/')
  mockCardDismissed.mockReturnValue(false)
  ;(getPushSettings as jest.Mock).mockResolvedValue(settings)
})

const show = (role: 'host' | 'cleaner' = 'host') => render(<PushInvite userId="u" publicKey="key" role={role} />)
const button = () => screen.queryByRole('button', { name: 'Turn on notifications' })
const settle = () => new Promise((r) => setTimeout(r, 20))

describe('the invitation', () => {
  it('is a pop-up in the middle of the screen', async () => {
    show()
    expect(await screen.findByRole('dialog', { name: 'Don’t miss an answer' })).toBeInTheDocument()
  })

  it.each(['/browse', '/chat', '/profile'])('also shows on %s', async (path) => {
    mockPath = path
    show()
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('offers it to another account on a device that already allowed notifications', async () => {
    permission('granted')
    show()
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('is remembered for each account separately', async () => {
    snoozeInvite('another-account')
    show()
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('stays away after this device was switched off in the settings', async () => {
    neverInvite('u')
    show()
    await settle()
    expect(button()).not.toBeInTheDocument()
  })

  it('shows a title and two buttons, and asks for nothing by itself', async () => {
    show()
    expect(await screen.findByText('Don’t miss an answer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Maybe later' })).toBeInTheDocument()
    expect(mockTurnOn).not.toHaveBeenCalled()
  })

  it('words it for a cleaner on their pages', async () => {
    mockPath = '/cleaner/requests'
    show('cleaner')
    expect(await screen.findByText('Don’t miss a request')).toBeInTheDocument()
  })

  it.each([
    ['on the notification settings page', () => { mockPath = '/profile/notifications' }],
    ['over a booking opened from a link', () => window.history.replaceState(null, '', '/bookings?booking=1')],
    ['when blocked', () => permission('denied')],
    ['when this account already turned them on here', () => { permission('granted'); mockTurnedOn.mockImplementation((id) => id === 'u') }],
    ['when the browser can’t', () => mockSupport.mockReturnValue('unsupported')],
    ['when not available to the account', () => (getPushSettings as jest.Mock).mockResolvedValue({ available: false })],
    ['when everything is switched off', () => (getPushSettings as jest.Mock).mockResolvedValue({ available: true, enabled: false })],
    ['after Maybe later', () => snoozeInvite('u')],
    ['while the install card is up on an iPhone', iphone],
    ['while the install card is up on Android', () => { mockDevice = { ...mockDevice, android: true, canPrompt: true } }],
    ['in Safari once the app was added', () => { iphone(); mockCardDismissed.mockReturnValue(true); mockInstalled.mockReturnValue(true) }],
  ])('stays away %s', async (_name, arrange) => {
    arrange()
    show()
    await settle()
    expect(button()).not.toBeInTheDocument()
  })

  it('shows on an Android browser that offers no install', async () => {
    mockDevice = { ...mockDevice, android: true }
    show()
    expect(await screen.findByRole('button', { name: 'Turn on notifications' })).toBeInTheDocument()
  })

  it('turns notifications on from the tap and says so', async () => {
    mockTurnOn.mockResolvedValue('on')
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }))
    expect(mockTurnOn).toHaveBeenCalledWith('u', 'key', 'en')
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications are on.')
    await userEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows the install steps on an iPhone that hasn’t added the app', async () => {
    iphone()
    mockCardDismissed.mockReturnValue(true)
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }))
    expect(mockGuide).toHaveBeenCalled()
    expect(mockTurnOn).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([['denied', false], ['dismissed', true]])('goes away when the answer is %s', async (result, snoozed) => {
    mockTurnOn.mockResolvedValue(result)
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }))
    await waitFor(() => expect(button()).not.toBeInTheDocument())
    expect(inviteSnoozed('u')).toBe(snoozed)
  })

  it('stays, with a message, when registering failed', async () => {
    mockTurnOn.mockResolvedValue('failed')
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(button()).toBeEnabled()
  })
})

describe('maybe later', () => {
  it('comes back after 7 days, then 30, then never', () => {
    const day = 24 * 60 * 60 * 1000
    snoozeInvite('u', 0)
    expect(inviteSnoozed('u', 7 * day - 1)).toBe(true)
    expect(inviteSnoozed('u', 7 * day)).toBe(false)
    snoozeInvite('u', 7 * day)
    expect(inviteSnoozed('u', 37 * day - 1)).toBe(true)
    expect(inviteSnoozed('u', 37 * day)).toBe(false)
    snoozeInvite('u', 37 * day)
    expect(inviteSnoozed('u', 10_000 * day)).toBe(true)
  })
})
