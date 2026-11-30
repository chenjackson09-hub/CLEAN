import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import NotificationSettings from './NotificationSettings'
import { getPushSettings, savePushPreferences, enablePushOnDevice } from '@/lib/actions/push'

jest.mock('@/lib/actions/push', () => ({ getPushSettings: jest.fn(), savePushPreferences: jest.fn(), enablePushOnDevice: jest.fn(), disablePushOnDevice: jest.fn() }))
const mockSupport = jest.fn()
jest.mock('./browserPush', () => ({
  pushSupport: () => mockSupport(),
  currentSubscription: jest.fn().mockResolvedValue(null),
  turnOnPush: (...a: unknown[]) => mockTurnOn(...a),
  turnOffPush: jest.fn(),
}))
const mockTurnOn = jest.fn()

const available = { available: true, publicKey: 'key', thisDevice: false, enabled: true, disabled: [] }
const setPermission = (permission: string) => Object.defineProperty(window, 'Notification', { configurable: true, value: { permission } })

beforeEach(() => {
  jest.clearAllMocks()
  mockSupport.mockReturnValue('supported')
  setPermission('default')
  ;(getPushSettings as jest.Mock).mockResolvedValue(available)
  ;(savePushPreferences as jest.Mock).mockResolvedValue({ success: true })
})

const toggle = (name: RegExp) => screen.findByRole('switch', { name })

describe('notification settings', () => {
  it('lists a host’s types, all on, with this device off', async () => {
    render(<NotificationSettings userId="u" role="host" />)
    expect(await toggle(/This device/)).toHaveAttribute('aria-checked', 'false')
    expect(screen.getAllByRole('switch')).toHaveLength(7)
    expect(await toggle(/Answers to your requests/)).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByRole('switch', { name: /Booking requests/ })).not.toBeInTheDocument()
  })

  it('gives a cleaner their own list', async () => {
    render(<NotificationSettings userId="u" role="cleaner" />)
    expect(await toggle(/Booking requests/)).toBeInTheDocument()
    expect(screen.getAllByRole('switch')).toHaveLength(6)
  })

  it('saves a switched-off type', async () => {
    render(<NotificationSettings userId="u" role="host" />)
    await userEvent.click(await toggle(/Messages/))
    expect(savePushPreferences).toHaveBeenCalledWith({ disabled: ['messages'] })
    expect(await toggle(/Messages/)).toHaveAttribute('aria-checked', 'false')
  })

  it('puts the switch back when saving fails', async () => {
    ;(savePushPreferences as jest.Mock).mockResolvedValue({ error: 'failed' })
    render(<NotificationSettings userId="u" role="host" />)
    await userEvent.click(await toggle(/Reminders/))
    expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t work/)
    expect(await toggle(/Reminders/)).toHaveAttribute('aria-checked', 'true')
  })

  it('shows this device as on only after registering succeeded', async () => {
    mockTurnOn.mockImplementation(async () => { setPermission('granted'); return 'failed' })
    render(<NotificationSettings userId="u" role="host" />)
    await userEvent.click(await toggle(/This device/))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(await toggle(/This device/)).toHaveAttribute('aria-checked', 'false')

    mockTurnOn.mockResolvedValue('on')
    await userEvent.click(await toggle(/This device/))
    await waitFor(async () => expect(await toggle(/This device/)).toHaveAttribute('aria-checked', 'true'))
  })

  it('explains a blocked permission instead of asking again', async () => {
    setPermission('denied')
    render(<NotificationSettings userId="u" role="host" />)
    expect(await screen.findByText(/are blocked/)).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: /This device/ })).not.toBeInTheDocument()
  })

  it('on an iPhone in Safari explains the Home Screen step and asks nothing', async () => {
    mockSupport.mockReturnValue('ios-needs-install')
    render(<NotificationSettings userId="u" role="host" />)
    expect(await screen.findByRole('button', { name: 'Show me how' })).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: /This device/ })).not.toBeInTheDocument()
    expect(mockTurnOn).not.toHaveBeenCalled()
    expect(enablePushOnDevice).not.toHaveBeenCalled()
  })

  it('says so when push isn’t available to this account', async () => {
    ;(getPushSettings as jest.Mock).mockResolvedValue({ available: false })
    render(<NotificationSettings userId="u" role="host" />)
    expect(await screen.findByText(/aren’t available/)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })
})
