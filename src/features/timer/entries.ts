// Time entry rules the timer view applies on the client: grouping
// by day in the user's zone, the recent work and the summary, and reading the entry
// popover's date and times.
import {
  type IsoDate,
  type Range,
  type WeekStart,
  addDays,
  atLocalTime,
  countedSpan,
  dayRange,
  localDate,
  localTime,
  startOfDay,
  weekRange,
} from '~/lib/calendar'
import { m } from '~/paraglide/messages.js'
import {
  MAX_RECENT_WORK,
  RECENT_WORK_DAYS,
  type RecentWork,
} from '~/server/entries/entries.schemas'

export interface EntryTimes {
  startedAt: Date
  stoppedAt: Date | null
}

// The entries of one day, newest first, and the day's total.
export interface DayGroup<T> {
  date: IsoDate
  entries: T[]
  total: number
}

// Groups entries by the day they start in the zone, newest day first. Totals count stopped
// entries only; splitting an entry at midnight belongs to reports.
export function groupByDay<T extends EntryTimes>(entries: readonly T[], zone: string) {
  const groups = new Map<IsoDate, DayGroup<T>>()
  const sorted = [...entries].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
  for (const entry of sorted) {
    const date = localDate(entry.startedAt.getTime(), zone)
    let group = groups.get(date)
    if (!group) {
      group = { date, entries: [], total: 0 }
      groups.set(date, group)
    }
    group.entries.push(entry)
    if (entry.stoppedAt) group.total += entry.stoppedAt.getTime() - entry.startedAt.getTime()
  }
  return [...groups.values()]
}

// Days of entries the timer shows at first, and adds with "Show earlier entries". The
// route's loader loads them, so it lives here rather than in the view.
export const RECENT_DAYS = 14

// The last `days` days up to the end of today in the zone, for listEntries.
export function recentRange(zone: string, days: number, now = Date.now()): Range {
  const today = localDate(now, zone)
  return {
    from: startOfDay(addDays(today, -(days - 1)), zone),
    to: startOfDay(addDays(today, 1), zone),
  }
}

// An entry as its labels name it: the ticket, then the description.
export function entryName(entry: { description: string; ticket: string | null }) {
  return [entry.ticket, entry.description].filter(Boolean).join(' ')
}

// The name, or a stand-in for an entry without one.
export function entryLabel(entry: { description: string; ticket: string | null }) {
  return entryName(entry) || m.timer_no_description()
}

// The `keys` whose values in `next` differ from the entry's, for an update that sends only
// what changed; null when nothing did. A key `next` leaves undefined isn't compared.
export function changedFields<P extends object, K extends keyof P>(
  entry: { [Key in K]: unknown },
  next: P,
  keys: readonly K[],
) {
  const patch: Partial<Pick<P, K>> = {}
  for (const key of keys) {
    const value = next[key]
    const saved = entry[key]
    if (value === undefined) continue
    const same =
      value instanceof Date && saved instanceof Date
        ? value.getTime() === saved.getTime()
        : value === saved
    if (!same) patch[key] = value
  }
  return Object.keys(patch).length > 0 ? patch : null
}

// The stopped entry that ended last at or before `before`, and on `day` in the zone when given.
export function lastEnded<T extends EntryTimes>(
  entries: readonly T[],
  options: { before: number; day?: { date: IsoDate; zone: string } },
) {
  const { before, day } = options
  let last: (T & { stoppedAt: Date }) | undefined
  for (const entry of entries) {
    const end = entry.stoppedAt?.getTime()
    if (end === undefined || end > before) continue
    if (day && localDate(end, day.zone) !== day.date) continue
    if (!last || end > last.stoppedAt.getTime()) last = entry as T & { stoppedAt: Date }
  }
  return last
}

// What a piece of work is: its description, ticket, and project.
export interface Work {
  description: string
  ticket: string | null
  projectId: string | null
}

function workKey(work: Work) {
  return JSON.stringify([work.description, work.ticket, work.projectId])
}

// The newest entries with distinct work, for "Continue recent". Entries with neither a
// description nor a ticket are left out: there is nothing to tell them apart by.
export function recentWork<T extends EntryTimes & Work>(entries: readonly T[], limit = 5) {
  const seen = new Set<string>()
  const recent: T[] = []
  const sorted = [...entries].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
  for (const entry of sorted) {
    const key = workKey(entry)
    if ((!entry.description && !entry.ticket) || seen.has(key)) continue
    seen.add(key)
    recent.push(entry)
    if (recent.length === limit) break
  }
  return recent
}

// Whether work's project can be picked again: none, or one of the projects that isn't
// archived. A deleted project, or one the user no longer sees, isn't among them.
export function canPick(
  projects: readonly { id: string; archivedAt: Date | null }[],
  projectId: string | null,
) {
  if (!projectId) return true
  const project = projects.find((p) => p.id === projectId)
  return !!project && !project.archivedAt
}

// The description fields' work, by listRecentWork's rules: the loaded entries' distinct work
// and the call's, each work once, from the RECENT_WORK_DAYS days up to `now`, whose project
// can be picked, newest first, at most MAX_RECENT_WORK. The loaded entries keep to the same
// window, so "Show earlier entries" doesn't widen it. Where both have a work, the loaded
// entries' copy counts, since they hold changes the call's answer doesn't have yet.
export function mergeWork(
  entries: readonly (EntryTimes & Work)[],
  recent: readonly RecentWork[],
  pickable: (projectId: string | null) => boolean,
  now = Date.now(),
): RecentWork[] {
  const since = now - RECENT_WORK_DAYS * 86_400_000
  const inWindow = entries.filter((e) => {
    const start = e.startedAt.getTime()
    return start > since && start <= now
  })
  const loaded = recentWork(inWindow, Infinity).map((e) => ({
    description: e.description,
    ticket: e.ticket,
    projectId: e.projectId,
    lastUsedAt: e.startedAt,
  }))
  const seen = new Set(loaded.map(workKey))
  const older = recent.filter((w) => !seen.has(workKey(w)))
  return (
    [...loaded, ...older]
      .filter((w) => pickable(w.projectId))
      // A stable sort, so the loaded work stays ahead on a tie.
      .sort((a, b) => b.lastUsedAt.getTime() - a.lastUsedAt.getTime())
      .slice(0, MAX_RECENT_WORK)
  )
}

// Work (mergeWork) whose ticket and description contain the typed text, for the description
// fields' suggestions: newest first, leaving out the work already in the fields.
export function suggestWork(work: readonly RecentWork[], typed: Work, limit = 8) {
  const text = typed.description.trim()
  const query = text.toLocaleLowerCase()
  return work
    .filter(
      (w) =>
        `${w.ticket ?? ''} ${w.description}`.toLocaleLowerCase().includes(query) &&
        !(w.description === text && w.ticket === typed.ticket && w.projectId === typed.projectId),
    )
    .slice(0, limit)
}

// The project of the newest work (mergeWork) whose description is the typed one, trimmed
// and with case ignored: null for work without a project, and undefined when nothing
// matches.
export function matchProject(work: readonly RecentWork[], description: string) {
  const typed = description.trim().toLocaleLowerCase()
  if (!typed) return undefined
  return work.find((w) => w.description.toLocaleLowerCase() === typed)?.projectId
}

// A new entry's default start: the end of today's last stopped entry in the zone, so
// filling the gap after it needs only an end. Empty when nothing ended today.
export function lastEndToday(entries: readonly EntryTimes[], zone: string, now = Date.now()) {
  const last = lastEnded(entries, { before: now, day: { date: localDate(now, zone), zone } })
  return last ? localTime(last.stoppedAt.getTime(), zone) : ''
}

export interface Summary {
  today: number
  week: number
  // This week's time per project, most first; projectId null is time without a project.
  projects: { projectId: string | null; total: number }[]
}

// Today's and this week's time in the zone, and the week's time per project. As in
// reports, entries are clipped to the day or week and a running entry counts up to now.
export function summarize(
  entries: readonly (EntryTimes & { projectId: string | null })[],
  options: { zone: string; weekStart: WeekStart; now?: number },
): Summary {
  const { zone, weekStart, now = Date.now() } = options
  const today = localDate(now, zone)
  const day = dayRange(today, zone)
  const week = weekRange(today, zone, weekStart)
  const summary: Summary = { today: 0, week: 0, projects: [] }
  const byProject = new Map<string | null, number>()
  for (const entry of entries) {
    const inDay = countedSpan(entry, day, now)
    if (inDay) summary.today += inDay.to - inDay.from
    const inWeek = countedSpan(entry, week, now)
    if (!inWeek) continue
    summary.week += inWeek.to - inWeek.from
    byProject.set(entry.projectId, (byProject.get(entry.projectId) ?? 0) + inWeek.to - inWeek.from)
  }
  summary.projects = [...byProject]
    .map(([projectId, total]) => ({ projectId, total }))
    .sort((a, b) => b.total - a.total)
  return summary
}

export interface EntryFormTimes {
  date: string
  start: string
  end: string
}

export type EntryFormError = 'missing' | 'missing_running' | 'running_future'

export type EntryFormResult<Stop = Date | null> =
  | { error: EntryFormError }
  | { error?: undefined; startedAt: Date; stoppedAt: Stop; nextDay: boolean }

type ReadOptions = { running: boolean; zone: string; now?: number; original?: EntryTimes }

// The instant read from a minute-precision input, or the original one when the input
// still shows its minute.
function keep(ms: number, original: Date | null | undefined) {
  const exact = original?.getTime()
  return exact !== undefined && exact - (exact % 60_000) === ms ? exact : ms
}

// The start read from a date and a start time in the zone, keeping the `original` seconds as
// readEntryTimes does; null while either is missing or not a time.
export function readStart(
  values: Pick<EntryFormTimes, 'date' | 'start'>,
  zone: string,
  original?: EntryTimes,
) {
  if (!values.date || !values.start) return null
  try {
    return keep(atLocalTime(values.date, values.start, zone), original?.startedAt)
  } catch {
    return null
  }
}

// Reads the entry popover's date, start, and end (values of date and time inputs) as instants in
// the zone. A running entry has no end. An end at or before the start means the next day.
// A running entry can't start in the future. The inputs hold whole minutes, so a time left as it was keeps the seconds of
// the `original` entry.
export function readEntryTimes(
  values: EntryFormTimes,
  options: ReadOptions & { running: false },
): EntryFormResult<Date>
export function readEntryTimes(values: EntryFormTimes, options: ReadOptions): EntryFormResult
export function readEntryTimes(values: EntryFormTimes, options: ReadOptions): EntryFormResult {
  const { running, zone, now = Date.now(), original } = options
  if (!values.date || !values.start || (!running && !values.end)) {
    return { error: running ? 'missing_running' : 'missing' }
  }
  const startedAt = readStart(values, zone, original)
  if (startedAt === null) return { error: running ? 'missing_running' : 'missing' }
  if (running) {
    if (startedAt > now) return { error: 'running_future' }
    return { startedAt: new Date(startedAt), stoppedAt: null, nextDay: false }
  }
  let stoppedAt = keep(atLocalTime(values.date, values.end, zone), original?.stoppedAt)
  const nextDay = stoppedAt <= startedAt
  if (nextDay) {
    stoppedAt = keep(atLocalTime(addDays(values.date, 1), values.end, zone), original?.stoppedAt)
  }
  return { startedAt: new Date(startedAt), stoppedAt: new Date(stoppedAt), nextDay }
}

// Up to six distinct issues, newest first, for the issue picker.
export function recentTickets(entries: readonly (EntryTimes & Pick<Work, 'ticket'>)[]) {
  return [
    ...new Set(
      [...entries]
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
        .map((entry) => entry.ticket)
        .filter((ticket): ticket is string => !!ticket),
    ),
  ].slice(0, 6)
}
