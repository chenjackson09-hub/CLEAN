import { cleanersInReach, freeOn } from './cleanerReach'

const near = { id: 'near', location: 'POINT(35.6 33.2)', service_radius_km: 10 }
const far = { id: 'far', location: 'POINT(34.8 32.1)', service_radius_km: 10 }
const nowhere = { id: 'nowhere', location: null, service_radius_km: 50 }

describe('cleanerReach', () => {
  it('keeps only cleaners whose travel radius covers the host', () => {
    const reach = cleanersInReach([near, far, nowhere], { lat: 33.21, lng: 35.6 })
    expect(Array.from(reach.keys())).toEqual(['near'])
  })

  it('lists who is free on a day, from one-off and weekly times, in reach only', () => {
    const reach = new Map([['a', 1], ['b', 1]])
    const free = {
      weekly: [{ cleaner_id: 'a', day_of_week: 4, end_time: '12:00:00' }], // 2026-10-15 is a Thursday
      dated: [
        { cleaner_id: 'b', date: '2026-10-15', end_time: '16:00:00' },
        { cleaner_id: 'z', date: '2026-10-15', end_time: '16:00:00' },
      ],
    }
    expect(freeOn('2026-10-15', reach, free).sort()).toEqual(['a', 'b'])
    expect(freeOn('2026-10-16', reach, free)).toEqual([])
    // today: a slot that has already ended doesn't count
    expect(freeOn('2026-10-15', reach, free, '13:00')).toEqual(['b'])
  })
})
