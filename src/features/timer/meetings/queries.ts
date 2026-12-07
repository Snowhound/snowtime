// A week's or a range's calendar events. They come from the provider on each read and are
// never stored, so the cache is the only copy; a minute's staleness spares the provider a
// read on every week flip.
import { queryOptions, useMutation, useQueryClient } from '@tanstack/solid-query'
import { isServer } from 'solid-js/web'
import { hideCalendarEvent, listCalendarEvents, showCalendarEvent } from '~/lib/api/calendar'
import type { Range } from '~/lib/calendar'
import { cacheUpdate, optimistic } from '~/lib/queries/query'
import type { CalendarEventKeyInput, CalendarEvents } from '~/server/calendar/calendar.schemas'

const eventsKey = ['calendar-events']

export function calendarEventsQuery(organizationId: string, range: Range) {
  return queryOptions({
    queryKey: [...eventsKey, organizationId, range.from, range.to],
    queryFn: () =>
      listCalendarEvents({ organizationId, from: new Date(range.from), to: new Date(range.to) }),
    staleTime: 60_000,
    enabled: !isServer,
  })
}

// Hiding is per user, so every cached read of events, in each organization, takes the change
// before the server answers.
function hiddenUpdate(hidden: boolean) {
  return cacheUpdate<CalendarEvents, CalendarEventKeyInput>(eventsKey, (data, { key }) => ({
    ...data,
    hidden: hidden
      ? [...data.hidden.filter((k) => k !== key), key]
      : data.hidden.filter((k) => k !== key),
  }))
}

// The writes to each key, in the order the user made them. Undo right after Hide sends Show
// again while Hide may still be on its way; sent at once, Show could reach the database first
// and remove nothing, and the event would stay hidden. Each write waits for the one before.
const writes = new Map<string, Promise<unknown>>()

function inOrder<T>(key: string, write: () => Promise<T>): Promise<T> {
  const next = (writes.get(key) ?? Promise.resolve()).then(write, write)
  const settled = next.catch(() => undefined)
  writes.set(key, settled)
  void settled.finally(() => {
    if (writes.get(key) === settled) writes.delete(key)
  })
  return next
}

export function useHideCalendarEvent() {
  const queryClient = useQueryClient()
  return useMutation(() => ({
    mutationFn: (input: CalendarEventKeyInput) =>
      inOrder(input.key, () => hideCalendarEvent(input)),
    ...optimistic(queryClient, [hiddenUpdate(true)]),
  }))
}

export function useShowCalendarEvent() {
  const queryClient = useQueryClient()
  return useMutation(() => ({
    mutationFn: (input: CalendarEventKeyInput) =>
      inOrder(input.key, () => showCalendarEvent(input)),
    ...optimistic(queryClient, [hiddenUpdate(false)]),
  }))
}
