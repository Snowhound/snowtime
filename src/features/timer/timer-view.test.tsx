import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import userEvent from '@testing-library/user-event'
import type { JSX } from 'solid-js'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { addDays, atLocalTime, localDate } from '~/lib/calendar'
import { newId } from '~/lib/queries/query'
import type { Settings } from '~/lib/queries/settings'
import type { CalendarEvent } from '~/server/calendar/calendar.schemas'
import type { RecentWork } from '~/server/entries/entries.schemas'
import { AppError } from '~/server/errors'
import type { UpdateSettingsInput } from '~/server/settings/settings.schemas'
import type { Entry, RunningTimer } from './queries'
import { TimerPage } from './timer-page'

// The backend stays out of the DOM tests. Each mock answers from `server`, which
// a test sets up, so a refetch after a mutation sees what the server would return.
const fn = vi.hoisted(() => ({
  getRunningTimer: vi.fn(),
  startTimer: vi.fn(),
  stopTimer: vi.fn(),
  listEntries: vi.fn(),
  listRecentWork: vi.fn(),
  getFirstEntryStart: vi.fn(),
  createEntry: vi.fn(),
  createEntries: vi.fn(),
  updateEntry: vi.fn(),
  deleteEntry: vi.fn(),
  deleteEntries: vi.fn(),
  listProjects: vi.fn(),
  getAppSession: vi.fn(),
  updateSettings: vi.fn(),
  getCalendars: vi.fn(),
  listCalendarEvents: vi.fn(),
  hideCalendarEvent: vi.fn(),
  showCalendarEvent: vi.fn(),
}))
vi.mock('~/lib/api/auth', () => fn)
vi.mock('~/lib/api/calendar', () => fn)
vi.mock('~/lib/api/entries', () => fn)
vi.mock('~/lib/api/projects', () => fn)
vi.mock('~/lib/api/settings', () => fn)
vi.mock('~/lib/api/timer', () => fn)
// The view renders without a router; its one link only needs to be there.
vi.mock('@tanstack/solid-router', () => ({
  Link: (props: { to: string; hash?: string; class?: string; children: JSX.Element }) => (
    <a href={`${props.to}#${props.hash}`} class={props.class}>
      {props.children}
    </a>
  ),
}))

const zone = 'Europe/Tallinn'
const organizationId = newId()
const userId = newId()
const snowtime = {
  id: newId(),
  name: 'Snowtime',
  color: '#3b82b8',
  archivedAt: null,
  teamIds: [],
}

const server: {
  running: RunningTimer | null
  entries: Entry[]
  // listRecentWork's answer: work older than the loaded days.
  recentWork: RecentWork[]
  settings: Settings
  issueLinks: string | null
} = {
  running: null,
  entries: [],
  recentWork: [],
  settings: defaultSettings(),
  issueLinks: null,
}

function defaultSettings(): Settings {
  return {
    timeZone: zone,
    weekStart: 'mon',
    locale: 'en',
    theme: 'system',
    timerLayout: 'bar',
    showSummary: false,
    compactRows: false,
    wideTimer: false,
    compactButtons: false,
    timerView: 'list',
    calendarWeekend: false,
    showCalendarEvents: true,
    showEventsWithoutGuests: true,
    showTasks: false,
    showDeclinedEvents: false,
    showHiddenEvents: false,
    appIcon: '02',
    sceneCollection: 'mountains',
    scenePin: null,
    sceneBackground: true,
    sceneStrength: 'dimmed',
    surfaces: 'glass',
    sceneWeather: true,
    sceneIntro: true,
    sceneTagline: true,
    durationFormat: 'clock',
    dateFormat: 'dmy',
    timeFormat: '24h',
    copyDurationPattern: 'H:MM:SS',
    copyDurationControl: 'text',
    country: null,
  }
}

function session() {
  return {
    activeOrganizationId: organizationId,
    user: { id: userId },
    organizations: [{ id: organizationId, name: 'Snowhound', issueLinks: server.issueLinks }],
    settings: { ...server.settings },
  }
}

// An entry that started `daysAgo` days ago at the time, in the test zone.
function entry(daysAgo: number, start: string, end: string, description: string): Entry {
  const date = addDays(localDate(Date.now(), zone), -daysAgo)
  return {
    id: newId(),
    organizationId,
    userId,
    projectId: snowtime.id,
    description,
    ticket: null,
    startedAt: new Date(atLocalTime(date, start, zone)),
    stoppedAt: new Date(atLocalTime(date, end, zone)),
    calendarEvent: null,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function renderView() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(['session'], session())
  render(() => (
    <QueryClientProvider client={queryClient}>
      <TimerPage organizationId={organizationId} />
    </QueryClientProvider>
  ))
}

// A row mounts its menus and popovers once the pointer is over it, as a mouse is before it
// clicks, so the button is found again after the hover.
async function clickInRow(name: string | RegExp) {
  await userEvent.hover(screen.getByRole('button', { name }))
  await userEvent.click(screen.getByRole('button', { name }))
}

// Kobalte's triggers, which a row has only while its editor is mounted.
function mountedTriggers(row: HTMLElement) {
  return row.querySelectorAll('[data-closed], [data-expanded]').length
}

function timer() {
  return screen.getByRole('region', { name: 'Timer' })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  server.running = null
  server.entries = [entry(1, '09:00', '10:30', 'Invoice export review')]
  server.settings = defaultSettings()
  server.issueLinks = null
  fn.getAppSession.mockImplementation(async () => session())
  // Copies, as the real server sends: the query cache writes into the objects it holds.
  fn.getRunningTimer.mockImplementation(async () => server.running && { ...server.running })
  fn.listEntries.mockImplementation(async () => server.entries.map((e) => ({ ...e })))
  server.recentWork = []
  fn.listRecentWork.mockImplementation(async () => server.recentWork.map((w) => ({ ...w })))
  fn.getFirstEntryStart.mockImplementation(async () => {
    const starts = [...server.entries, ...(server.running ? [server.running] : [])].map((e) =>
      e.startedAt.getTime(),
    )
    return starts.length ? new Date(Math.min(...starts)) : null
  })
  fn.listProjects.mockResolvedValue([snowtime])
  fn.getCalendars.mockResolvedValue({ available: false, connections: [] })
})

afterEach(() => {
  vi.useRealTimers()
})

// Opens the View popover, whose button's name may count the events the list leaves out.
async function openView() {
  await userEvent.click(screen.getByRole('button', { name: /^View settings/ }))
  return screen.findByRole('dialog', { name: 'View' })
}

describe('TimerView', () => {
  test('starts on Enter and stops, showing each at once', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const started = deferred<unknown>()
    fn.startTimer.mockReturnValue(started.promise)

    await userEvent.click(within(timer()).getByLabelText('Project'))
    await userEvent.click(await screen.findByRole('option', { name: 'Snowtime' }))
    expect(within(timer()).getByLabelText('Project')).toHaveTextContent('Snowtime')
    await userEvent.type(
      within(timer()).getByPlaceholderText('What are you working on?'),
      'Timer view{Enter}',
    )

    // Running before the server answers.
    expect(await within(timer()).findByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(fn.startTimer).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Timer view', projectId: snowtime.id }),
    )
    const { id } = fn.startTimer.mock.calls[0][0]
    server.running = {
      ...entry(0, '00:00', '00:01', 'Timer view'),
      id,
      startedAt: new Date(),
      stoppedAt: null,
      project: snowtime,
    }
    started.resolve({ started: server.running, stopped: null })

    fn.stopTimer.mockImplementation(async () => {
      server.entries = [{ ...server.running!, stoppedAt: new Date() }, ...server.entries]
      server.running = null
    })
    await userEvent.click(within(timer()).getByRole('button', { name: 'Stop' }))
    expect(fn.stopTimer).toHaveBeenCalledWith({ id })
    expect(await within(timer()).findByRole('button', { name: 'Start' })).toBeInTheDocument()
    expect(within(timer()).getByPlaceholderText('What are you working on?')).toHaveValue('')
    expect(within(timer()).getByLabelText('Project')).toHaveTextContent('Snowtime')
    expect(await screen.findByDisplayValue('Timer view')).toBeInTheDocument()
    expect(screen.getByText('Today')).toBeInTheDocument()
  })

  test('restores the project in this browser and remembers No project', async () => {
    localStorage.setItem(`snowtime:timer-project:${userId}:${organizationId}`, snowtime.id)
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    expect(within(timer()).getByLabelText('Project')).toHaveTextContent('Snowtime')
    await userEvent.click(within(timer()).getByLabelText('Project'))
    await userEvent.click(await screen.findByRole('option', { name: 'No project' }))
    expect(localStorage.getItem(`snowtime:timer-project:${userId}:${organizationId}`)).toBe('')
  })

  test('ignores a remembered unavailable project', async () => {
    localStorage.setItem(`snowtime:timer-project:${userId}:${organizationId}`, 'unavailable')
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    expect(within(timer()).getByLabelText('Project')).toHaveTextContent('No project')
  })

  test('rolls back a failed start and says why', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const started = deferred<unknown>()
    fn.startTimer.mockReturnValue(started.promise)

    await userEvent.click(within(timer()).getByRole('button', { name: 'Start' }))
    expect(await within(timer()).findByRole('button', { name: 'Stop' })).toBeInTheDocument()
    started.reject(new AppError('NOT_FOUND', 'project_archived'))

    expect(await within(timer()).findByRole('button', { name: 'Start' })).toBeInTheDocument()
    expect(await screen.findByText('The project is archived.')).toBeInTheDocument()
  })

  test('deletes an entry from its menu at once', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    fn.deleteEntry.mockImplementation(async () => {
      server.entries = []
    })

    await clickInRow('Actions for Invoice export review')
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    expect(fn.deleteEntry).toHaveBeenCalledWith({ organizationId, id: expect.any(String) })
    expect(screen.queryByDisplayValue('Invoice export review')).not.toBeInTheDocument()
    expect(await screen.findByText('No time tracked yet')).toBeInTheDocument()
  })

  test("Repeat… in a row's menu opens the entry popover at Repeat, which stays open", async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    fn.createEntries.mockImplementation(async ({ entries }) => entries)

    await clickInRow('Actions for Invoice export review')
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Repeat…' }))
    const popover = await screen.findByRole('dialog', { name: 'Edit entry' })
    // It stays open once the menu has closed.
    await waitFor(() => expect(screen.queryAllByRole('menu')).toHaveLength(0))
    expect(popover).toBeInTheDocument()
    expect(within(popover).getByText('Repeat')).toBeInTheDocument()
  })

  test('saves an edited description on Enter, and Escape restores it', async () => {
    renderView()
    const input = await screen.findByDisplayValue('Invoice export review')
    const { id } = server.entries[0]
    fn.updateEntry.mockImplementation(async (data: Partial<Entry>) => {
      Object.assign(server.entries[0], data)
    })

    await userEvent.clear(input)
    await userEvent.type(input, 'Invoice export{Enter}')
    expect(input).not.toHaveFocus()
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith({
        organizationId,
        id,
        description: 'Invoice export',
      }),
    )

    await waitFor(() => expect(fn.listEntries).toHaveBeenCalledTimes(2))
    await userEvent.type(input, ' draft{Escape}')
    expect(input).toHaveValue('Invoice export')
    await userEvent.tab()
    expect(fn.updateEntry).toHaveBeenCalledTimes(1)
  })

  test('shows Saved on the row once the server confirms the change, not before', async () => {
    renderView()
    const input = await screen.findByDisplayValue('Invoice export review')
    let confirm: (() => void) | undefined
    fn.updateEntry.mockImplementation(
      (data: Partial<Entry>) =>
        new Promise<void>((resolve) => {
          confirm = () => {
            Object.assign(server.entries[0], data)
            resolve()
          }
        }),
    )

    await userEvent.type(input, ' 2{Enter}')
    await waitFor(() => expect(fn.updateEntry).toHaveBeenCalled())
    expect(screen.queryByText('Saved')).not.toBeInTheDocument()

    confirm!()
    expect(await screen.findByText('Saved')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Saved')).not.toBeInTheDocument(), {
      timeout: 2000,
    })
  })

  test('reads an end before the start as the next day, and saves what that changes', async () => {
    server.entries = [entry(2, '09:00', '10:30', 'Invoice export review')]
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const { id } = server.entries[0]
    fn.updateEntry.mockResolvedValue({})

    const start = screen.getByLabelText('Start')
    fireEvent.input(start, { target: { value: '23:00' } })
    expect(screen.getByDisplayValue('11:30:00')).toBeInTheDocument()
    expect(screen.getByText('Ends the next day', { selector: '.sr-only' })).toBeInTheDocument()
    fireEvent.blur(start)

    const date = addDays(localDate(Date.now(), zone), -2)
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith({
        organizationId,
        id,
        startedAt: new Date(atLocalTime(date, '23:00', zone)),
        stoppedAt: new Date(atLocalTime(addDays(date, 1), '10:30', zone)),
      }),
    )
  })

  test('a typed duration moves the end and saves to the second from the start', async () => {
    server.entries = [entry(2, '09:00', '10:30', 'Invoice export review')]
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const { id, startedAt } = server.entries[0]
    fn.updateEntry.mockResolvedValue({})

    const duration = screen.getByLabelText('Duration')
    expect(duration).toHaveValue('1:30:00')
    fireEvent.input(duration, { target: { value: '45m' } })
    expect(screen.getByLabelText('End')).toHaveValue('09:45')
    fireEvent.blur(duration)

    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith({
        organizationId,
        id,
        stoppedAt: new Date(startedAt.getTime() + 45 * 60_000),
      }),
    )
  })

  test("a duration that doesn't read stays with its error, and Escape puts back the end", async () => {
    server.entries = [entry(2, '09:00', '10:30', 'Invoice export review')]
    renderView()
    await screen.findByDisplayValue('Invoice export review')

    const duration = screen.getByLabelText('Duration')
    fireEvent.input(duration, { target: { value: '2' } })
    expect(screen.getByLabelText('End')).toHaveValue('11:00')
    fireEvent.input(duration, { target: { value: '90' } })
    fireEvent.blur(duration)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '90 hours is over a day. For minutes, write 90m.',
    )
    expect(duration).toHaveValue('90')
    expect(fn.updateEntry).not.toHaveBeenCalled()

    fireEvent.keyDown(duration, { key: 'Escape' })
    expect(duration).toHaveValue('1:30:00')
    expect(screen.getByLabelText('End')).toHaveValue('10:30')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test("a row's duration copies through its copy button, whatever the setting", async () => {
    server.entries = [entry(2, '09:00', '10:30', 'Invoice export review')]
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    expect(screen.getByRole('button', { name: 'Copy duration 1:30:00' })).toBeInTheDocument()
  })

  test('saves a typed time on Enter and leaves the field', async () => {
    server.entries = [entry(2, '09:00', '10:30', 'Invoice export review')]
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const { id } = server.entries[0]
    fn.updateEntry.mockResolvedValue({})

    const start = screen.getByLabelText('Start')
    await userEvent.click(start)
    await userEvent.clear(start)
    await userEvent.type(start, '930{Enter}')

    const date = addDays(localDate(Date.now(), zone), -2)
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith({
        organizationId,
        id,
        startedAt: new Date(atLocalTime(date, '09:30', zone)),
      }),
    )
    expect(start).not.toHaveFocus()
  })

  test('saves an end in the future', async () => {
    server.entries = [entry(0, '00:00', '00:01', 'Invoice export review')]
    renderView()
    await screen.findByDisplayValue('Invoice export review')

    const end = screen.getByLabelText('End')
    end.focus()
    fireEvent.input(end, { target: { value: '23:59' } })
    fireEvent.keyDown(end, { key: 'Enter' })
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith(
        expect.objectContaining({ stoppedAt: expect.any(Date) }),
      ),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('rolls back a failed save and says why under the row', async () => {
    renderView()
    const input = await screen.findByDisplayValue('Invoice export review')
    fn.updateEntry.mockRejectedValue(new AppError('NOT_FOUND', 'project_archived'))

    await userEvent.clear(input)
    await userEvent.type(input, 'Renamed{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The project is archived. The change was undone.',
    )
    await waitFor(() => expect(input).toHaveValue('Invoice export review'))
  })

  test('picks the project from the row menu', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const { id } = server.entries[0]
    fn.updateEntry.mockResolvedValue({})

    await clickInRow('Project: Snowtime')
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'No project' }))
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith({ organizationId, id, projectId: null }),
    )
  })

  test('moves an entry to another day from the date popover, keeping its times', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const { id } = server.entries[0]
    fn.updateEntry.mockResolvedValue({})

    await clickInRow(/^Date: /)
    const date = addDays(localDate(Date.now(), zone), -3)
    const input = await screen.findByLabelText('Date')
    fireEvent.input(input, { target: { value: date } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith({
        organizationId,
        id,
        startedAt: new Date(atLocalTime(date, '09:00', zone)),
        stoppedAt: new Date(atLocalTime(date, '10:30', zone)),
      }),
    )
  })

  test('mounts a row’s menus and popovers only while the pointer is over it', async () => {
    renderView()
    const row = (await screen.findByDisplayValue('Invoice export review')).closest('li')!
    expect(mountedTriggers(row)).toBe(0)

    await userEvent.hover(within(row).getByRole('button', { name: 'Project: Snowtime' }))
    expect(mountedTriggers(row)).toBe(5)
    await userEvent.unhover(row)
    expect(mountedTriggers(row)).toBe(0)
  })

  test('a row focused from the keyboard keeps focus on the same field', async () => {
    renderView()
    const row = (await screen.findByDisplayValue('Invoice export review')).closest('li')!

    within(row).getByRole('button', { name: 'Actions for Invoice export review' }).focus()
    expect(mountedTriggers(row)).toBe(5)
    expect(document.activeElement).toHaveAccessibleName('Actions for Invoice export review')
    expect(document.activeElement).toHaveAttribute('data-closed')

    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
  })

  test('mounts the rows of days past the first screen once Tab is pressed', async () => {
    server.entries = [1, 2, 3, 4].flatMap((day) =>
      [1, 2, 3, 4, 5].map((hour) =>
        entry(day, `0${hour}:00`, `0${hour}:30`, `Day ${day}, ${hour}`),
      ),
    )
    renderView()
    await screen.findByDisplayValue('Day 3, 1')
    expect(screen.queryByDisplayValue('Day 4, 1')).not.toBeInTheDocument()

    await userEvent.tab()
    expect(screen.getByDisplayValue('Day 4, 1')).toBeInTheDocument()
  })

  test('the first tap on a row’s field opens it', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const date = screen.getByRole('button', { name: /^Date: / })

    // A tap focuses the button before its click; the row waits for the click.
    fireEvent.pointerDown(date, { pointerType: 'touch' })
    fireEvent.pointerUp(date, { pointerType: 'touch' })
    date.focus()
    expect(date).toBeInTheDocument()
    fireEvent.click(date)

    expect(await screen.findByLabelText('Date')).toBeInTheDocument()
    expect(document.activeElement).not.toBe(date)
  })

  test('adds a past entry by hand once its times are valid', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    fn.createEntry.mockImplementation(async (data: Entry) => {
      server.entries = [...server.entries, { ...data, organizationId, userId }]
    })

    await userEvent.click(screen.getByRole('button', { name: 'Add entry' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter a date, start and end time.')
    expect(fn.createEntry).not.toHaveBeenCalled()

    const date = addDays(localDate(Date.now(), zone), -2)
    fireEvent.input(within(dialog).getByLabelText('Date'), { target: { value: date } })
    fireEvent.input(within(dialog).getByLabelText('Start'), { target: { value: '13:00' } })
    fireEvent.input(within(dialog).getByLabelText('End'), { target: { value: '14:15' } })
    await userEvent.type(within(dialog).getByLabelText('Description'), 'Planning')
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(fn.createEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Planning',
        projectId: null,
        startedAt: new Date(atLocalTime(date, '13:00', zone)),
        stoppedAt: new Date(atLocalTime(date, '14:15', zone)),
      }),
    )
    expect(await screen.findByDisplayValue('Planning')).toBeInTheDocument()
  })

  test("the popover's duration moves the end, and the end moves the duration", async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    fn.createEntry.mockResolvedValue({})

    await userEvent.click(screen.getByRole('button', { name: 'Add entry' }))
    const dialog = await screen.findByRole('dialog')
    const date = addDays(localDate(Date.now(), zone), -2)
    fireEvent.input(within(dialog).getByLabelText('Date'), { target: { value: date } })
    fireEvent.input(within(dialog).getByLabelText('Start'), { target: { value: '13:00' } })
    fireEvent.input(within(dialog).getByLabelText('End'), { target: { value: '14:15' } })
    const duration = within(dialog).getByLabelText('Duration')
    expect(duration).toHaveValue('1:15')

    fireEvent.focus(duration)
    fireEvent.input(duration, { target: { value: '1,5' } })
    expect(within(dialog).getByLabelText('End')).toHaveValue('14:30')
    expect(within(dialog).getByText('1h 30m')).toBeInTheDocument()
    fireEvent.blur(duration)
    expect(duration).toHaveValue('1:30')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(fn.createEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        startedAt: new Date(atLocalTime(date, '13:00', zone)),
        stoppedAt: new Date(atLocalTime(date, '14:30', zone)),
      }),
    )
  })

  test("the running entry's duration moves its start", async () => {
    server.running = {
      ...entry(0, '00:00', '00:01', 'Timer layouts'),
      startedAt: new Date(Date.now() - 5 * 60_000),
      stoppedAt: null,
      project: null,
    }
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    fn.updateEntry.mockResolvedValue({})

    await userEvent.click(await screen.findByRole('button', { name: 'Edit start time' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText('End')).not.toBeInTheDocument()
    fireEvent.input(within(dialog).getByLabelText('Duration'), { target: { value: '2h' } })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    const started = Math.floor((Date.now() - 2 * 3_600_000) / 60_000) * 60_000
    expect(fn.updateEntry).toHaveBeenCalledWith(expect.objectContaining({ id: server.running.id }))
    const sent = fn.updateEntry.mock.calls[0][0].startedAt.getTime()
    expect(Math.abs(sent - started)).toBeLessThanOrEqual(60_000)
  })

  test('Add entry with copies saves them all in one call', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    fn.createEntries.mockResolvedValue([])

    await userEvent.click(screen.getByRole('button', { name: 'Add entry' }))
    const dialog = await screen.findByRole('dialog')
    const date = addDays(localDate(Date.now(), zone), -2)
    fireEvent.input(within(dialog).getByLabelText('Date'), { target: { value: date } })
    fireEvent.input(within(dialog).getByLabelText('Start'), { target: { value: '08:30' } })
    fireEvent.input(within(dialog).getByLabelText('Duration'), { target: { value: '25m' } })
    const next = addDays(date, 1)
    await userEvent.selectOptions(within(dialog).getByLabelText('Repeat'), 'day')
    fireEvent.input(within(dialog).getByLabelText('Until'), { target: { value: next } })
    await within(dialog).findByRole('button', { name: 'Add 2 entries' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 2 entries' }))

    expect(fn.createEntry).not.toHaveBeenCalled()
    expect(fn.createEntries).toHaveBeenCalledWith({
      organizationId,
      description: '',
      ticket: null,
      projectId: null,
      entries: [
        {
          id: expect.any(String),
          startedAt: new Date(atLocalTime(date, '08:30', zone)),
          stoppedAt: new Date(atLocalTime(date, '08:55', zone)),
        },
        {
          id: expect.any(String),
          startedAt: new Date(atLocalTime(next, '08:30', zone)),
          stoppedAt: new Date(atLocalTime(next, '08:55', zone)),
        },
      ],
    })
  })

  test("the popover refuses a duration that doesn't read", async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')

    await userEvent.click(screen.getByRole('button', { name: 'Add entry' }))
    const dialog = await screen.findByRole('dialog')
    const duration = within(dialog).getByLabelText('Duration')
    fireEvent.input(duration, { target: { value: 'soon' } })
    fireEvent.blur(duration)
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Write the duration as 1:30, 1h 30m, 1.5, or 45m.',
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(fn.createEntry).not.toHaveBeenCalled()
  })

  test('picking recent work in the timer fills in its project without starting', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const description = within(timer()).getByPlaceholderText('What are you working on?')

    await userEvent.type(description, 'EXPORT')
    const suggestions = await within(timer()).findByRole('listbox', { name: 'Recent entries' })
    await userEvent.click(
      within(suggestions).getByRole('option', { name: /Invoice export review/ }),
    )

    expect(description).toHaveValue('Invoice export review')
    expect(within(timer()).getByLabelText('Project')).toHaveTextContent('Snowtime')
    expect(within(timer()).queryByRole('listbox')).not.toBeInTheDocument()
    expect(fn.startTimer).not.toHaveBeenCalled()
    await userEvent.type(description, '{Enter}')
    expect(fn.startTimer).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Invoice export review',
        projectId: snowtime.id,
      }),
    )
  })

  test('Add entry picks recent work from the keyboard and starts after today’s last entry', async () => {
    // Noon today in the test zone, so today's 08:00 entry has ended whenever the test runs.
    // Only Date is faked, so user events keep running.
    vi.useFakeTimers({
      toFake: ['Date'],
      now: atLocalTime(localDate(Date.now(), zone), '12:00', zone),
    })
    server.entries = [...server.entries, entry(0, '08:00', '09:15', 'Standup')]
    renderView()
    await screen.findByDisplayValue('Standup')

    await userEvent.click(screen.getByRole('button', { name: 'Add entry' }))
    const popover = await screen.findByRole('dialog', { name: 'Add entry' })
    expect(within(popover).getByLabelText('Start')).toHaveValue('09:15')
    const description = within(popover).getByLabelText('Description')
    expect(description).toHaveFocus()

    await userEvent.type(description, 'inv{ArrowDown}{Enter}')
    expect(description).toHaveValue('Invoice export review')
    expect(within(popover).getByLabelText('Project')).toHaveTextContent('Snowtime')
    expect(popover).toBeInTheDocument()

    // Escape with the list open closes only the list.
    await userEvent.type(description, '{ArrowDown}')
    await userEvent.clear(description)
    expect(within(popover).getByRole('listbox')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(within(popover).queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Add entry' })).toBeInTheDocument()
  })

  describe('recent work from 90 days', () => {
    const DAY = 86_400_000
    const legacy = { ...snowtime, id: newId(), name: 'Legacy', archivedAt: new Date() }
    function usedDaysAgo(days: number, description: string, projectId: string | null) {
      return { description, ticket: null, projectId, lastUsedAt: new Date(Date.now() - days * DAY) }
    }
    beforeEach(() => {
      fn.listProjects.mockResolvedValue([snowtime, legacy])
      server.recentWork = [
        usedDaysAgo(1, 'Invoice export review', snowtime.id),
        usedDaysAgo(40, 'Quarterly review', snowtime.id),
        usedDaysAgo(50, 'Legacy review', legacy.id),
        usedDaysAgo(60, 'Hiring', null),
      ]
    })
    function project() {
      return within(timer()).getByLabelText('Project')
    }
    async function pickProject(name: string) {
      await userEvent.click(project())
      await userEvent.click(await screen.findByRole('option', { name }))
    }

    test("the timer suggests the server's older work after the loaded entries', without archived projects", async () => {
      renderView()
      await screen.findByDisplayValue('Invoice export review')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      const description = within(timer()).getByPlaceholderText('What are you working on?')
      await userEvent.type(description, 'review')
      const suggestions = await within(timer()).findByRole('listbox', { name: 'Recent entries' })
      await waitFor(() =>
        expect(
          within(suggestions)
            .getAllByRole('option')
            .map((o) => o.textContent),
        ).toEqual(['Invoice export reviewSnowtime', 'Quarterly reviewSnowtime']),
      )
    })

    test('a used description typed in full fills its project, and typing on puts the draft back', async () => {
      localStorage.setItem(`snowtime:timer-project:${userId}:${organizationId}`, '')
      server.recentWork = [usedDaysAgo(40, 'Quarterly review', snowtime.id)]
      renderView()
      await screen.findByDisplayValue('Invoice export review')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      const description = within(timer()).getByPlaceholderText('What are you working on?')

      await userEvent.type(description, ' quarterly REVIEW')
      expect(project()).toHaveTextContent('Snowtime')
      await userEvent.type(description, ' notes')
      expect(project()).toHaveTextContent('No project')
      await userEvent.type(description, '{Backspace}'.repeat(6))
      expect(project()).toHaveTextContent('Snowtime')
      await userEvent.type(description, '{Enter}')
      expect(fn.startTimer).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'quarterly REVIEW', projectId: snowtime.id }),
      )
    })

    test("a picked project stays, No project included, and archived projects' work fills nothing", async () => {
      localStorage.setItem(`snowtime:timer-project:${userId}:${organizationId}`, snowtime.id)
      renderView()
      await screen.findByDisplayValue('Invoice export review')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      const description = within(timer()).getByPlaceholderText('What are you working on?')

      await userEvent.type(description, 'Legacy review')
      expect(project()).toHaveTextContent('Snowtime')
      await userEvent.clear(description)
      await userEvent.type(description, 'Hiring')
      expect(project()).toHaveTextContent('No project')

      await userEvent.clear(description)
      expect(project()).toHaveTextContent('Snowtime')

      await pickProject('No project')
      await userEvent.type(description, 'Quarterly review')
      expect(project()).toHaveTextContent('No project')
      await pickProject('Snowtime')
      await userEvent.clear(description)
      await userEvent.type(description, 'Hiring')
      expect(project()).toHaveTextContent('Snowtime')
    })

    test('the running timer saves the project its description filled', async () => {
      server.running = {
        ...entry(0, '00:00', '00:01', 'Draft'),
        stoppedAt: null,
        startedAt: new Date(Date.now() - 60_000),
        projectId: null,
        project: null,
      }
      fn.updateEntry.mockImplementation(async (data) => ({ ...server.running, ...data }))
      renderView()
      const description = await within(timer()).findByDisplayValue('Draft')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      await userEvent.clear(description)
      await userEvent.type(description, 'Quarterly review{Enter}')
      expect(fn.updateEntry).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Quarterly review', projectId: snowtime.id }),
      )
    })

    test('confirming the shown project, No project or a remembered one, counts as a pick', async () => {
      localStorage.setItem(`snowtime:timer-project:${userId}:${organizationId}`, '')
      renderView()
      await screen.findByDisplayValue('Invoice export review')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      const description = within(timer()).getByPlaceholderText('What are you working on?')

      await pickProject('No project')
      await userEvent.type(description, 'Quarterly review{Enter}')
      expect(fn.startTimer).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Quarterly review', projectId: null }),
      )
    })

    test('confirming a remembered project keeps it', async () => {
      localStorage.setItem(`snowtime:timer-project:${userId}:${organizationId}`, snowtime.id)
      renderView()
      await screen.findByDisplayValue('Invoice export review')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      const description = within(timer()).getByPlaceholderText('What are you working on?')

      await pickProject('Snowtime')
      await userEvent.type(description, 'Hiring{Enter}')
      expect(fn.startTimer).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Hiring', projectId: snowtime.id }),
      )
    })

    test('loaded entries past 90 days are neither suggested nor fill, after Show earlier', async () => {
      localStorage.setItem(`snowtime:timer-project:${userId}:${organizationId}`, '')
      server.entries = [...server.entries, entry(100, '09:00', '10:00', 'Ancient audit')]
      renderView()
      await screen.findByDisplayValue('Ancient audit')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      const description = within(timer()).getByPlaceholderText('What are you working on?')

      await userEvent.type(description, 'Ancient')
      expect(within(timer()).queryByRole('listbox')).not.toBeInTheDocument()
      await userEvent.type(description, ' audit')
      expect(project()).toHaveTextContent('No project')
    })

    test('a kept Add entry draft keeps the project the fill replaced', async () => {
      renderView()
      await screen.findByDisplayValue('Invoice export review')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      const add = screen.getByRole('button', { name: 'Add entry' })
      await userEvent.click(add)
      let popover = await screen.findByRole('dialog', { name: 'Add entry' })
      await userEvent.type(within(popover).getByLabelText('Description'), 'Quarterly review')
      expect(within(popover).getByLabelText('Project')).toHaveTextContent('Snowtime')
      await userEvent.keyboard('{Escape}')
      if (screen.queryByRole('dialog')) await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

      await userEvent.click(add)
      popover = await screen.findByRole('dialog', { name: 'Add entry' })
      const description = within(popover).getByLabelText('Description')
      expect(description).toHaveValue('Quarterly review')
      expect(within(popover).getByLabelText('Project')).toHaveTextContent('Snowtime')
      await userEvent.type(description, ' notes')
      expect(within(popover).getByLabelText('Project')).toHaveTextContent('No project')
    })

    test('Add entry counts confirming No project as a pick', async () => {
      renderView()
      await screen.findByDisplayValue('Invoice export review')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      await userEvent.click(screen.getByRole('button', { name: 'Add entry' }))
      const popover = await screen.findByRole('dialog', { name: 'Add entry' })
      await userEvent.click(within(popover).getByLabelText('Project'))
      await userEvent.click(await screen.findByRole('option', { name: 'No project' }))
      await userEvent.type(within(popover).getByLabelText('Description'), 'Quarterly review')
      expect(within(popover).getByLabelText('Project')).toHaveTextContent('No project')
    })

    test('Add entry fills the project unless one was picked in the popover', async () => {
      renderView()
      await screen.findByDisplayValue('Invoice export review')
      await waitFor(() => expect(fn.listRecentWork).toHaveBeenCalled())
      await userEvent.click(screen.getByRole('button', { name: 'Add entry' }))
      const popover = await screen.findByRole('dialog', { name: 'Add entry' })
      const description = within(popover).getByLabelText('Description')
      const projectField = within(popover).getByLabelText('Project')

      await userEvent.type(description, 'Quarterly review')
      expect(projectField).toHaveTextContent('Snowtime')

      await userEvent.click(projectField)
      await userEvent.click(await screen.findByRole('option', { name: 'No project' }))
      await userEvent.clear(description)
      await userEvent.type(description, 'Quarterly review')
      expect(projectField).toHaveTextContent('No project')
    })
  })

  test('Add entry keeps a dismissed draft and clears it on Cancel', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const add = screen.getByRole('button', { name: 'Add entry' })

    await userEvent.click(add)
    let popover = await screen.findByRole('dialog', { name: 'Add entry' })
    await userEvent.type(within(popover).getByLabelText('Description'), 'Draft')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(add).toHaveFocus()

    await userEvent.click(add)
    popover = await screen.findByRole('dialog', { name: 'Add entry' })
    expect(within(popover).getByLabelText('Description')).toHaveValue('Draft')
    await userEvent.click(within(popover).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await userEvent.click(add)
    popover = await screen.findByRole('dialog', { name: 'Add entry' })
    expect(within(popover).getByLabelText('Description')).toHaveValue('')
    // A second click on the button closes the popover.
    await userEvent.click(add)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  test('saves a layout from the View popover and shows it at once', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const saved = deferred<unknown>()
    fn.updateSettings.mockReturnValue(saved.promise)

    const view = await openView()
    expect(within(view).getByRole('link', { name: 'All settings' })).toHaveAttribute(
      'href',
      '/$org/settings#preferences',
    )
    await userEvent.click(within(view).getByRole('button', { name: 'Table' }))
    expect(fn.updateSettings).toHaveBeenCalledWith({ timerLayout: 'table' })

    // The table, with its day subtotal row, before the server answers.
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('rowheader', { name: 'Yesterday' })).toBeInTheDocument()
    expect(within(table).getByText('1:30')).toBeInTheDocument()
    server.settings.timerLayout = 'table'
    saved.resolve(server.settings)
    await waitFor(() => expect(fn.getAppSession).toHaveBeenCalledTimes(2))
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  test('rolls back a failed layout change and says why', async () => {
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    fn.updateSettings.mockRejectedValue(new AppError('NOT_FOUND', 'settings_not_found'))

    await userEvent.click(within(await openView()).getByRole('button', { name: 'Focus' }))
    expect(await screen.findByText('Load the settings first.')).toBeInTheDocument()
    expect(screen.queryByText('Continue recent')).not.toBeInTheDocument()
  })

  test('the summary counts the running timer up to now, and hides from the popover', async () => {
    // Thursday 24 September 2026, 15:00 in Tallinn; only Date is faked, so the view's
    // interval and user events keep running.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-09-24T12:00:00Z') })
    server.settings.showSummary = true
    server.entries = [
      entry(0, '09:00', '10:30', 'Invoice export review'),
      entry(3, '09:00', '11:00', 'Report time zone boundaries'), // Monday
      entry(4, '09:00', '12:00', 'Last week'),
    ]
    server.running = {
      ...entry(0, '14:15', '14:16', 'Timer layouts'),
      projectId: null,
      stoppedAt: null,
      project: null,
    }
    fn.updateSettings.mockImplementation(async (input: UpdateSettingsInput) => {
      Object.assign(server.settings, input)
      return server.settings
    })
    renderView()

    const summary = await screen.findByRole('complementary', { name: 'Summary' })
    expect(within(summary).getByText('Today').nextSibling).toHaveTextContent('2:15')
    expect(within(summary).getByText('This week').nextSibling).toHaveTextContent('4:15')
    expect(within(summary).getByText('Snowtime')).toBeInTheDocument()
    expect(within(summary).getByText('No project')).toBeInTheDocument()

    await userEvent.click(within(await openView()).getByRole('switch', { name: 'Show summary' }))
    expect(fn.updateSettings).toHaveBeenCalledWith({ showSummary: false })
    expect(screen.queryByRole('complementary', { name: 'Summary' })).not.toBeInTheDocument()
  })

  test('moves on to the next day at midnight while no timer runs', async () => {
    // 23:59 on Thursday 24 September 2026 in Tallinn. The clock runs, so the view's midnight
    // timeout fires when the test advances it.
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      shouldAdvanceTime: true,
      now: Date.parse('2026-09-24T20:59:00Z'),
    })
    server.settings.showSummary = true
    server.entries = [entry(0, '09:00', '10:30', 'Invoice export review')]
    fn.listEntries.mockImplementation(async (data: { from: Date; to: Date }) =>
      server.entries
        .filter((e) => e.startedAt < data.to && (!e.stoppedAt || e.stoppedAt > data.from))
        .map((e) => ({ ...e })),
    )
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument()
    const summary = screen.getByRole('complementary', { name: 'Summary' })
    expect(within(summary).getByText('Today').nextSibling).toHaveTextContent('1:30')

    // Logged on another device just after midnight.
    server.entries.push({
      ...entry(0, '09:00', '10:00', 'After midnight'),
      startedAt: new Date('2026-09-24T21:00:00Z'),
      stoppedAt: new Date('2026-09-24T21:00:20Z'),
    })
    await vi.advanceTimersByTimeAsync(90_000)

    expect(await screen.findByDisplayValue('After midnight')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument()
    expect(within(summary).getByText('Today').nextSibling).toHaveTextContent('0:00')
  })

  test('the View popover turns compact rows on', async () => {
    fn.updateSettings.mockImplementation(async (input: UpdateSettingsInput) => {
      Object.assign(server.settings, input)
      return server.settings
    })
    renderView()
    await screen.findByDisplayValue('Invoice export review')

    const toggle = within(await openView()).getByRole('switch', { name: 'Compact rows' })
    expect(toggle).not.toBeChecked()
    await userEvent.click(toggle)
    expect(fn.updateSettings).toHaveBeenCalledWith({ compactRows: true })
    expect(toggle).toBeChecked()
  })

  test('Focus continues recent work from a chip', async () => {
    server.settings.timerLayout = 'focus'
    server.entries = [
      entry(0, '09:00', '10:00', 'Invoice export review'),
      entry(1, '09:00', '10:00', 'Invoice export review'),
      entry(1, '11:00', '12:00', ''),
    ]
    fn.startTimer.mockReturnValue(new Promise(() => {}))
    renderView()

    const recent = await screen.findByRole('region', { name: 'Continue recent' })
    const chips = within(recent).getAllByRole('button')
    expect(chips).toHaveLength(1)
    await userEvent.click(chips[0])
    expect(fn.startTimer).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Invoice export review',
        projectId: snowtime.id,
      }),
    )
    expect(await within(timer()).findByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })

  test('offers earlier entries while there are any, then says it has shown everything', async () => {
    const old = entry(20, '09:00', '10:00', 'Kickoff')
    server.entries = [entry(1, '09:00', '10:30', 'Invoice export review'), old]
    // The first range holds only the recent entry.
    fn.listEntries.mockImplementation(async (data: { from: Date }) =>
      server.entries.filter((e) => e.startedAt >= data.from),
    )
    renderView()
    await screen.findByDisplayValue('Invoice export review')

    await userEvent.click(await screen.findByRole('button', { name: 'Show earlier entries' }))
    expect(await screen.findByDisplayValue('Kickoff')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show earlier entries' })).not.toBeInTheDocument()
    expect(screen.getByText(/^That's everything since .+: 2:30 in total\.$/)).toBeInTheDocument()
  })

  test('keeps the shown days when earlier ones fail to load, says why, and tries again', async () => {
    server.entries = [
      entry(1, '09:00', '10:30', 'Invoice export review'),
      entry(20, '09:00', '10:00', 'Kickoff'),
    ]
    fn.listEntries.mockImplementation(async (data: { from: Date }) =>
      server.entries.filter((e) => e.startedAt >= data.from),
    )
    renderView()
    await screen.findByDisplayValue('Invoice export review')

    fn.listEntries.mockRejectedValueOnce(new Error('offline'))
    await userEvent.click(await screen.findByRole('button', { name: 'Show earlier entries' }))
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Invoice export review')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Show earlier entries' }))
    expect(await screen.findByDisplayValue('Kickoff')).toBeInTheDocument()
    expect(screen.queryByText('Something went wrong. Try again.')).not.toBeInTheDocument()
  })
})

describe('ticket keys', () => {
  test.each([false, true])(
    'typing after adding an issue to an empty timer keeps it (running: %s)',
    async (running) => {
      server.entries[0].ticket = 'NBW-412'
      if (running) {
        server.running = { ...entry(0, '09:00', '09:01', ''), stoppedAt: null, project: null }
        fn.updateEntry.mockImplementation(async (patch: Partial<Entry>) => {
          Object.assign(server.running!, patch)
        })
      }
      renderView()
      await screen.findByDisplayValue('Invoice export review')
      const input = within(timer()).getByPlaceholderText('What are you working on?')
      await userEvent.click(within(timer()).getByRole('button', { name: 'Add issue' }))
      const picker = await screen.findByRole('dialog', { name: 'Add issue' })
      await userEvent.click(within(picker).getByRole('button', { name: 'NBW-412' }))
      await waitFor(() => expect(input).toHaveFocus())
      expect(within(timer()).queryByRole('listbox')).not.toBeInTheDocument()
      await userEvent.type(input, 'New description')
      expect(within(timer()).getByText('NBW-412')).toBeInTheDocument()
      await userEvent.tab()
      expect(within(timer()).getByText('NBW-412')).toBeInTheDocument()
      expect(input).toHaveValue('New description')
      expect(
        fn.updateEntry.mock.calls.some(([patch]) => patch.description === 'New description'),
      ).toBe(running)
    },
  )

  test('the issue picker keeps the timer description and project, and hides Add issue after picking', async () => {
    server.entries[0].ticket = 'NBW-412'
    fn.startTimer.mockReturnValue(new Promise(() => {}))
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const input = within(timer()).getByPlaceholderText('What are you working on?')
    await userEvent.type(input, 'My work')
    await userEvent.click(within(timer()).getAllByRole('button', { name: 'Add issue' })[0])
    const picker = await screen.findByRole('dialog', { name: 'Add issue' })
    await userEvent.click(within(picker).getByRole('button', { name: 'NBW-412' }))
    expect(input).toHaveValue('My work')
    expect(within(timer()).queryByRole('button', { name: 'Add issue' })).not.toBeInTheDocument()
    expect(fn.startTimer).not.toHaveBeenCalled()
    await userEvent.type(input, '{Enter}')
    expect(fn.startTimer).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'My work', projectId: null, ticket: 'NBW-412' }),
    )
    await userEvent.click(
      within(timer()).getByRole('button', { name: 'Turn NBW-412 back into text' }),
    )
    expect(within(timer()).getAllByRole('button', { name: 'Add issue' }).length).toBeGreaterThan(0)
  })

  test('an empty Ticket cell saves only the selected issue and rolls back a failed save', async () => {
    server.settings.wideTimer = true
    fn.updateEntry.mockRejectedValue(new Error('offline'))
    renderView()
    const description = await screen.findByDisplayValue('Invoice export review')
    const row = description.closest('li')!
    await userEvent.click(within(row).getByRole('button', { name: 'Add issue' }))
    const picker = await screen.findByRole('dialog', { name: 'Add issue' })
    const key = within(picker).getByLabelText('Issue key or URL')
    await userEvent.type(key, 'invalid{Enter}')
    expect(within(picker).getByRole('alert')).toBeInTheDocument()
    expect(fn.updateEntry).not.toHaveBeenCalled()
    await userEvent.clear(key)
    await userEvent.type(key, 'https://acme.atlassian.net/browse/nbw-9{Enter}')
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith({
        organizationId,
        id: server.entries[0].id,
        ticket: 'NBW-9',
      }),
    )
    expect(await within(row).findByRole('alert')).toHaveTextContent('undone')
    expect(within(row).getByRole('button', { name: 'Add issue' })).toBeInTheDocument()
    expect(description).toHaveValue('Invoice export review')
  })

  test('picking an issue for an empty Ticket cell moves focus to its chip', async () => {
    server.settings.wideTimer = true
    server.entries.push({ ...entry(2, '11:00', '12:00', 'Planning'), ticket: 'NBW-412' })
    saveOnServer()
    renderView()
    const description = await screen.findByDisplayValue('Invoice export review')
    const row = description.closest('li')!
    await userEvent.click(within(row).getByRole('button', { name: 'Add issue' }))
    const picker = await screen.findByRole('dialog', { name: 'Add issue' })
    await userEvent.click(within(picker).getByRole('button', { name: 'NBW-412' }))
    // Without issue links the chip has no link, so its × takes focus.
    await waitFor(() =>
      expect(document.activeElement).toHaveAccessibleName('Turn NBW-412 back into text'),
    )
    expect(row).toContainElement(document.activeElement as HTMLElement)
  })

  test('the suggestions offer adding an issue without replacing the description', async () => {
    server.entries[0].ticket = 'NBW-412'
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    const input = within(timer()).getByPlaceholderText('What are you working on?')
    await userEvent.type(input, 'Inv')
    await userEvent.click(
      await within(timer()).findByRole('button', {
        name: 'Add an issue without replacing the description',
      }),
    )
    const picker = await screen.findByRole('dialog', { name: 'Add issue' })
    await userEvent.click(within(picker).getByRole('button', { name: 'NBW-412' }))
    expect(input).toHaveValue('Inv')
    expect(within(timer()).getByText('NBW-412')).toBeInTheDocument()
  })

  test('the Add entry issue picker stays inside the editor and preserves its draft', async () => {
    server.entries[0].ticket = 'NBW-412'
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    await userEvent.click(screen.getByRole('button', { name: 'Add entry' }))
    const editor = await screen.findByRole('dialog', { name: 'Add entry' })
    const input = within(editor).getByLabelText('Description')
    await userEvent.type(input, 'Separate description')
    await userEvent.click(within(editor).getByRole('button', { name: 'Add issue' }))
    const picker = await screen.findByRole('dialog', { name: 'Add issue' })
    await userEvent.click(within(picker).getByRole('button', { name: 'NBW-412' }))
    expect(editor).toBeInTheDocument()
    expect(input).toHaveValue('Separate description')
    expect(within(editor).getByText('NBW-412')).toBeInTheDocument()
    await waitFor(() => expect(input).toHaveFocus())
    expect(within(editor).queryByRole('listbox')).not.toBeInTheDocument()
    expect(within(editor).queryByRole('button', { name: 'Add issue' })).not.toBeInTheDocument()
    expect(fn.createEntry).not.toHaveBeenCalled()
  })

  function saveOnServer() {
    fn.updateEntry.mockImplementation(async (data: Partial<Entry> & { id: string }) => {
      Object.assign(
        server.entries.find((e) => e.id === data.id)!,
        data,
      )
    })
  }

  test('a key typed at the start of the timer becomes the ticket when it starts', async () => {
    fn.startTimer.mockReturnValue(new Promise(() => {}))
    renderView()
    await screen.findByDisplayValue('Invoice export review')

    const input = within(timer()).getByPlaceholderText('What are you working on?')
    await userEvent.type(input, '[[NBW-412] Fix the login{Enter}')
    expect(fn.startTimer).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Fix the login', ticket: 'NBW-412' }),
    )
    expect(input).toHaveValue('Fix the login')
    expect(within(timer()).getByText('NBW-412')).toBeInTheDocument()
  })

  test('a key found in a row becomes its chip; × turns it back into text for good', async () => {
    saveOnServer()
    renderView()
    const input = await screen.findByDisplayValue('Invoice export review')
    const { id } = server.entries[0]

    await userEvent.clear(input)
    await userEvent.type(input, 'Q3-2026 planning{Enter}')
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith({
        organizationId,
        id,
        description: 'planning',
        ticket: 'Q3-2026',
      }),
    )
    const remove = await screen.findByRole('button', { name: 'Turn Q3-2026 back into text' })
    await userEvent.click(remove)
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenLastCalledWith({
        organizationId,
        id,
        description: 'Q3-2026 planning',
        ticket: null,
      }),
    )
    expect(input).toHaveValue('Q3-2026 planning')
    expect(input).toHaveFocus()

    // Saved in the text, the key isn't found again.
    await userEvent.type(input, ' review{Enter}')
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenLastCalledWith({
        organizationId,
        id,
        description: 'Q3-2026 planning review',
      }),
    )
    expect(screen.queryByRole('button', { name: /back into text/ })).not.toBeInTheDocument()
  })

  test('a key later in the text stays and becomes the ticket only without one', async () => {
    saveOnServer()
    server.entries[0].ticket = 'NBW-1'
    renderView()
    const input = await screen.findByDisplayValue('Invoice export review')

    await userEvent.type(input, ' with CP-91{Enter}')
    await waitFor(() =>
      expect(fn.updateEntry).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Invoice export review with CP-91' }),
      ),
    )
    expect(fn.updateEntry.mock.calls[0][0]).not.toHaveProperty('ticket')
  })

  test('chips link through Issue links, in a new tab', async () => {
    server.issueLinks = 'https://acme.atlassian.net/browse/{key}'
    server.entries[0].ticket = 'NBW-412'
    renderView()

    const link = await screen.findByRole('link', { name: 'NBW-412' })
    expect(link).toHaveAttribute('href', 'https://acme.atlassian.net/browse/NBW-412')
    expect(link).toHaveAttribute('target', '_blank')
  })

  test('Continue and recent work carry the ticket', async () => {
    server.settings.timerLayout = 'focus'
    server.entries[0].ticket = 'NBW-412'
    fn.startTimer.mockReturnValue(new Promise(() => {}))
    renderView()

    const recent = await screen.findByRole('region', { name: 'Continue recent' })
    await userEvent.click(
      within(recent).getByRole('button', { name: 'Continue NBW-412 Invoice export review' }),
    )
    expect(fn.startTimer).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Invoice export review', ticket: 'NBW-412' }),
    )
  })

  test('picking recent work in the timer brings its ticket, found by its key', async () => {
    server.entries[0].ticket = 'NBW-412'
    renderView()
    await screen.findByDisplayValue('Invoice export review')

    const input = within(timer()).getByPlaceholderText('What are you working on?')
    await userEvent.type(input, 'nbw-4')
    await userEvent.click(await screen.findByRole('option', { name: /Invoice export review/ }))
    expect(input).toHaveValue('Invoice export review')
    expect(within(timer()).getByText('NBW-412')).toBeInTheDocument()
  })

  test('Add entry finds the ticket on Save, and a pasted link becomes its key', async () => {
    fn.createEntry.mockReturnValue(new Promise(() => {}))
    renderView()
    await screen.findByDisplayValue('Invoice export review')

    await userEvent.click(screen.getByRole('button', { name: 'Add entry' }))
    const dialog = await screen.findByRole('dialog')
    const date = addDays(localDate(Date.now(), zone), -2)
    fireEvent.input(within(dialog).getByLabelText('Date'), { target: { value: date } })
    fireEvent.input(within(dialog).getByLabelText('Start'), { target: { value: '13:00' } })
    fireEvent.input(within(dialog).getByLabelText('End'), { target: { value: '14:15' } })
    await userEvent.type(
      within(dialog).getByLabelText('Description'),
      'https://acme.atlassian.net/browse/NBW-9 review',
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(fn.createEntry).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'review', ticket: 'NBW-9' }),
    )
  })

  test('Wide page gives the table a Ticket column', async () => {
    fn.updateSettings.mockImplementation(async (input: UpdateSettingsInput) => {
      Object.assign(server.settings, input)
      return server.settings
    })
    server.settings.timerLayout = 'table'
    renderView()
    await screen.findByDisplayValue('Invoice export review')
    expect(screen.queryByRole('columnheader', { name: 'Ticket' })).not.toBeInTheDocument()

    await userEvent.click(within(await openView()).getByRole('switch', { name: /Wide page/ }))
    expect(fn.updateSettings).toHaveBeenCalledWith({ wideTimer: true })
    expect(await screen.findByRole('columnheader', { name: 'Ticket' })).toBeInTheDocument()
  })

  test('Compact buttons leaves the header icons, still named', async () => {
    fn.updateSettings.mockImplementation(async (input: UpdateSettingsInput) => {
      Object.assign(server.settings, input)
      return server.settings
    })
    renderView()
    const add = await screen.findByRole('button', { name: 'Add entry' })
    expect(add).toHaveTextContent('Add entry')

    await userEvent.click(within(await openView()).getByRole('switch', { name: 'Compact buttons' }))
    expect(fn.updateSettings).toHaveBeenCalledWith({ compactButtons: true })
    await waitFor(() => expect(add).not.toHaveTextContent('Add entry'))
    expect(screen.getByRole('button', { name: 'List' })).not.toHaveTextContent('List')
    expect(screen.getByRole('button', { name: 'Calendar' })).toBeInTheDocument()
  })
})

describe('meetings in the list', () => {
  const sourceId = newId()
  const connectionId = newId()
  // The server's calendar: its events, the keys of entries the user deleted, and the keys the
  // user hid.
  let events: CalendarEvent[]
  let deletedKeys: string[]
  let hiddenKeys: string[]

  function meeting(
    title: string,
    startedAt: number,
    stoppedAt: number,
    seriesKey: string | null = null,
  ): CalendarEvent {
    return {
      key: `google:anna@snowhound.eu:${title.replaceAll(' ', '-')}-${startedAt}`,
      seriesKey,
      sourceId,
      title,
      startedAt: new Date(startedAt),
      stoppedAt: new Date(stoppedAt),
      allDay: false,
      free: false,
      response: 'accepted',
      kind: 'event',
      guests: true,
    }
  }

  // Yesterday at the times, in the test zone.
  function yesterday(time: string) {
    return atLocalTime(addDays(localDate(Date.now(), zone), -1), time, zone)
  }

  function row(title: string) {
    return screen.findByRole('button', { name: new RegExp(`^Meeting, not logged: ${title}`) })
  }

  beforeEach(() => {
    events = []
    deletedKeys = []
    hiddenKeys = []
    fn.getCalendars.mockResolvedValue({
      available: true,
      connections: [
        {
          id: connectionId,
          provider: 'google',
          accountEmail: 'anna@snowhound.eu',
          status: 'connected',
          connectedAt: new Date(),
          sources: [{ id: sourceId, name: 'Anna', color: null, primary: true, shown: true }],
        },
      ],
    })
    fn.listCalendarEvents.mockImplementation(async () => ({
      events: events.map((e) => ({ ...e })),
      logs: [
        ...server.entries.flatMap((e) =>
          e.calendarEvent
            ? [{ calendarEvent: e.calendarEvent, entryId: e.id, organizationId, deleted: false }]
            : [],
        ),
        ...deletedKeys.map((key) => ({
          calendarEvent: key,
          entryId: newId(),
          organizationId,
          deleted: true,
        })),
      ],
      hidden: hiddenKeys.filter((k) => events.some((e) => e.key === k || e.seriesKey === k)),
      connections: [{ id: connectionId, status: 'connected' }],
    }))
    fn.hideCalendarEvent.mockImplementation(async ({ key }) => {
      if (!hiddenKeys.includes(key)) hiddenKeys.push(key)
      return { key, hidden: true }
    })
    fn.showCalendarEvent.mockImplementation(async ({ key }) => {
      hiddenKeys = hiddenKeys.filter((k) => k !== key)
      return { key, hidden: false }
    })
    fn.createEntries.mockImplementation(async ({ entries, ...work }) => {
      const created = entries.map((each: Partial<Entry>) => ({
        organizationId,
        userId,
        ticket: null,
        projectId: null,
        calendarEvent: null,
        ...work,
        ...each,
      }))
      server.entries.push(...created)
      return created
    })
    function remove(ids: string[]) {
      for (const e of server.entries) {
        if (ids.includes(e.id) && e.calendarEvent) deletedKeys.push(e.calendarEvent)
      }
      server.entries = server.entries.filter((e) => !ids.includes(e.id))
    }
    fn.deleteEntries.mockImplementation(async ({ ids }) => {
      remove(ids)
      return { ids }
    })
    fn.deleteEntry.mockImplementation(async ({ id }) => remove([id]))
  })

  test("Log takes the project of the title's latest entry, and the row's Undo brings the meeting back", async () => {
    const standup = meeting('Invoice export review', yesterday('13:00'), yesterday('13:30'))
    events = [standup]
    renderView()
    await row('Invoice export review')

    await userEvent.click(screen.getByRole('button', { name: 'Log Invoice export review' }))
    expect(fn.createEntries).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: [
          expect.objectContaining({
            description: 'Invoice export review',
            projectId: snowtime.id,
            calendarEvent: standup.key,
            startedAt: standup.startedAt,
            stoppedAt: standup.stoppedAt,
          }),
        ],
      }),
    )
    const [{ id }] = fn.createEntries.mock.calls[0][0].entries

    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(fn.deleteEntries).toHaveBeenCalledWith({ organizationId, ids: [id] })
    // The deleted entry frees the meeting, which shows again to log anew.
    expect(await row('Invoice export review')).toBeInTheDocument()
  })

  test('a meeting under way logs until now from its row', async () => {
    const now = Date.now()
    const review = meeting('Design review', now - 10 * 60_000, now + 20 * 60_000)
    events = [review]
    renderView()
    await row('Design review')

    await userEvent.click(screen.getByRole('button', { name: 'Log until now' }))
    const [logged] = fn.createEntries.mock.calls[0][0].entries
    expect(logged.startedAt).toEqual(review.startedAt)
    expect(logged.stoppedAt.getTime()).toBeGreaterThanOrEqual(now)
    expect(logged.stoppedAt.getTime()).toBeLessThan(review.stoppedAt.getTime())
  })

  test("deleting a logged meeting's entry shows the meeting again", async () => {
    const sync = meeting('Weekly sync', yesterday('15:00'), yesterday('15:30'))
    events = [sync]
    server.entries.push({
      ...entry(1, '15:00', '15:30', 'Weekly sync'),
      calendarEvent: sync.key,
    })
    renderView()
    await screen.findByDisplayValue('Weekly sync')
    expect(screen.queryByRole('button', { name: /^Meeting, not logged/ })).toBeNull()

    await clickInRow('Actions for Weekly sync')
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    expect(await row('Weekly sync')).toBeInTheDocument()
  })

  test('Hide on a row hides that meeting; the row keeps its place with Undo, which shows it again', async () => {
    const review = meeting('Design review', yesterday('13:00'), yesterday('13:30'))
    events = [review]
    renderView()
    await row('Design review')

    await userEvent.click(screen.getByRole('button', { name: 'Hide “Design review”' }))
    expect(fn.hideCalendarEvent).toHaveBeenCalledWith({ key: review.key })
    expect(await screen.findByText('Hid “Design review”.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Meeting, not logged/ })).toBeNull()
    // A one-off has no series to offer.
    expect(screen.queryByRole('button', { name: 'Hide every meeting in the series' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus())

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(fn.showCalendarEvent).toHaveBeenCalledWith({ key: review.key })
    expect(await row('Design review')).toBeInTheDocument()
    expect(screen.queryByText('Hid “Design review”.')).toBeNull()
  })

  test('Undo while Hide is still on its way shows the meeting again once both land', async () => {
    const review = meeting('Design review', yesterday('13:00'), yesterday('13:30'))
    events = [review]
    // The server writes Hide only when its answer is let go, as a slow request would.
    const hideLands = deferred<void>()
    fn.hideCalendarEvent.mockImplementation(async ({ key }) => {
      await hideLands.promise
      if (!hiddenKeys.includes(key)) hiddenKeys.push(key)
      return { key, hidden: true }
    })
    renderView()
    await row('Design review')

    await userEvent.click(screen.getByRole('button', { name: 'Hide “Design review”' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    // Show again waits for Hide, so it can't reach the server first and remove nothing.
    expect(fn.showCalendarEvent).not.toHaveBeenCalled()
    const reads = fn.listCalendarEvents.mock.calls.length
    hideLands.resolve()
    await waitFor(() => expect(fn.showCalendarEvent).toHaveBeenCalledWith({ key: review.key }))
    expect(hiddenKeys).toEqual([])
    // Read again after both writes, the meeting shows.
    await waitFor(() => expect(fn.listCalendarEvents.mock.calls.length).toBeGreaterThan(reads + 1))
    expect(await row('Design review')).toBeInTheDocument()
  })

  test("a series meeting's row offers to hide every meeting in the series", async () => {
    const series = 'google:anna@snowhound.eu:standup'
    const monday = meeting('Standup', yesterday('09:00'), yesterday('09:15'), series)
    const tuesday = meeting('Standup', yesterday('11:00'), yesterday('11:15'), series)
    events = [monday, tuesday]
    renderView()
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Hide “Standup”' })).toHaveLength(2),
    )

    await userEvent.click(screen.getAllByRole('button', { name: 'Hide “Standup”' })[0])
    expect(fn.hideCalendarEvent).toHaveBeenCalledWith({ key: tuesday.key })
    expect(await screen.findByText('Hid “Standup”.')).toBeInTheDocument()
    // The other meeting of the series still shows.
    expect(screen.getAllByRole('button', { name: /^Meeting, not logged: Standup/ })).toHaveLength(1)

    await userEvent.click(screen.getByRole('button', { name: 'Hide every meeting in the series' }))
    expect(fn.hideCalendarEvent).toHaveBeenLastCalledWith({ key: series })
    expect(await screen.findByText('Hid every meeting in “Standup”.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Meeting, not logged/ })).toBeNull()

    // Undo takes back the series; the meeting hidden first stays hidden.
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(fn.showCalendarEvent).toHaveBeenCalledWith({ key: series })
    expect(await row('Standup')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Meeting, not logged: Standup/ })).toHaveLength(1)
  })

  test('the popover hides a series meeting by itself or with its series, with Undo in the status line', async () => {
    server.settings = { ...defaultSettings(), timerView: 'calendar' }
    const today = localDate(Date.now(), zone)
    const series = 'google:anna@snowhound.eu:lunch'
    const lunch = meeting(
      'Lunch',
      atLocalTime(today, '12:00', zone),
      atLocalTime(today, '12:30', zone),
      series,
    )
    const townHall = meeting(
      'Town hall',
      atLocalTime(today, '15:00', zone),
      atLocalTime(today, '16:00', zone),
    )
    events = [lunch, townHall]
    renderView()
    function status() {
      return screen.getAllByRole('status').at(-1)!
    }

    await userEvent.click(
      await screen.findByRole('button', { name: /^Meeting, not logged: Town hall/ }),
    )
    const popover = await screen.findByRole('dialog', { name: 'Town hall' })
    await userEvent.click(within(popover).getByRole('button', { name: 'Hide this meeting' }))
    expect(fn.hideCalendarEvent).toHaveBeenCalledWith({ key: townHall.key })
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Meeting, not logged: Town hall/ })).toBeNull(),
    )
    expect(status()).toHaveTextContent(/^Hid “Town hall” on /)
    await waitFor(() =>
      expect(within(status()).getByRole('button', { name: 'Undo' })).toHaveFocus(),
    )
    await userEvent.click(within(status()).getByRole('button', { name: 'Undo' }))
    expect(fn.showCalendarEvent).toHaveBeenCalledWith({ key: townHall.key })
    expect(
      await screen.findByRole('button', { name: /^Meeting, not logged: Town hall/ }),
    ).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /^Meeting, not logged: Lunch/ }))
    const lunchPopover = await screen.findByRole('dialog', { name: 'Lunch' })
    await userEvent.click(within(lunchPopover).getByRole('button', { name: 'Hide…' }))
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Every meeting in the series' }),
    )
    expect(fn.hideCalendarEvent).toHaveBeenLastCalledWith({ key: series })
    await waitFor(() =>
      expect(status()).toHaveTextContent('Hid every meeting in “Lunch”, those to come too.'),
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Meeting, not logged: Lunch/ })).toBeNull(),
    )
  })
  // Today at the time, in the test zone.
  function todayAt(time: string) {
    return atLocalTime(localDate(Date.now(), zone), time, zone)
  }

  function saveSettings() {
    fn.updateSettings.mockImplementation(async (input: UpdateSettingsInput) => {
      Object.assign(server.settings, input)
      return { ...server.settings }
    })
  }

  test('in the list, View settings counts what the week leaves out, and its event switches save at once', async () => {
    saveSettings()
    const block = { ...meeting('Deep work', todayAt('00:10'), todayAt('00:40')), guests: false }
    const declined: CalendarEvent = {
      ...meeting('Vendor call', todayAt('00:20'), todayAt('00:30')),
      response: 'declined',
    }
    const hidden = meeting('Town hall', todayAt('00:30'), todayAt('00:45'))
    const away: CalendarEvent = {
      ...meeting('Dentist', todayAt('00:00'), todayAt('00:50')),
      kind: 'out_of_office',
      guests: false,
    }
    events = [meeting('Standup', todayAt('00:05'), todayAt('00:15')), block, declined, hidden, away]
    hiddenKeys = [hidden.key]
    renderView()

    // Declined and hidden events are off by default.
    const button = await screen.findByRole('button', {
      name: 'View settings, 2 events not shown',
    })
    expect(button).toHaveTextContent('2')
    // The list's header has no Events button; the calendar's toolbar has it.
    expect(screen.queryByRole('button', { name: /^Events/ })).toBeNull()
    const popover = await openView()
    expect(within(popover).getByRole('switch', { name: /^Tasks/ })).not.toBeChecked()
    expect(within(popover).getByText('Calendar events')).toHaveTextContent(
      'Calendar events · 2 not shown',
    )
    expect(
      within(popover).getByText(
        'This week you hid 1 meeting. Turn this on to view them dimmed and unhide them.',
      ),
    ).toBeInTheDocument()

    // Out of office frames the day, so the guests switch keeps it.
    await userEvent.click(within(popover).getByRole('switch', { name: /Events without guests/ }))
    expect(fn.updateSettings).toHaveBeenCalledWith({ showEventsWithoutGuests: false })
    expect(
      await screen.findByRole('button', { name: 'View settings, 3 events not shown' }),
    ).toBeInTheDocument()

    await userEvent.click(within(popover).getByRole('switch', { name: 'Declined events' }))
    expect(fn.updateSettings).toHaveBeenCalledWith({ showDeclinedEvents: true })
    expect(
      await screen.findByRole('button', { name: 'View settings, 2 events not shown' }),
    ).toBeInTheDocument()

    // Off, it leaves out every event, and the other switches wait for it.
    await userEvent.click(within(popover).getByRole('switch', { name: 'Show calendar events' }))
    expect(fn.updateSettings).toHaveBeenCalledWith({ showCalendarEvents: false })
    expect(
      await screen.findByRole('button', { name: 'View settings, 5 events not shown' }),
    ).toBeInTheDocument()
    expect(within(popover).getByRole('switch', { name: 'Declined events' })).toBeDisabled()
  })

  test('the list leaves out events without guests while that switch is off, and hidden ones always', async () => {
    saveSettings()
    server.settings = { ...defaultSettings(), showHiddenEvents: true }
    const block = { ...meeting('Deep work', yesterday('13:00'), yesterday('14:00')), guests: false }
    const hidden = meeting('Town hall', yesterday('15:00'), yesterday('16:00'))
    events = [meeting('Standup', yesterday('09:00'), yesterday('09:15')), block, hidden]
    hiddenKeys = [hidden.key]
    renderView()
    await row('Standup')
    expect(await row('Deep work')).toBeInTheDocument()
    // Hidden events shows them only in the calendar, to show again there.
    expect(screen.queryByRole('button', { name: /^Meeting, not logged: Town hall/ })).toBeNull()

    const popover = await openView()
    await userEvent.click(within(popover).getByRole('switch', { name: /Events without guests/ }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Meeting, not logged: Deep work/ })).toBeNull(),
    )
    expect(
      screen.getByRole('button', { name: /^Meeting, not logged: Standup/ }),
    ).toBeInTheDocument()
  })

  test('a series hidden from the popover shows again from a faded occurrence once Hidden events is on', async () => {
    saveSettings()
    server.settings = { ...defaultSettings(), timerView: 'calendar' }
    const series = 'google:anna@snowhound.eu:lunch'
    const lunch = [
      meeting('Lunch', todayAt('12:00'), todayAt('12:30'), series),
      meeting('Lunch', todayAt('18:00'), todayAt('18:30'), series),
    ]
    events = lunch
    renderView()
    function lunches() {
      return screen.queryAllByRole('button', { name: /^Meeting, not logged: Lunch/ })
    }

    await userEvent.click(
      (await screen.findAllByRole('button', { name: /^Meeting, not logged: Lunch/ }))[0],
    )
    const popover = await screen.findByRole('dialog', { name: 'Lunch' })
    await userEvent.click(within(popover).getByRole('button', { name: 'Hide…' }))
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Every meeting in the series' }),
    )
    expect(fn.hideCalendarEvent).toHaveBeenCalledWith({ key: series })
    await waitFor(() => expect(lunches()).toHaveLength(0))

    await userEvent.click(await screen.findByRole('button', { name: /^Events/ }))
    const filters = await screen.findByRole('dialog', { name: 'Calendar events' })
    await userEvent.click(within(filters).getByRole('switch', { name: /^Hidden events/ }))
    expect(fn.updateSettings).toHaveBeenCalledWith({ showHiddenEvents: true })
    await waitFor(() => expect(lunches()).toHaveLength(2))
    expect(lunches()[1]).toHaveAttribute('data-hidden')

    await userEvent.click(lunches()[1])
    const occurrence = await screen.findByRole('dialog', { name: 'Lunch' })
    await userEvent.click(within(occurrence).getByRole('button', { name: 'Show the series again' }))
    expect(fn.showCalendarEvent).toHaveBeenCalledWith({ key: series })
    expect(hiddenKeys).toEqual([])

    // A fresh page reads the events and the settings from the server.
    cleanup()
    renderView()
    await waitFor(() => expect(lunches()).toHaveLength(2))
    for (const block of lunches()) expect(block).not.toHaveAttribute('data-hidden')
  })

  test('the calendar draws what the switches keep, and hidden events faded while their switch is on', async () => {
    server.settings = { ...defaultSettings(), timerView: 'calendar' }
    const standup = meeting('Standup', todayAt('09:00'), todayAt('09:15'))
    const block = { ...meeting('Deep work', todayAt('13:00'), todayAt('14:00')), guests: false }
    const declined: CalendarEvent = {
      ...meeting('Vendor call', todayAt('11:00'), todayAt('11:30')),
      response: 'declined',
    }
    const hidden = meeting('Town hall', todayAt('15:00'), todayAt('16:00'))
    events = [standup, block, declined, hidden]
    hiddenKeys = [hidden.key]
    renderView()
    function drawn(title: string) {
      return screen.queryByRole('button', { name: new RegExp(`^Meeting, not logged: ${title}`) })
    }
    await screen.findByRole('button', { name: /^Meeting, not logged: Standup/ })
    expect(drawn('Deep work')).toBeInTheDocument()
    expect(drawn('Vendor call')).toBeNull()
    expect(drawn('Town hall')).toBeNull()

    server.settings = { ...server.settings, showHiddenEvents: true, showEventsWithoutGuests: false }
    cleanup()
    renderView()
    const faded = await screen.findByRole('button', {
      name: /^Meeting, not logged: Town hall, .*, hidden$/,
    })
    expect(faded).toHaveAttribute('data-hidden')
    expect(drawn('Deep work')).toBeNull()
    await userEvent.click(faded)
    const popover = await screen.findByRole('dialog', { name: 'Town hall' })
    await userEvent.click(within(popover).getByRole('button', { name: 'Show this meeting again' }))
    expect(fn.showCalendarEvent).toHaveBeenCalledWith({ key: hidden.key })

    server.settings = { ...server.settings, showCalendarEvents: false }
    cleanup()
    renderView()
    expect(await screen.findByRole('button', { name: 'Events, 4 not shown' })).toBeInTheDocument()
    expect(drawn('Standup')).toBeNull()
    // View settings leaves the switches to the toolbar's Events popover here.
    expect(screen.getByRole('button', { name: 'View settings' })).toBeInTheDocument()
    expect(
      within(await openView()).queryByRole('switch', { name: 'Show calendar events' }),
    ).toBeNull()
  })

  test('tasks stay out until the Tasks switch shows them, and the guests switch leaves them be', async () => {
    saveSettings()
    server.settings = { ...defaultSettings(), timerView: 'calendar' }
    const task: CalendarEvent = {
      ...meeting('Review PR', todayAt('13:00'), todayAt('13:30')),
      kind: 'task',
      free: true,
      guests: false,
    }
    const focus: CalendarEvent = {
      ...meeting('Deep work', todayAt('10:00'), todayAt('11:00')),
      kind: 'focus_time',
      guests: false,
    }
    events = [meeting('Standup', todayAt('09:00'), todayAt('09:15')), task, focus]
    renderView()
    function drawn(title: string) {
      return screen.queryByRole('button', { name: new RegExp(`^Meeting, not logged: ${title}`) })
    }
    await screen.findByRole('button', { name: /^Meeting, not logged: Standup/ })
    expect(drawn('Review PR')).toBeNull()
    expect(drawn('Deep work')).toBeInTheDocument()

    await userEvent.click(await screen.findByRole('button', { name: 'Events, 1 not shown' }))
    const filters = await screen.findByRole('dialog', { name: 'Calendar events' })
    expect(filters.textContent).toMatch(
      /Show calendar events.*Events without guests.*Tasks.*Declined events.*Hidden events/,
    )
    await userEvent.click(within(filters).getByRole('switch', { name: /^Tasks/ }))
    expect(fn.updateSettings).toHaveBeenCalledWith({ showTasks: true })
    expect(
      await screen.findByRole('button', { name: /^Meeting, not logged: Review PR, .*, Task$/ }),
    ).toBeInTheDocument()

    await userEvent.click(within(filters).getByRole('switch', { name: /^Events without guests/ }))
    await waitFor(() => expect(drawn('Deep work')).toBeNull())
    expect(drawn('Review PR')).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    await userEvent.click(drawn('Review PR')!)
    const popover = await screen.findByRole('dialog', { name: 'Review PR' })
    expect(within(popover).getByText('Task')).toBeInTheDocument()
    expect(within(popover).queryByText('Only you, no guests')).toBeNull()
  })
})
