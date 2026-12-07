import { render, screen } from '@solidjs/testing-library'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import type { CalendarEvent } from '~/server/calendar/calendar.schemas'
import { EventPopover, type HideScope } from './event-popover'
import { timedLog } from './meetings'

const lunch: CalendarEvent = {
  key: 'google:anna@snowhound.eu:lunch_20261103',
  seriesKey: 'google:anna@snowhound.eu:lunch',
  sourceId: 'source-1',
  title: 'Lunch',
  startedAt: new Date('2026-11-03T10:00:00Z'),
  stoppedAt: new Date('2026-11-03T11:00:00Z'),
  allDay: false,
  free: false,
  response: 'accepted',
  kind: 'event',
  guests: true,
}

function renderPopover(event: CalendarEvent, hidden: HideScope | null) {
  const anchor = document.createElement('button')
  document.body.append(anchor)
  const handlers = { onHide: vi.fn(), onShow: vi.fn(), onLog: vi.fn() }
  render(() => (
    <EventPopover
      target={{ event, anchor }}
      loggables={(e) => [timedLog(e)]}
      stateOf={() => null}
      source={() => undefined}
      projects={[]}
      zone="Europe/Tallinn"
      now={Date.parse('2026-11-03T15:00:00Z')}
      runningSince={null}
      formatTime={(ms) => new Date(ms).toISOString().slice(11, 16)}
      suggest={() => null}
      hiddenAs={() => hidden}
      focusAfterHide={() => null}
      onClose={() => {}}
      {...handlers}
    />
  ))
  return handlers
}

describe('EventPopover', () => {
  test('a series opens a menu: This meeting or Every meeting in the series', async () => {
    const { onHide } = renderPopover(lunch, null)
    await userEvent.click(await screen.findByRole('button', { name: 'Hide…' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'This meeting' }))
    expect(onHide).toHaveBeenCalledWith(lunch, 'event')
  })

  test('a one-off hides at once', async () => {
    const { onHide } = renderPopover({ ...lunch, seriesKey: null }, null)
    await userEvent.click(await screen.findByRole('button', { name: 'Hide this meeting' }))
    expect(onHide).toHaveBeenCalledWith({ ...lunch, seriesKey: null }, 'event')
  })

  test('a hidden series says so, offers Show again, and still logs by hand', async () => {
    const { onShow } = renderPopover(lunch, 'series')
    expect(
      await screen.findByText(
        "You hid every meeting in this series. They aren't listed in Log meetings or auto-tracked.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show the series again' }))
    expect(onShow).toHaveBeenCalledWith(lunch)
  })

  test("an event without guests says so in place of the user's answer", async () => {
    renderPopover({ ...lunch, guests: false, response: 'organizer' }, null)
    expect(await screen.findByText('Only you, no guests')).toBeInTheDocument()
    expect(screen.queryByText('You organize it')).toBeNull()
  })

  test("a meeting with guests shows the user's answer", async () => {
    renderPopover(lunch, null)
    expect(await screen.findByText('You accepted')).toBeInTheDocument()
    expect(screen.queryByText('Only you, no guests')).toBeNull()
  })

  test('a hidden all-day event is an event, not a meeting', async () => {
    const offsite = { ...lunch, seriesKey: null, title: 'Offsite', allDay: true }
    renderPopover(offsite, 'event')
    expect(
      await screen.findByText(
        "You hid this event. It isn't listed in Log meetings or auto-tracked.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show this event again' })).toBeInTheDocument()
  })
})
