import { isolateName } from './bidi'

describe('isolateName', () => {
  it('isolates an English name on a Hebrew screen', () => {
    expect(isolateName('Noa R.', 'he')).toBe('⁨Noa R.⁩')
  })
  it('isolates a Hebrew name on an English screen', () => {
    expect(isolateName('נועה ר.', 'en')).toBe('⁨נועה ר.⁩')
  })
  it('leaves a name in the screen language alone', () => {
    expect(isolateName('Noa R.', 'en')).toBe('Noa R.')
    expect(isolateName('נועה ר.', 'he')).toBe('נועה ר.')
  })
})
