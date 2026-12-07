import { renderHook } from '@solidjs/testing-library'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import type { JSX } from 'solid-js'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { newId } from '~/lib/queries/query'
import { MAX_ENTRY_MS } from '~/server/entries/entries.schemas'
import { type Entry, entriesQuery, recentWorkQuery, useCreateEntry, useStopTimer } from './queries'

// Each write waits on `pending`, so a test sees the caches before the server answers.
const fn = vi.hoisted(() => ({
  createEntry: vi.fn(),
  stopTimer: vi.fn(),
  listEntries: vi.fn(),
}))
vi.mock('~/lib/api/entries', () => fn)
vi.mock('~/lib/api/timer', () => fn)

const HOUR = 3_600_000
const organizationId = newId()
const userId = newId()
const now = Date.now()
const today = { from: now - 12 * HOUR, to: now + 12 * HOUR }

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(['session'], {
    activeOrganizationId: organizationId,
    user: { id: userId },
  })
  function wrapper(props: { children: JSX.Element }) {
    return <QueryClientProvider client={queryClient}>{props.children}</QueryClientProvider>
  }
  return { queryClient, wrapper }
}

function entriesOf(queryClient: QueryClient, org: string, user: string, range: typeof today) {
  return queryClient.getQueryData(entriesQuery(org, user, range).queryKey)
}

let pending: Promise<never>
beforeEach(() => {
  vi.clearAllMocks()
  pending = new Promise(() => {})
  fn.createEntry.mockReturnValue(pending)
  fn.stopTimer.mockReturnValue(pending)
})

describe('timer mutations', () => {
  test('a new entry shows only in the lists of its organization, user, and days', async () => {
    const { queryClient, wrapper } = setup()
    const yesterday = { from: today.from - 24 * HOUR, to: today.from }
    const lists: [string, string, typeof today][] = [
      [organizationId, userId, today],
      [newId(), userId, today],
      [organizationId, newId(), today],
      [organizationId, userId, yesterday],
    ]
    for (const [org, user, range] of lists) {
      queryClient.setQueryData(entriesQuery(org, user, range).queryKey, [])
    }
    const { result } = renderHook(() => useCreateEntry({ organizationId }), { wrapper })

    result.mutate({
      id: newId(),
      description: 'Logged by hand',
      startedAt: new Date(now - 2 * HOUR),
      stoppedAt: new Date(now - HOUR),
    })

    await vi.waitFor(() => expect(entriesOf(queryClient, ...lists[0])).toHaveLength(1))
    for (const list of lists.slice(1)) expect(entriesOf(queryClient, ...list)).toEqual([])
  })

  test("a create marks the organization's recent work stale, once the server answers", async () => {
    const { queryClient, wrapper } = setup()
    const own = recentWorkQuery(organizationId, userId).queryKey
    const other = recentWorkQuery(newId(), userId).queryKey
    queryClient.setQueryData(own, [])
    queryClient.setQueryData(other, [])
    const created = Promise.withResolvers<unknown>()
    fn.createEntry.mockReturnValue(created.promise)
    const { result } = renderHook(() => useCreateEntry({ organizationId }), { wrapper })

    result.mutate({
      id: newId(),
      description: 'Logged by hand',
      startedAt: new Date(now - 2 * HOUR),
      stoppedAt: new Date(now - HOUR),
    })
    expect(queryClient.getQueryState(own)?.isInvalidated).toBe(false)
    created.resolve({})
    await vi.waitFor(() => expect(queryClient.getQueryState(own)?.isInvalidated).toBe(true))
    expect(queryClient.getQueryState(other)?.isInvalidated).toBe(false)
  })

  test('stopping a timer that ran past the cap ends it there at once, as the server does', async () => {
    const { queryClient, wrapper } = setup()
    const startedAt = new Date(now - 30 * HOUR)
    const running: Entry = {
      id: newId(),
      organizationId,
      userId,
      projectId: null,
      description: 'Left running',
      ticket: null,
      startedAt,
      stoppedAt: null,
      calendarEvent: null,
    }
    const range = { from: now - 48 * HOUR, to: now + HOUR }
    queryClient.setQueryData(entriesQuery(organizationId, userId, range).queryKey, [running])
    const { result } = renderHook(() => useStopTimer(), { wrapper })

    result.mutate({ id: running.id })

    await vi.waitFor(() =>
      expect(entriesOf(queryClient, organizationId, userId, range)?.[0].stoppedAt).toEqual(
        new Date(startedAt.getTime() + MAX_ENTRY_MS),
      ),
    )
  })

  test('a write marks the reports stale, so Reports and Projects load them again', async () => {
    const { queryClient, wrapper } = setup()
    const reportKey = ['report', organizationId, { from: '2026-09-01', to: '2026-09-30' }]
    queryClient.setQueryData(reportKey, { totals: [] })
    fn.createEntry.mockResolvedValue(undefined)
    fn.listEntries.mockResolvedValue([])
    const { result } = renderHook(() => useCreateEntry({ organizationId }), { wrapper })

    await result.mutateAsync({
      id: newId(),
      description: 'Logged by hand',
      startedAt: new Date(now - 2 * HOUR),
      stoppedAt: new Date(now - HOUR),
    })

    await vi.waitFor(() => expect(queryClient.getQueryState(reportKey)?.isInvalidated).toBe(true))
  })
})

test('a refused stop keeps its original optimistic time across an independent read', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  try {
    const { queryClient, wrapper } = setup()
    const running: Entry = {
      id: newId(),
      organizationId,
      userId,
      projectId: null,
      description: 'Working',
      ticket: null,
      startedAt: new Date(now - HOUR),
      stoppedAt: null,
      calendarEvent: null,
    }
    queryClient.setQueryData(entriesQuery(organizationId, userId, today).queryKey, [running])
    fn.stopTimer.mockRejectedValue({ status: 503, retryAfter: '2' })
    const { result } = renderHook(() => useStopTimer(), { wrapper })
    await expect(result.mutateAsync({ id: running.id })).rejects.toMatchObject({ status: 503 })
    clock.mockReturnValue(now + HOUR)
    fn.listEntries.mockResolvedValue([running])
    await queryClient.fetchQuery(entriesQuery(organizationId, userId, today))
    expect(entriesOf(queryClient, organizationId, userId, today)?.[0].stoppedAt).toEqual(
      new Date(now),
    )
    expect(fn.stopTimer).toHaveBeenCalledTimes(1)
    queryClient.clear()
  } finally {
    clock.mockRestore()
  }
})
