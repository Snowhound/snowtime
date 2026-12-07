// The calendar events of a range, and what the user did with each, for the views that show
// them beside the entries: the week calendar and the list.
import { keepPreviousData, useQueryClient } from '@tanstack/solid-query'
import { createMemo } from 'solid-js'
import type { Range } from '~/lib/calendar'
import type { Region } from '~/lib/holidays/holidays'
import { calendarsQuery } from '~/lib/queries/calendar'
import { useQuery } from '~/lib/queries/use-query'
import { type CalendarEvent, hiddenAs } from '~/server/calendar/calendar.schemas'
import type { Entry } from '../queries'
import {
  type EventFilters,
  connectionNeedsReconnect,
  dayLogs,
  leftOut,
  logState,
  timedLog,
} from './meetings'
import { calendarEventsQuery, useHideCalendarEvent, useShowCalendarEvent } from './queries'

export function createMeetingState(props: {
  organizationId: string
  range: () => Range
  // The loaded entries, whose keys count as logged here.
  entries: () => readonly Entry[]
  zone: () => string
  region: () => Region
  filters: () => EventFilters
}) {
  const calendars = useQuery(() => calendarsQuery)
  function connected() {
    return !!calendars.data?.available && (calendars.data?.connections.length ?? 0) > 0
  }
  const events = useQuery(() => ({
    ...calendarEventsQuery(props.organizationId, props.range()),
    enabled: connected(),
    placeholderData: keepPreviousData,
  }))
  const entryKeys = createMemo(
    () => new Set(props.entries().flatMap((e) => (e.calendarEvent ? [e.calendarEvent] : []))),
  )
  function stateOf(key: string) {
    return logState(key, entryKeys(), events.data?.logs ?? [], props.organizationId)
  }
  // The keys the user hid, of events and of series.
  const hidden = createMemo(() => new Set(events.data?.hidden))
  function hiddenAsOf(event: CalendarEvent) {
    return hiddenAs(event, hidden())
  }
  // The events drawn: none with Show calendar events off, else those the Events popover's
  // switches keep. Hidden events, with their switch on, are drawn faded to show again.
  function shownEvents() {
    if (!connected() || !props.filters().showCalendarEvents) return []
    return (events.data?.events ?? []).filter((e) => !leftOut(e, hidden(), props.filters()))
  }
  // The events of a range not logged here, as the calendar would draw them.
  function eventsIn(range: Range) {
    if (!connected()) return []
    return (events.data?.events ?? []).filter(
      (e) =>
        e.startedAt.getTime() < range.to &&
        e.stoppedAt.getTime() > range.from &&
        stateOf(e.key) !== 'here',
    )
  }
  // How many events of a range the Events popover leaves out, for its button.
  function leftOutIn(range: Range) {
    const all = eventsIn(range)
    if (!props.filters().showCalendarEvents) return all.length
    return all.filter((e) => leftOut(e, hidden(), props.filters())).length
  }
  // What the user hid in a range: occurrences, and series by their key.
  function hiddenIn(range: Range) {
    let events = 0
    const series = new Set<string>()
    for (const e of eventsIn(range)) {
      const as = hiddenAsOf(e)
      if (as === 'series') series.add(e.seriesKey!)
      else if (as === 'event') events++
    }
    return { events, series: series.size }
  }
  function loggablesOf(event: CalendarEvent) {
    return event.allDay ? dayLogs(event, props.zone(), props.region()) : [timedLog(event)]
  }
  function sourceOf(event: { sourceId: string }) {
    return calendars.data?.connections
      .flatMap((c) => c.sources)
      .find((s) => s.id === event.sourceId)
  }
  // A dot in the calendar's color tells calendars apart once more than one shows.
  function dotOf(event: { sourceId: string }) {
    const shown = calendars.data?.connections.flatMap((c) => c.sources).filter((s) => s.shown)
    return shown && shown.length > 1 ? (sourceOf(event)?.color ?? null) : null
  }
  function needsReconnect() {
    return (
      connectionNeedsReconnect(events.data) ||
      !!calendars.data?.connections.some((c) => c.status === 'reconnect')
    )
  }
  // The events are read again after a log or its Undo, for the keys' new state.
  const queryClient = useQueryClient()
  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['calendar-events', props.organizationId] })
  }
  const hideEvent = useHideCalendarEvent()
  const showEvent = useShowCalendarEvent()
  type Handlers = { onError?: (error: unknown) => void }
  // Hides an event, or with its series key every meeting of the series, and shows it again.
  function hide(key: string, handlers: Handlers) {
    hideEvent.mutate({ key }, handlers)
  }
  function show(key: string, handlers: Handlers) {
    showEvent.mutate({ key }, handlers)
  }
  return {
    connected,
    events,
    entryKeys,
    stateOf,
    hidden,
    hiddenAsOf,
    hide,
    show,
    shownEvents,
    leftOutIn,
    hiddenIn,
    loggablesOf,
    sourceOf,
    dotOf,
    needsReconnect,
    refresh,
  }
}
