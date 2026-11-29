import { ageFromBirthdate } from './age'

describe('ageFromBirthdate', () => {
  const now = new Date('2026-11-29T12:00:00')
  it('counts a birthday only once it has arrived', () => {
    expect(ageFromBirthdate('2000-11-29', now)).toBe(26)
    expect(ageFromBirthdate('2000-11-30', now)).toBe(25)
  })
  it('is null without a usable date', () => {
    expect(ageFromBirthdate(null, now)).toBeNull()
    expect(ageFromBirthdate('not a date', now)).toBeNull()
  })
})
