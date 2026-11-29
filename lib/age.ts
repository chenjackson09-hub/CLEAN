// Whole years since a 'YYYY-MM-DD' birth date. Work this out on the server for anyone else's
// profile, so only the age is ever sent to their browser.
export function ageFromBirthdate(birthdate: string | null | undefined, now: Date = new Date()): number | null {
  if (!birthdate) return null
  const birth = new Date(birthdate)
  if (Number.isNaN(birth.getTime())) return null
  let age = now.getFullYear() - birth.getFullYear()
  const monthDiff = now.getMonth() - birth.getMonth()
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) age--
  return age
}
