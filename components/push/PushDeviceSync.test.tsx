import { render, waitFor } from '@testing-library/react'
import PushDeviceSync from './PushDeviceSync'
import { checkPushDevice } from '@/lib/actions/push'

jest.mock('@/lib/actions/push', () => ({ checkPushDevice: jest.fn() }))
const mockRegister = jest.fn()
const mockUnsubscribe = jest.fn()
const mockTurnedOn = jest.fn()
jest.mock('./browserPush', () => ({
  pushSupport: () => 'supported',
  turnedOnHere: (id: string) => mockTurnedOn(id),
  currentSubscription: async () => ({ endpoint: 'https://web.push.apple.com/a', unsubscribe: mockUnsubscribe }),
  registerDevice: (...a: unknown[]) => mockRegister(...a),
}))

beforeEach(() => {
  jest.clearAllMocks()
  Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'granted' } })
  ;(checkPushDevice as jest.Mock).mockResolvedValue({ registered: false })
})

const open = () => render(<PushDeviceSync userId="me" publicKey="key" />)

it('brings it back quietly for an account that turned it on here before', async () => {
  mockTurnedOn.mockReturnValue(true)
  open()
  await waitFor(() => expect(mockRegister).toHaveBeenCalledWith('me', 'key', 'en', true))
  expect(mockUnsubscribe).not.toHaveBeenCalled()
})

it('never takes over for an account that did not turn it on', async () => {
  mockTurnedOn.mockReturnValue(false)
  open()
  await waitFor(() => expect(mockUnsubscribe).toHaveBeenCalled())
  expect(mockRegister).not.toHaveBeenCalled()
})
