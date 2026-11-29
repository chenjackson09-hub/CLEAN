'use client'
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useLanguage } from '@/lib/i18n/LanguageContext'
import { BellIcon } from './BellIcon'
import { DaySheet } from './DaySheet'
import { NotifyDialog } from './NotifyDialog'
import { clearDayWatch, saveDayWatch } from './watchActions'
import { addDays } from '@/lib/dateMath'
import { isArmed, openWatches, MAX_DAYS_PER_SAVE, WATCH_HORIZON_DAYS, type DayWatch } from '@/lib/dayWatches'
import type { HostDayAlerts } from '@/lib/hostDayAlerts'
import { bookedHours, buildDayModel, openFrameDates, type DayAvailEntry, type HostBooking, type RebookInfo } from '@/lib/hostCalendar'
import type { CleanerResult } from '@/lib/types/cleaner'

type Props = {
  todayStr: string
  hasLocation: boolean
  locationError: boolean
  // The host's area isn't open yet: calendar shows their own bookings only.
  areaClosed?: boolean
  location: string
  cleaners: CleanerResult[]
  // date → the cleaners free that day, with their slots
  dayAvail: Record<string, DayAvailEntry[]>
  // the host's own bookings and requests
  bookings: HostBooking[]
  // "Find another cleaner": a cancelled request reopened on its day.
  rebook?: RebookInfo
  // Saved days and notifications. Missing = the feature isn't available.
  alerts?: HostDayAlerts | null
  // A day to open straight away (from a notification's link).
  openDay?: string
}

function ds(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

// The host's schedule. Each day shows what is booked (sage, with the cleaner's
// hours), what has been requested (amber) and how many cleaners are free (dots).
// Tapping a day opens a sheet to see who is booked/asked/free and to ask someone.
// "Flexible days" lets the host mark several days for ONE clean: requests sent
// from there share a frame, so when one is accepted the rest cancel on their own.
export function HostCalendar({ areaClosed, todayStr, hasLocation, locationError, location, cleaners, dayAvail, bookings, rebook, alerts, openDay }: Props) {
  const router = useRouter()
  const { t, messages } = useLanguage()
  const liveRebook = rebook && rebook.date >= todayStr ? rebook : undefined
  const [view, setView] = useState(() => {
    const [y, m] = (liveRebook?.date ?? todayStr).split('-').map(Number)
    return { y, m: m - 1 }
  })
  const [frameMode, setFrameMode] = useState(false)
  const [frameDays, setFrameDays] = useState<string[]>([])
  const [frameId, setFrameId] = useState<string | undefined>(undefined)
  // The host tried to pick more days, or days further ahead, than can be saved.
  const [limited, setLimited] = useState(false)
  // `group` is set when the sheet shows a set of flexible days.
  const [sheet, setSheet] = useState<{ days: string[]; active: string; group?: string } | null>(() =>
    liveRebook ? { days: [liveRebook.date], active: liveRebook.date } : null,
  )

  // What the host saved, updated here at once and again when the page data comes back.
  const [saved, setSaved] = useState<DayWatch[]>(alerts?.watches ?? [])
  const [allowed, setAllowed] = useState(alerts?.allowed ?? false)
  useEffect(() => {
    setSaved(alerts?.watches ?? [])
    setAllowed(alerts?.allowed ?? false)
  }, [alerts])
  // The question on screen: which days it is about, and whether they were just saved.
  const [ask, setAsk] = useState<{ days: string[]; group: string | null; saved: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  // Past days and sets already answered by a confirmed clean drop away.
  const watches = useMemo(() => {
    const confirmed = bookings
      .filter((b) => b.status === 'accepted' || b.status === 'completed')
      .map((b) => ({ date: b.date, groupId: b.groupId }))
    return new Map(openWatches(saved, confirmed, todayStr).map((w) => [w.date, w]))
  }, [saved, bookings, todayStr])
  // Flexible sets already answered by a confirmed clean.
  const answered = useMemo(
    () => new Set(bookings.flatMap((b) => (b.groupId && (b.status === 'accepted' || b.status === 'completed') ? [b.groupId] : []))),
    [bookings],
  )
  const groupDays = (group: string) => Array.from(watches.values()).filter((w) => w.group === group).map((w) => w.date).sort()

  // A tapped day opens with the rest of its saved flexible set, so requests sent from it
  // share one frame (accepting one cancels the others).
  function sheetFor(date: string) {
    const group = watches.get(date)?.group ?? undefined
    const days = group ? groupDays(group) : []
    return days.length > 1 ? { days, active: date, group } : { days: [date], active: date }
  }

  // Once a clean from the days being picked is confirmed, there is nothing left to pick.
  useEffect(() => {
    if (frameId && answered.has(frameId)) setMode(false)
    // setMode only resets state; this runs when the confirmed sets change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameId, answered])

  useEffect(() => {
    if (!openDay || openDay < todayStr) return
    const [y, m] = openDay.split('-').map(Number)
    setView({ y, m: m - 1 })
    setSheet(sheetFor(openDay))
    // Only when the link's day changes, not whenever the saved days refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openDay])

  async function run(action: () => Promise<{ success: true } | { error: string }>, onDone: () => void) {
    setBusy(true)
    setFailed(false)
    try {
      const result = await action()
      if ('error' in result) {
        // Notifications weren't allowed after all (e.g. another device): ask.
        if (result.error === 'needs_consent') setAllowed(false)
        setFailed(true)
        return false
      }
      onDone()
      router.refresh()
      return true
    } catch {
      setFailed(true)
      return false
    } finally {
      setBusy(false)
    }
  }

  // The same rule as the server: just saving days keeps a notification that is already on.
  const remember = (days: string[], group: string | null, notify: boolean) =>
    setSaved((prev) => [
      ...prev.filter((w) => !days.includes(w.date)),
      ...days.map((date) => {
        const old = notify ? undefined : prev.find((w) => w.date === date && w.notify)
        return { date, group, notify: notify || !!old, notified: old?.notified ?? false }
      }),
    ])

  function turnOn(days: string[], group: string | null, consent: boolean) {
    return run(
      () => saveDayWatch({ days, group, notify: true, consent }),
      () => {
        remember(days, group, true)
        setAllowed(true)
        setAsk(null)
      },
    )
  }

  // "Notify me" in a day's sheet: straight away once allowed, otherwise the approval first.
  function notifyDay(date: string) {
    // In flexible mode "these days" are the ones picked right now.
    const picked = frameMode && frameDays.includes(date)
    const savedGroup = watches.get(date)?.group ?? null
    const group = picked ? (frameId ?? null) : savedGroup
    const days = picked ? frameDays : savedGroup ? groupDays(savedGroup) : [date]
    setFailed(false)
    if (allowed) void turnOn(days, group, false)
    else setAsk({ days, group, saved: false })
  }

  function clear(date: string, remove: boolean) {
    const group = watches.get(date)?.group ?? null
    const hit = (w: DayWatch) => (group ? w.group === group : w.date === date)
    void run(
      () => clearDayWatch({ date, group, remove }),
      () => setSaved((prev) => (remove || !group ? prev.filter((w) => !hit(w)) : prev.map((w) => (hit(w) ? { ...w, notify: false } : w)))),
    )
  }

  async function saveFrame() {
    if (!frameId || frameDays.length === 0) return
    const days = frameDays
    const group = frameId
    const ok = await run(() => saveDayWatch({ days, group, notify: false }), () => remember(days, group, false))
    if (!ok) return
    setMode(false)
    setAsk({ days, group, saved: true })
  }

  const cleanersById = useMemo(() => new Map(cleaners.map((c) => [c.id, c])), [cleaners])
  const outlined = useMemo(() => {
    const set = openFrameDates(bookings)
    watches.forEach((w) => {
      if (w.group) set.add(w.date)
    })
    frameDays.forEach((d) => set.add(d))
    return set
  }, [bookings, frameDays, watches])

  const MONTHS = messages.calendar.monthNames
  const WEEKDAYS = messages.calendar.dayNames

  const first = new Date(view.y, view.m, 1).getDay()
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate()
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
  while (cells.length % 7 !== 0) cells.push(null)
  const rows: (number | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7))

  function shift(delta: number) {
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  }

  function setMode(next: boolean) {
    setFrameMode(next)
    setFrameDays([])
    setLimited(false)
    setFailed(false)
    setFrameId(next ? crypto.randomUUID() : undefined)
  }

  function tap(date: string) {
    if (!frameMode) {
      setFailed(false)
      setSheet(sheetFor(date))
      return
    }
    if (date < todayStr) return
    const adding = !frameDays.includes(date)
    const tooMany = !!alerts && adding && (frameDays.length >= MAX_DAYS_PER_SAVE || date > addDays(todayStr, WATCH_HORIZON_DAYS))
    setLimited(tooMany)
    if (tooMany) return
    setFrameDays((prev) => (adding ? [...prev, date].sort() : prev.filter((d) => d !== date)))
  }

  function closeSheet() {
    setSheet(null)
    setFailed(false)
    // A request may have just been sent — refresh what the calendar shows. When
    // re-requesting a cancelled clean, also drop ?rebook so the details aren't reused.
    if (liveRebook || openDay) router.replace('/browse')
    else router.refresh()
  }

  const needsAddress = locationError || !hasLocation

  return (
    <>
      {needsAddress && (
        <p className="shrink-0 mb-1 text-xs text-amber-700 bg-amber-50 rounded-xl px-3 py-1.5">
          {locationError ? t('browse.locationNotFound') : t('browse.enterLocation')}{' '}
          <Link href="/profile" className="font-semibold text-blue-600 hover:underline">{t('browse.goToProfile')}</Link>
        </p>
      )}

      <div className="shrink-0 flex items-center justify-center gap-1.5 py-1">
        <button type="button" onClick={() => shift(-1)} aria-label="‹" className="w-10 h-10 rounded-xl hover:bg-gray-100 text-2xl text-gray-900 flex items-center justify-center pb-1">‹</button>
        <h2 className="text-[17px] font-bold text-gray-900 min-w-[160px] text-center">{MONTHS[view.m]} {view.y}</h2>
        <button type="button" onClick={() => shift(1)} aria-label="›" className="w-10 h-10 rounded-xl hover:bg-gray-100 text-2xl text-gray-900 flex items-center justify-center pb-1">›</button>
      </div>

      <div className="shrink-0 grid grid-cols-7 pb-1.5">
        {WEEKDAYS.map((w: string, i: number) => (
          <div key={i} className="text-center text-xs font-semibold text-gray-500">{w}</div>
        ))}
      </div>

      <div className="flex-1 min-h-0 grid border-b border-gray-200" style={{ gridTemplateRows: `repeat(${rows.length}, minmax(0, 1fr))` }}>
        {rows.map((row, ri) => (
          <div key={ri} className="grid grid-cols-7 min-h-0 border-t border-gray-200">
            {row.map((day, ci) => {
              if (day === null) return <div key={ci} />
              const date = ds(view.y, view.m, day)
              const model = buildDayModel(date, bookings, dayAvail)
              const past = date < todayStr
              const isToday = date === todayStr
              const picked = frameDays.includes(date)
              const booked = model.booked.length > 0
              // A booked day that is also today gets a white line inside the navy one, so both show.
              const ring = outlined.has(date)
                ? 'ring-[1.5px] ring-inset ring-blue-500'
                : !isToday
                  ? ''
                  : booked
                    ? 'shadow-[inset_0_0_0_1.5px_rgb(var(--c-gray-900)),inset_0_0_0_3px_#fff]'
                    : 'ring-[1.5px] ring-inset ring-gray-900'

              const watched = watches.get(date)
              // Every day from today on can be tapped, so none of them looks switched off.
              let tone = past ? 'bg-gray-100 hover:bg-gray-200' : picked ? 'bg-blue-50' : 'hover:bg-gray-100'
              let label: string | null = null
              // The day number and its label share one colour on a tinted day.
              let textClass = past ? 'text-gray-500' : 'text-gray-900'
              let labelClass = ''
              if (booked) {
                tone = 'bg-green-600 hover:bg-green-700'
                label = bookedHours(model.booked[0]) + (model.booked.length > 1 ? ` +${model.booked.length - 1}` : '')
                textClass = 'text-white'
                labelClass = 'text-white'
              } else if (model.requested.length > 0) {
                tone = 'bg-amber-100 hover:bg-amber-200'
                label = t('browse.cellAsked', { n: model.requested.length })
                textClass = 'text-gray-900'
                labelClass = 'text-amber-700'
              }
              const bell = !!watched && isArmed(watched)
              if (past) tone += ' opacity-50'

              return (
                <button
                  key={ci}
                  type="button"
                  data-date={date}
                  aria-label={`${new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}${label ? `, ${label}` : ''}${bell ? `, ${t('browse.legendNotify')}` : ''}`}
                  aria-pressed={frameMode ? picked : undefined}
                  onClick={() => tap(date)}
                  className={`mx-0.5 my-[3px] flex flex-col items-center gap-px px-0.5 pt-1 pb-1 min-h-0 min-w-0 overflow-hidden rounded-lg transition-colors ${tone} ${ring}`}
                >
                  <span className={`text-[15px] font-semibold leading-snug ${textClass}`}>{day}</span>
                  {bell && (
                    <span data-bell className={`leading-none ${booked ? 'text-white' : 'text-blue-700'}`}>
                      <BellIcon className="w-3 h-3" />
                    </span>
                  )}
                  {label && <span className={`text-[11px] font-bold tabular-nums leading-tight text-center ${labelClass}`}>{label}</span>}
                  {!label && model.free.length > 0 && !past && (
                    <span className="mt-auto flex h-[5px] gap-0.5" role="img" aria-label={t('browse.cellFree', { n: model.free.length })}>
                      {Array.from({ length: Math.min(model.free.length, 4) }, (_, i) => (
                        <span key={i} className="w-[5px] h-[5px] rounded-full bg-blue-500" />
                      ))}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <div className="shrink-0 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 px-1 py-2 text-xs text-gray-700">
        <span className="flex items-center gap-1.5"><span className="w-[11px] h-[11px] rounded-[3px] bg-green-600" />{t('browse.legendBooked')}</span>
        <span className="flex items-center gap-1.5"><span className="w-[11px] h-[11px] rounded-[3px] bg-amber-100 border-[1.5px] border-amber-300" />{t('browse.legendRequested')}</span>
        <span className="flex items-center gap-1.5"><span className="flex gap-0.5"><span className="w-[5px] h-[5px] rounded-full bg-blue-500" /><span className="w-[5px] h-[5px] rounded-full bg-blue-500" /></span>{t('browse.legendFree')}</span>
        <span className="flex items-center gap-1.5"><span className="w-[11px] h-[11px] rounded-[3px] border-[1.5px] border-blue-500" />{t('browse.legendFrame')}</span>
        {alerts && <span className="flex items-center gap-1.5"><span className="text-blue-700"><BellIcon className="w-3 h-3" /></span>{t('browse.legendNotify')}</span>}
      </div>

      <div className="shrink-0 px-1 pb-1">
        <div role="group" className="grid grid-cols-2 gap-[3px] rounded-xl bg-gray-100 p-[3px] text-[15px]">
          <button type="button" onClick={() => setMode(false)} aria-pressed={!frameMode}
            className={`rounded-lg py-1.5 transition-colors ${!frameMode ? 'bg-white font-bold text-gray-900 shadow-sm' : 'font-semibold text-gray-700'}`}>
            {t('browse.modeSingle')}
          </button>
          <button type="button" onClick={() => setMode(true)} aria-pressed={frameMode}
            className={`rounded-lg py-1.5 transition-colors ${frameMode ? 'bg-white font-bold text-gray-900 shadow-sm' : 'font-semibold text-gray-700'}`}>
            {t('browse.modeFrame')}
          </button>
        </div>
        {frameMode && (
          <div className="mt-1.5 rounded-xl bg-blue-50 px-3 py-2">
            <p className="text-xs text-blue-900">{t('browse.frameHint')}</p>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-blue-900">{t('browse.frameSelected', { n: frameDays.length })}</span>
              <span className="flex gap-2">
                {frameDays.length > 0 && (
                  <button type="button" onClick={() => { setFrameDays([]); setLimited(false) }} className="text-sm text-blue-700 underline">{t('browse.frameClear')}</button>
                )}
                {alerts && (
                  <button
                    type="button"
                    disabled={frameDays.length === 0 || busy}
                    onClick={saveFrame}
                    className="rounded-lg border border-field bg-white px-3 py-1 text-sm font-semibold text-gray-900 disabled:opacity-40"
                  >
                    {t('browse.frameSave')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={frameDays.length === 0}
                  onClick={() => setSheet({ days: frameDays, active: frameDays[0], group: frameId })}
                  className="rounded-lg bg-blue-600 px-3 py-1 text-sm font-semibold text-white disabled:opacity-40"
                >
                  {t('browse.frameFind')}
                </button>
              </span>
            </div>
            {limited && <p role="alert" className="mt-1 text-xs text-amber-800">{t('browse.frameLimit', { n: MAX_DAYS_PER_SAVE })}</p>}
            {failed && !ask && <p role="alert" className="mt-1 text-xs text-red-600">{t('browse.watchError')}</p>}
          </div>
        )}
      </div>

      {sheet && (
        <DaySheet
          days={sheet.group && answered.has(sheet.group) ? [sheet.active] : sheet.days}
          active={sheet.active}
          model={buildDayModel(sheet.active, bookings, dayAvail)}
          todayStr={todayStr}
          hasLocation={hasLocation}
          locationError={locationError}
          areaClosed={areaClosed}
          location={location}
          cleanersById={cleanersById}
          frameId={frameMode ? frameId : watches.get(sheet.active)?.group ?? undefined}
          alerts={
            alerts
              ? {
                  watch: watches.get(sheet.active),
                  busy,
                  failed: failed && !ask,
                  onNotify: () => notifyDay(sheet.active),
                  onStop: () => clear(sheet.active, false),
                  onRemove: () => clear(sheet.active, true),
                }
              : undefined
          }
          rebook={liveRebook}
          onPick={(day) => {
            setFailed(false)
            setSheet({ ...sheet, active: day })
          }}
          onClose={closeSheet}
          onRequestSent={() => router.refresh()}
        />
      )}

      {ask && (
        <NotifyDialog
          saved={ask.saved}
          allowed={allowed}
          areaClosed={areaClosed}
          someFree={ask.days.some((d) => buildDayModel(d, bookings, dayAvail).free.length > 0)}
          busy={busy}
          failed={failed}
          onYes={() => void turnOn(ask.days, ask.group, !allowed)}
          onNo={() => {
            setFailed(false)
            setAsk(null)
          }}
        />
      )}
    </>
  )
}
