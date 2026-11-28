import { languageName } from './options'

describe('languageName', () => {
  it('shows a known language in the viewer’s language, however it was saved', () => {
    expect(languageName('Hebrew', 'he')).toBe('עברית')
    expect(languageName(' english ', 'he')).toBe('אנגלית')
    expect(languageName('עברית', 'en')).toBe('Hebrew')
    expect(languageName('Russian', 'en')).toBe('Russian')
  })

  it('leaves a language it does not know exactly as written', () => {
    expect(languageName('Thai', 'he')).toBe('Thai')
  })
})
