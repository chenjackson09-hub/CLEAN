'use server'
import { isUuid, isMonthStr } from '@/lib/adminAvailability'
import { loadPerson, NotAdminError, type PersonAvailability } from './data'

export type PersonResult = { data: PersonAvailability } | { error: 'unauthorized' | 'not_found' | 'failed' }

// Read-only: one person's availability for the side panel. loadPerson checks for an admin.
export async function getPersonAvailability(userId: string, month: string): Promise<PersonResult> {
  if (typeof userId !== 'string' || typeof month !== 'string' || !isUuid(userId) || !isMonthStr(month)) return { error: 'not_found' }
  try {
    const data = await loadPerson(userId, month)
    return data ? { data } : { error: 'not_found' }
  } catch (e) {
    if (e instanceof NotAdminError) return { error: 'unauthorized' }
    console.error('getPersonAvailability failed', e)
    return { error: 'failed' }
  }
}
