export type CleanerFilters = {
  day: number          // 0 = Sunday ... 6 = Saturday
  start: string        // 'HH:MM'
  end: string          // 'HH:MM'
  type: 'residential' | 'commercial' | 'both'
}

export type CleanerResult = {
  id: string
  full_name: string
  avatar_url: string | null
  bio: string
  service_types: string[]
  hourly_rate: number
  years_experience: number
  languages: string[]
  distance_km: number
  area?: string
  // The same town in English (display spelling), when the cleaner chose it from the official list.
  // `area` is what is stored in their address, which is the Hebrew name.
  area_en?: string
  email?: string
  phone?: string
  // Average rating out of 5 (null when never rated) and how many ratings it's
  // based on. See migration 0011.
  rating_avg?: number | null
  rating_count?: number
  // True only when an admin has explicitly "Cindy Verified" this cleaner (migration 0042).
  cindy_verified?: boolean
  // 'new' | 'under1' | '1_3' | '3_5' | '5plus' (migration 0043); shown instead of the years when set.
  experience_range?: string | null
  // Lifetime count of completed cleans this cleaner has finished. See migration 0015.
  cleans_completed?: number
  // Hours the cleaner will accept a clean for (null = no limit). Constrains the
  // booking form's duration options. See migration 0013.
  min_hours?: number | null
  max_hours?: number | null
  // Richer profile fields from the redesigned signup (migration 0018) — all
  // optional/additive, purely for display. Not read by any matching/filter logic.
  // Worked out on the server: the birth date itself is never sent to a browser.
  age?: number | null
  cleaning_categories?: string[]
  cleaning_category_other?: string | null
  match_preferences?: string[]
  match_preference_other?: string | null
  has_car?: boolean | null
  gas_return_enabled?: boolean
  gas_return_rate?: number | null
  // The cleaner's available time slots for the date group this result is shown
  // under (union of weekly + specific-date slots). Per-date, so it's attached
  // when building each day's group rather than on the shared base result.
  availability?: Array<{ start: string; end: string }>
}

// Browse results grouped by a selected date (one accordion section per day).
export type DateGroup = {
  date: string // 'YYYY-MM-DD'
  cleaners: CleanerResult[]
}
