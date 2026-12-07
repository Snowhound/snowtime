import { describe, expect, test } from 'bun:test'
import { startOfDay } from '~/lib/calendar'
import { type CalendarEvent, hiddenAs } from '~/server/calendar/calendar.schemas'
import {
  type EventFilters,
  dayLogs,
  leftOut,
  leftOutCounts,
  loggablesIn,
  logState,
  skipReason,
  startsChecked,
  suggestProject,
  timedLog,
} from './meetings'

const ZONE = 'Europe/Tallinn'
const ORG = 'org-1'
// The settings' defaults: tasks, declined, and hidden events off.
const DEFAULTS: EventFilters = {
  showCalendarEvents: true,
  showEventsWithoutGuests: true,
  showTasks: false,
  showDeclinedEvents: false,
  showHiddenEvents: false,
}
const NO_GUESTS_OFF: EventFilters = { ...DEFAULTS, showEventsWithoutGuests: false }

function event(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    key: 'google:anna@snowhound.eu:ev1',
    seriesKey: null,
    sourceId: 'source-1',
    title: 'Standup',
    startedAt: new Date('2026-11-03T07:30:00Z'),
    stoppedAt: new Date('2026-11-03T07:45:00Z'),
    allDay: false,
    free: false,
    response: 'accepted',
    kind: 'event',
    guests: true,
    ...overrides,
  }
}

function allDay(first: string, after: string, overrides: Partial<CalendarEvent> = {}) {
  return event({
    key: 'google:anna@snowhound.eu:trip',
    title: 'Conference',
    startedAt: new Date(startOfDay(first, ZONE)),
    stoppedAt: new Date(startOfDay(after, ZONE)),
    allDay: true,
    ...overrides,
  })
}

describe('logState', () => {
  const key = event().key
  function log(organizationId: string, deleted = false) {
    return [{ calendarEvent: key, entryId: 'e1', organizationId, deleted }]
  }

  test('a loaded entry with the key is logged here', () => {
    expect(logState(key, new Set([key]), [], ORG)).toBe('here')
  })

  test("the server's logs tell another organization, a deleted entry, and one outside the loaded entries", () => {
    expect(logState(key, new Set(), log('org-2'), ORG)).toBe('elsewhere')
    expect(logState(key, new Set(), log(ORG, true), ORG)).toBe('deleted')
    expect(logState(key, new Set(), log(ORG), ORG)).toBe('here')
    expect(logState(key, new Set(), [], ORG)).toBeNull()
  })
})

describe('dayLogs', () => {
  test('a one-day event logs 8 h from 09:00 with a key per date', () => {
    const [day] = dayLogs(allDay('2026-11-07', '2026-11-08'), ZONE, 'EE')
    expect(day.key).toBe('google:anna@snowhound.eu:trip:2026-11-07')
    expect(new Date(day.startedAt)).toEqual(new Date('2026-11-07T07:00:00Z'))
    expect(day.stoppedAt - day.startedAt).toBe(8 * 3_600_000)
  })

  test('an event over several days logs its workdays only', () => {
    // Thursday to the next Tuesday: the weekend is left out.
    const days = dayLogs(allDay('2026-11-05', '2026-11-11'), ZONE, 'EE')
    expect(days.map((d) => d.date)).toEqual([
      '2026-11-05',
      '2026-11-06',
      '2026-11-09',
      '2026-11-10',
    ])
  })

  test('a single day on a weekend still logs, since the user asked for it', () => {
    expect(dayLogs(allDay('2026-11-07', '2026-11-08'), ZONE, 'EE')).toHaveLength(1)
  })
})

describe('skipReason and startsChecked', () => {
  const now = new Date('2026-11-03T12:00:00Z').getTime()
  const none = new Set<string>()

  test('declined, free, focus time, out of office, and all-day events are skipped', () => {
    expect(skipReason(event({ response: 'declined' }), none, DEFAULTS)).toBe('declined')
    expect(skipReason(event({ free: true }), none, DEFAULTS)).toBe('free')
    expect(skipReason(event({ kind: 'focus_time' }), none, DEFAULTS)).toBe('focus_time')
    expect(skipReason(event({ kind: 'out_of_office' }), none, DEFAULTS)).toBe('out_of_office')
    expect(skipReason(allDay('2026-11-03', '2026-11-04'), none, DEFAULTS)).toBe('all_day')
    expect(skipReason(event({ response: 'none' }), none, DEFAULTS)).toBeNull()
  })

  test('an event hidden as itself or as its series is skipped', () => {
    const standup = event({ seriesKey: 'google:anna@snowhound.eu:standup' })
    expect(skipReason(standup, new Set([standup.key]), DEFAULTS)).toBe('hidden')
    expect(skipReason(standup, new Set(['google:anna@snowhound.eu:standup']), DEFAULTS)).toBe(
      'hidden',
    )
    expect(skipReason(standup, new Set(['google:anna@snowhound.eu:other']), DEFAULTS)).toBeNull()
  })

  test('auto-track skips events without guests while their switch is off', () => {
    const block = event({ guests: false })
    expect(skipReason(block, none, DEFAULTS)).toBeNull()
    expect(skipReason(block, none, NO_GUESTS_OFF)).toBe('without_guests')
    expect(skipReason(event(), none, NO_GUESTS_OFF)).toBeNull()
    expect(startsChecked(timedLog(block), null, none, NO_GUESTS_OFF, now)).toBe(false)
  })

  test('auto-track skips tasks, with the Tasks switch on or off', () => {
    const task = event({ kind: 'task', free: true, guests: false })
    expect(skipReason(task, none, DEFAULTS)).toBe('task')
    expect(skipReason(task, none, { ...DEFAULTS, showTasks: true })).toBe('task')
    // The guests switch doesn't name a task.
    expect(skipReason(task, none, NO_GUESTS_OFF)).toBe('task')
    expect(startsChecked(timedLog(task), null, none, { ...DEFAULTS, showTasks: true }, now)).toBe(
      false,
    )
  })

  test('a started meeting nobody logged starts checked; one to come, logged, or hidden does not', () => {
    expect(startsChecked(timedLog(event()), null, none, DEFAULTS, now)).toBe(true)
    expect(startsChecked(timedLog(event()), 'deleted', none, DEFAULTS, now)).toBe(false)
    expect(startsChecked(timedLog(event()), null, new Set([event().key]), DEFAULTS, now)).toBe(
      false,
    )
    const later = event({
      startedAt: new Date('2026-11-03T13:00:00Z'),
      stoppedAt: new Date('2026-11-03T14:00:00Z'),
    })
    expect(startsChecked(timedLog(later), null, none, DEFAULTS, now)).toBe(false)
  })
})

describe('hiddenAs', () => {
  const series = 'google:anna@snowhound.eu:standup'
  const standup = event({ seriesKey: series })

  test('tells an occurrence hidden as itself from one hidden with its series', () => {
    expect(hiddenAs(standup, new Set([standup.key]))).toBe('event')
    expect(hiddenAs(standup, new Set([series]))).toBe('series')
    expect(hiddenAs(standup, new Set([standup.key, series]))).toBe('series')
    expect(hiddenAs(event(), new Set([series]))).toBeNull()
  })
})

describe('loggablesIn', () => {
  test("lists a range's days in order, all-day first, without working locations", () => {
    const range = {
      from: startOfDay('2026-11-03', ZONE),
      to: startOfDay('2026-11-05', ZONE),
    }
    const items = loggablesIn(
      [
        event({
          key: 'k:late',
          startedAt: new Date('2026-11-04T12:00:00Z'),
          stoppedAt: new Date('2026-11-04T13:00:00Z'),
        }),
        event({ key: 'k:early' }),
        event({ key: 'k:office', kind: 'working_location' }),
        allDay('2026-11-04', '2026-11-05'),
        event({
          key: 'k:outside',
          startedAt: new Date('2026-11-06T08:00:00Z'),
          stoppedAt: new Date('2026-11-06T09:00:00Z'),
        }),
      ],
      new Set(),
      DEFAULTS,
      range,
      ZONE,
      'EE',
    )
    expect(items.map((i) => i.key)).toEqual([
      'k:early',
      'google:anna@snowhound.eu:trip:2026-11-04',
      'k:late',
    ])
  })

  test('leaves out the events the user hid, as themselves or with their series', () => {
    const range = { from: startOfDay('2026-11-03', ZONE), to: startOfDay('2026-11-04', ZONE) }
    const events = [
      event({ key: 'k:one' }),
      event({ key: 'k:standup-1', seriesKey: 'k:standup' }),
      event({ key: 'k:lunch-1', seriesKey: 'k:lunch' }),
      allDay('2026-11-03', '2026-11-04', { key: 'k:offsite' }),
    ]
    const hidden = new Set(['k:one', 'k:lunch', 'k:offsite'])
    expect(loggablesIn(events, hidden, DEFAULTS, range, ZONE, 'EE').map((i) => i.key)).toEqual([
      'k:standup-1',
    ])
  })

  test('leaves out what the Events popover leaves out of the calendar', () => {
    const range = { from: startOfDay('2026-11-03', ZONE), to: startOfDay('2026-11-04', ZONE) }
    const events = [
      event({ key: 'k:meeting' }),
      event({ key: 'k:block', guests: false }),
      event({ key: 'k:declined', response: 'declined' }),
      event({ key: 'k:hidden' }),
      allDay('2026-11-03', '2026-11-04', { key: 'k:offsite', guests: false }),
    ]
    const hidden = new Set(['k:hidden'])
    function keys(filters: EventFilters) {
      return loggablesIn(events, hidden, filters, range, ZONE, 'EE').map((i) => i.key)
    }
    expect(keys(NO_GUESTS_OFF)).toEqual(['k:offsite:2026-11-03', 'k:meeting'])
    const all = { ...DEFAULTS, showDeclinedEvents: true, showHiddenEvents: true }
    expect(keys(all)).toEqual([
      'k:offsite:2026-11-03',
      'k:meeting',
      'k:block',
      'k:declined',
      'k:hidden',
    ])
  })
})

describe('leftOut and leftOutCounts', () => {
  const block = event({ key: 'k:block', guests: false })
  const focus = event({ key: 'k:focus', kind: 'focus_time', guests: false })
  const declined = event({ key: 'k:declined', response: 'declined' })
  const hiddenOne = event({ key: 'k:hidden', guests: false, response: 'declined' })
  const task = event({ key: 'k:task', kind: 'task', free: true, guests: false })
  const hidden = new Set(['k:hidden'])

  test('the defaults leave out declined and hidden events, and keep those without guests', () => {
    expect(leftOut(event(), hidden, DEFAULTS)).toBeNull()
    expect(leftOut(block, hidden, DEFAULTS)).toBeNull()
    expect(leftOut(task, hidden, DEFAULTS)).toBe('task')
    expect(leftOut(declined, hidden, DEFAULTS)).toBe('declined')
    // Hiding names the reason first, whatever else the event is.
    expect(leftOut(hiddenOne, hidden, DEFAULTS)).toBe('hidden')
  })

  test('Events without guests off leaves out timed events and focus time without guests', () => {
    expect(leftOut(block, hidden, NO_GUESTS_OFF)).toBe('without_guests')
    expect(leftOut(focus, hidden, NO_GUESTS_OFF)).toBe('without_guests')
    expect(leftOut(event(), hidden, NO_GUESTS_OFF)).toBeNull()
  })

  test('only the Tasks switch governs tasks', () => {
    const tasksOn = { ...DEFAULTS, showTasks: true }
    expect(leftOut(task, hidden, tasksOn)).toBeNull()
    expect(leftOut(task, hidden, { ...tasksOn, showEventsWithoutGuests: false })).toBeNull()
    expect(leftOut(task, hidden, NO_GUESTS_OFF)).toBe('task')
    // Tasks on leaves busy focus time to the guests switch.
    expect(leftOut(focus, hidden, { ...tasksOn, showEventsWithoutGuests: false })).toBe(
      'without_guests',
    )
  })

  test('the guests switch keeps all-day events, out of office, and working locations', () => {
    const frames = [
      allDay('2026-11-03', '2026-11-04', { guests: false }),
      event({ kind: 'out_of_office', guests: false }),
      event({ kind: 'working_location', guests: false }),
    ]
    for (const e of frames) expect(leftOut(e, hidden, NO_GUESTS_OFF)).toBeNull()
    // Hiding still removes one.
    const hiddenDay = allDay('2026-11-03', '2026-11-04', { key: 'k:hidden', guests: false })
    expect(leftOut(hiddenDay, hidden, NO_GUESTS_OFF)).toBe('hidden')
  })

  test('Declined events and Hidden events on show them', () => {
    const on = { ...DEFAULTS, showDeclinedEvents: true, showHiddenEvents: true }
    expect(leftOut(declined, hidden, on)).toBeNull()
    expect(leftOut(hiddenOne, hidden, on)).toBeNull()
  })

  test('counts each reason', () => {
    const events = [event(), block, focus, task, declined, hiddenOne]
    expect(leftOutCounts(events, hidden, NO_GUESTS_OFF)).toEqual({
      hidden: 1,
      without_guests: 2,
      task: 1,
      declined: 1,
    })
    expect(leftOutCounts(events, hidden, DEFAULTS)).toEqual({
      hidden: 1,
      without_guests: 0,
      task: 1,
      declined: 1,
    })
  })
})

describe('suggestProject', () => {
  function entry(description: string, projectId: string | null, startedAt: string) {
    return { description, projectId, startedAt: new Date(startedAt) }
  }
  const projects = [{ id: 'p-1' }, { id: 'p-2' }]

  test("takes the project of the latest entry with the meeting's title", () => {
    const entries = [
      entry('Standup', 'p-1', '2026-11-02T07:30:00Z'),
      entry('Standup', 'p-2', '2026-10-30T07:30:00Z'),
      entry('Review', 'p-2', '2026-11-03T07:30:00Z'),
    ]
    expect(suggestProject(event(), entries, projects)).toBe('p-1')
  })

  test('suggests none without a match, or when the project is no longer active', () => {
    expect(
      suggestProject(event(), [entry('Review', 'p-1', '2026-11-02T07:30:00Z')], projects),
    ).toBeNull()
    expect(
      suggestProject(event(), [entry('Standup', 'p-archived', '2026-11-02T07:30:00Z')], projects),
    ).toBeNull()
  })
})
