import { render, screen } from '@solidjs/testing-library'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import type { Project } from '~/lib/queries/projects'
import type { CalendarEvent } from '~/server/calendar/calendar.schemas'
import { type LogChoice, LogDialog } from './log-dialog'
import type { EventFilters } from './meetings'

const api = vi.hoisted(() => ({ listCalendarEvents: vi.fn() }))
vi.mock('~/lib/api/calendar', () => api)

function meeting(id: string, start: string, end: string, patch: Partial<CalendarEvent> = {}) {
  return {
    key: `google:anna@snowhound.eu:${id}`,
    seriesKey: null,
    sourceId: 'source-1',
    title: id,
    startedAt: new Date(start),
    stoppedAt: new Date(end),
    allDay: false,
    free: false,
    response: 'accepted',
    kind: 'event',
    guests: true,
    ...patch,
  } satisfies CalendarEvent
}

// The settings' defaults: tasks, declined, and hidden events off.
const DEFAULTS: EventFilters = {
  showCalendarEvents: true,
  showEventsWithoutGuests: true,
  showTasks: false,
  showDeclinedEvents: false,
  showHiddenEvents: false,
}

function project(id: string, name: string): Project {
  return { id, name, color: null, archivedAt: null, hasEntries: true, teamIds: [] }
}

function renderDialog(
  entryKeys: ReadonlySet<string> = new Set(),
  filters = DEFAULTS,
  more: {
    projects?: Project[]
    suggest?: (event: CalendarEvent) => string | null
    onLog?: (choices: LogChoice[]) => void
  } = {},
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(() => (
    <QueryClientProvider client={queryClient}>
      <LogDialog
        open
        initial={{ from: '2026-11-03', to: '2026-11-03' }}
        organizationId="org-1"
        zone="Europe/Tallinn"
        region="EE"
        weekStart="mon"
        today="2026-11-03"
        now={Date.parse('2026-11-03T15:00:00Z')}
        projects={more.projects ?? []}
        suggest={more.suggest ?? (() => null)}
        entryKeys={entryKeys}
        filters={filters}
        formatTime={(ms) => new Date(ms).toISOString().slice(11, 16)}
        onLog={more.onLog ?? (() => {})}
        onClose={() => {}}
      />
    </QueryClientProvider>
  ))
}

describe('LogDialog', () => {
  test("a day's checkbox checks, then unchecks, all its meetings", async () => {
    api.listCalendarEvents.mockResolvedValue({
      events: [
        meeting('Standup', '2026-11-03T07:30:00Z', '2026-11-03T07:45:00Z'),
        meeting('Review', '2026-11-03T09:00:00Z', '2026-11-03T10:00:00Z', {
          response: 'declined',
        }),
      ],
      logs: [],
      hidden: [],
      connections: [],
    })
    renderDialog(new Set(), { ...DEFAULTS, showDeclinedEvents: true })
    const day = await screen.findByRole('checkbox', { name: /Tuesday/ })
    const standup = screen.getByRole('checkbox', { name: /Standup/ })
    const review = screen.getByRole('checkbox', { name: /Review/ })
    expect(day).toBePartiallyChecked()

    await userEvent.click(day)
    expect(standup).toBeChecked()
    expect(review).toBeChecked()
    expect(day).toBeChecked()

    await userEvent.click(day)
    expect(standup).not.toBeChecked()
    expect(review).not.toBeChecked()
    expect(day).not.toBeChecked()
  })

  test('keeps the project each meeting shows through checking and picking, and logs it', async () => {
    api.listCalendarEvents.mockResolvedValue({
      events: [
        meeting('Standup', '2026-11-03T07:30:00Z', '2026-11-03T07:45:00Z'),
        meeting('Demo', '2026-11-03T16:00:00Z', '2026-11-03T17:00:00Z'),
      ],
      logs: [],
      hidden: [],
      connections: [],
    })
    const onLog = vi.fn()
    renderDialog(new Set(), DEFAULTS, {
      projects: [project('p1', 'Acme'), project('p2', 'Beta')],
      suggest: () => 'p1',
      onLog,
    })
    const day = await screen.findByRole('checkbox', { name: /Tuesday/ })
    const standup = screen.getByRole('combobox', { name: /Standup/ })
    const demo = screen.getByRole('combobox', { name: /Demo/ })
    expect(standup).toHaveValue('p1')
    expect(demo).toHaveValue('p1')

    await userEvent.click(day)
    expect(standup).toHaveValue('p1')
    expect(demo).toHaveValue('p1')

    await userEvent.selectOptions(standup, 'p2')
    expect(standup).toHaveValue('p2')
    await userEvent.selectOptions(demo, '')
    expect(demo).toHaveValue('')
    await userEvent.selectOptions(demo, 'p2')
    expect(demo).toHaveValue('p2')

    await userEvent.click(screen.getByRole('button', { name: /^Log 2/ }))
    expect(onLog.mock.calls[0][0].map((c: LogChoice) => [c.item.event.title, c.projectId])).toEqual(
      [
        ['Standup', 'p2'],
        ['Demo', 'p2'],
      ],
    )
  })

  test('leaves out the meetings the user hid, one by its key and a series by its own', async () => {
    const lunch = meeting('Lunch', '2026-11-03T10:00:00Z', '2026-11-03T11:00:00Z', {
      seriesKey: 'google:anna@snowhound.eu:lunch',
    })
    const townHall = meeting('Town hall', '2026-11-03T12:00:00Z', '2026-11-03T13:00:00Z')
    const standup = meeting('Standup', '2026-11-03T07:30:00Z', '2026-11-03T07:45:00Z', {
      seriesKey: 'google:anna@snowhound.eu:standup',
    })
    api.listCalendarEvents.mockResolvedValue({
      events: [standup, lunch, townHall],
      logs: [],
      hidden: ['google:anna@snowhound.eu:lunch', townHall.key],
      connections: [],
    })
    renderDialog()
    expect(await screen.findByRole('checkbox', { name: /Standup/ })).toBeChecked()
    expect(screen.queryByText('Lunch')).toBeNull()
    expect(screen.queryByText('Town hall')).toBeNull()
    expect(
      screen.getByText('Left out by your Events settings: 2 hidden events.'),
    ).toBeInTheDocument()
  })

  test('lists what the Events popover shows and names what it leaves out', async () => {
    const block = meeting('Deep work', '2026-11-03T11:00:00Z', '2026-11-03T13:00:00Z', {
      guests: false,
    })
    const task = meeting('Review PR', '2026-11-03T13:00:00Z', '2026-11-03T13:30:00Z', {
      guests: false,
      kind: 'task',
      free: true,
    })
    const vendor = meeting('Vendor call', '2026-11-03T09:00:00Z', '2026-11-03T09:30:00Z', {
      response: 'declined',
    })
    const away = meeting('Dentist', '2026-11-03T14:00:00Z', '2026-11-03T15:00:00Z', {
      guests: false,
      kind: 'out_of_office',
    })
    const standup = meeting('Standup', '2026-11-03T07:30:00Z', '2026-11-03T07:45:00Z')
    api.listCalendarEvents.mockResolvedValue({
      events: [standup, vendor, block, task, away],
      logs: [],
      hidden: [],
      connections: [],
    })
    renderDialog(new Set(), { ...DEFAULTS, showEventsWithoutGuests: false })
    expect(await screen.findByRole('checkbox', { name: /Standup/ })).toBeChecked()
    // Out of office frames the day, so the guests switch keeps it.
    expect(screen.getByText('Dentist')).toBeInTheDocument()
    expect(screen.queryByText('Deep work')).toBeNull()
    expect(screen.queryByText('Review PR')).toBeNull()
    expect(screen.queryByText('Vendor call')).toBeNull()
    expect(
      screen.getByText(
        'Left out by your Events settings: 1 event without guests, 1 task, and 1 declined event.',
      ),
    ).toBeInTheDocument()
  })

  test('with Tasks on, lists a task unchecked, as not a meeting', async () => {
    const task = meeting('Review PR', '2026-11-03T13:00:00Z', '2026-11-03T13:30:00Z', {
      guests: false,
      kind: 'task',
      free: true,
    })
    const standup = meeting('Standup', '2026-11-03T07:30:00Z', '2026-11-03T07:45:00Z')
    api.listCalendarEvents.mockResolvedValue({
      events: [standup, task],
      logs: [],
      hidden: [],
      connections: [],
    })
    renderDialog(new Set(), { ...DEFAULTS, showTasks: true, showEventsWithoutGuests: false })
    expect(await screen.findByRole('checkbox', { name: /Standup/ })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Review PR/ })).not.toBeChecked()
    expect(screen.getByText('Task, not a meeting')).toBeInTheDocument()
    expect(screen.queryByText(/^Left out by/)).toBeNull()
  })

  test('a day with every meeting logged has no checkbox', async () => {
    const standup = meeting('Standup', '2026-11-03T07:30:00Z', '2026-11-03T07:45:00Z')
    api.listCalendarEvents.mockResolvedValue({
      events: [standup],
      logs: [],
      hidden: [],
      connections: [],
    })
    renderDialog(new Set([standup.key]))
    expect(await screen.findByText('Standup')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})
