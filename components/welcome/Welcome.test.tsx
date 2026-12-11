import { render, screen, fireEvent, act } from '@testing-library/react'
import Welcome from './Welcome'
import { LanguageProvider } from '@/lib/i18n/LanguageContext'
import { resetInstallStateForTests } from '@/lib/installState'

const replace = jest.fn()
const push = jest.fn()
const router = { replace, push, refresh: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }
jest.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15'

function setup(ua: string, opts: { standalone?: boolean; search?: string } = {}) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true })
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: ua === IPHONE ? 5 : 0, configurable: true })
  window.matchMedia = ((q: string) => ({ matches: !!opts.standalone && q.includes('standalone'), addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia
  window.history.pushState({}, '', '/' + (opts.search ?? ''))
  localStorage.clear()
  resetInstallStateForTests()
  replace.mockClear()
  push.mockClear()
}
const renderIt = (signedIn = false) => render(<LanguageProvider><Welcome signedIn={signedIn} /></LanguageProvider>)

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

describe('Welcome', () => {
  const afterSplash = () => act(() => { jest.advanceTimersByTime(5200) })
  const FIRST = "Know who you're scheduling with"

  it('splash first, then the three welcome screens, and nobody is sent on by themselves', () => {
    setup(IPHONE)
    renderIt()
    expect(screen.getByLabelText('Cindy')).toBeInTheDocument()
    expect(screen.queryByText(FIRST)).toBeNull()
    afterSplash()
    expect(screen.getByRole('heading', { name: FIRST })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Flexibility' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: "Three steps and it's done!" })).toBeInTheDocument()
    expect(screen.getByText('The Levi family')).toBeInTheDocument()
    expect(screen.getByText('Example')).toBeInTheDocument() // the sample profiles say they are samples
    expect(replace).not.toHaveBeenCalled()
  })

  it('"Get started" opens sign-up and "Sign in" opens the login page', () => {
    setup(IPHONE)
    renderIt()
    afterSplash()
    expect(screen.getByRole('link', { name: 'Get started' })).toHaveAttribute('href', '/register')
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  })

  it('a dot moves to its screen, and the last one says "Let\'s start!"', () => {
    setup(IPHONE)
    renderIt()
    afterSplash()
    fireEvent.click(screen.getByRole('button', { name: 'Screen 3 of 3' }))
    expect(screen.getByRole('button', { name: 'Screen 3 of 3' })).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('link', { name: "Let's start!" })).toHaveAttribute('href', '/register')
  })

  it('"Install the app" opens the on-screen steps, and finishing them says to continue on the Home Screen', () => {
    setup(IPHONE)
    renderIt()
    afterSplash()
    fireEvent.click(screen.getByRole('button', { name: 'Install the app' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'I added it' }))
    expect(screen.getByText('Cindy is on your Home Screen!')).toBeInTheDocument()
    expect(screen.getByText(/open Cindy from your Home Screen to sign up or log in there/)).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Or continue online instead' }))
    expect(push).toHaveBeenCalledWith('/login')
  })

  it('"Install the app" asks first when this phone already went through the install steps', () => {
    setup(IPHONE)
    localStorage.setItem('cindyAppInstalledHere', '1')
    renderIt()
    afterSplash()
    fireEvent.click(screen.getByRole('button', { name: 'Install the app' }))
    expect(screen.getByText('You have already downloaded this app on your home screen')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, download it again' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('inside the installed app: a shorter splash, then the screens, with no install link', () => {
    setup(IPHONE, { standalone: true })
    renderIt()
    act(() => { jest.advanceTimersByTime(3500) })
    expect(screen.getByRole('heading', { name: FIRST })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Install the app' })).toBeNull()
    expect(replace).not.toHaveBeenCalled()
  })

  it('on a computer the screens show, with no install link', () => {
    setup(DESKTOP)
    renderIt()
    afterSplash()
    expect(screen.getByRole('heading', { name: FIRST })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Install the app' })).toBeNull()
  })

  it('the splash lingers about 4.6 s and fades out before the screens appear', () => {
    setup(IPHONE)
    renderIt()
    act(() => { jest.advanceTimersByTime(4500) })
    expect(screen.queryByText(FIRST)).toBeNull()
    expect(screen.getByLabelText('Cindy').className).not.toContain('opacity-0')
    act(() => { jest.advanceTimersByTime(200) }) // 4.7 s: the fade has started
    expect(screen.getByLabelText('Cindy').className).toContain('opacity-0')
    act(() => { jest.advanceTimersByTime(500) })
    expect(screen.getByText(FIRST)).toBeInTheDocument()
  })

  it('someone already signed in goes on to /login with the splash still showing, so there is no empty screen', () => {
    setup(IPHONE)
    renderIt(true)
    act(() => { jest.advanceTimersByTime(1900) })
    expect(replace).not.toHaveBeenCalled()
    act(() => { jest.advanceTimersByTime(200) })
    expect(replace).toHaveBeenCalledWith('/login')
    act(() => { jest.advanceTimersByTime(3000) }) // their page is still loading
    expect(screen.getByLabelText('Cindy').className).not.toContain('opacity-0')
    expect(screen.queryByText(FIRST)).toBeNull()
  })
})
