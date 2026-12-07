// The timer's calls on the contract (task 084), over HTTP. Every backend that serves the
// JSON API passes these: `bun run test:conformance`, with CONFORMANCE_URL for one already
// running (server.ts). The tests run in order, as one user's day: each builds on the
// writes before it.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { v7 as uuidv7 } from 'uuid'
import { COMPANY, SEED_NOW } from '../perf/lib/database'
import {
  type Caller,
  type CallName,
  caller,
  refused,
  send as sendTo,
  type ServerUnderTest,
  serverUnderTest,
} from './server'

const HOUR = 3_600_000

let server: ServerUnderTest
let headers: { admin: Record<string, string>; member: Record<string, string> }
// The admin's calls, decoded as the client decodes them.
let admin: Caller

beforeAll(async () => {
  server = await serverUnderTest()
  headers = { admin: await server.as('admin'), member: await server.as('member') }
  admin = caller(server.url, headers.admin)
}, 120_000)
afterAll(() => server?.stop())

function send(name: CallName, input: unknown, as = headers.admin) {
  return sendTo(server.url, name, input, as)
}

const organizationId = COMPANY.id
const first = uuidv7()
const second = uuidv7()

describe('the session', () => {
  test('a call without a session is refused', async () => {
    expect(await send('getRunningTimer', undefined, {})).toEqual({
      status: 401,
      body: refused('UNAUTHENTICATED', 'sign_in_required'),
    })
  })

  test('a write from another origin, or naming none, is refused', async () => {
    const input = { organizationId, id: uuidv7() }
    const { origin: _, ...noOrigin } = headers.admin
    expect((await send('startTimer', input, noOrigin)).status).toBe(403)
    expect(
      (await send('startTimer', input, { ...headers.admin, origin: 'https://evil.example' }))
        .status,
    ).toBe(403)
    expect(await admin('getRunningTimer', undefined)).toBeNull()
  })

  test('an organization the user is not in is refused', async () => {
    const { status, body } = await send('startTimer', { organizationId: uuidv7(), id: uuidv7() })
    expect({ status, body }).toEqual({
      status: 403,
      body: refused('FORBIDDEN', 'not_organization_member'),
    })
  })
})

describe('the timer', () => {
  test('starting a timer returns it running, with nothing stopped', async () => {
    const { started, stopped } = await admin('startTimer', {
      organizationId,
      id: first,
      description: '  Planning  ',
    })
    expect(started).toMatchObject({
      id: first,
      organizationId,
      projectId: null,
      description: 'Planning',
      ticket: null,
      stoppedAt: null,
    })
    expect(started.startedAt.getTime()).toBeGreaterThanOrEqual(SEED_NOW.getTime())
    expect(stopped).toBeNull()
    expect(await admin('getRunningTimer', undefined)).toEqual({ ...started, project: null })
  })

  test('starting another stops the first', async () => {
    const { started, stopped } = await admin('startTimer', {
      organizationId,
      id: second,
      ticket: 'LUM-12',
    })
    expect(started).toMatchObject({ id: second, ticket: 'LUM-12', stoppedAt: null })
    expect(stopped?.id).toBe(first)
    expect(stopped!.stoppedAt!.getTime()).toBeGreaterThan(stopped!.startedAt.getTime())
    expect((await admin('getRunningTimer', undefined))?.id).toBe(second)
  })

  test('stopping an entry that is not running is refused', async () => {
    expect(await send('stopTimer', { id: first })).toEqual({
      status: 404,
      body: refused('NOT_FOUND', 'timer_not_running'),
    })
  })

  test('stopping the running timer returns it stopped', async () => {
    const stopped = await admin('stopTimer', { id: second })
    expect(stopped.id).toBe(second)
    expect(stopped.stoppedAt!.getTime()).toBeGreaterThan(stopped.startedAt.getTime())
    expect(await admin('getRunningTimer', undefined)).toBeNull()
  })

  test('input that fails the schema is refused with its key and an English message', async () => {
    const { status, body } = await send('startTimer', { organizationId, id: 'not-a-uuid' })
    expect(status).toBe(400)
    expect(body).toEqual({ error: { key: 'validation_invalid_id', message: 'Invalid id.' } })
  })

  test('a refusal carries its parameters, and stays English in an Estonian session', async () => {
    const estonian = { ...headers.admin, cookie: `${headers.admin.cookie}; PARAGLIDE_LOCALE=et` }
    const description = 'x'.repeat(501)
    const { status, body } = await send(
      'startTimer',
      { organizationId, id: uuidv7(), description },
      estonian,
    )
    expect(status).toBe(400)
    expect(body).toEqual({
      error: {
        key: 'validation_too_long',
        params: { max: 500 },
        message: 'Use at most 500 characters.',
      },
    })
  })
})

// The admin's entries around SEED_NOW.
function today() {
  return admin('listEntries', {
    organizationId,
    from: new Date(SEED_NOW.getTime() - 12 * HOUR),
    to: new Date(SEED_NOW.getTime() + 12 * HOUR),
  })
}

describe('entries', () => {
  test("the day's entries list the timer's, newest first", async () => {
    const entries = await today()
    const ids = entries.map((e) => e.id)
    expect(ids.indexOf(second)).toBeLessThan(ids.indexOf(first))
    const starts = entries.map((e) => e.startedAt.getTime())
    expect(starts).toEqual(starts.toSorted((a, b) => b - a))
  })

  test("a member can't list the admin's entries", async () => {
    const [entry] = await today()
    const { status, body } = await send(
      'listEntries',
      {
        organizationId,
        from: new Date(SEED_NOW.getTime() - HOUR),
        to: SEED_NOW,
        userId: entry.userId,
      },
      headers.member,
    )
    expect({ status, body }).toEqual({
      status: 403,
      body: refused('FORBIDDEN', 'entries_forbidden'),
    })
  })

  test('a range longer than the limit is refused', async () => {
    const { status } = await send('listEntries', {
      organizationId,
      from: new Date(SEED_NOW.getTime() - 100 * 24 * HOUR),
      to: SEED_NOW,
    })
    expect(status).toBe(400)
  })

  test('an entry logged by hand is created, edited, and deleted', async () => {
    const id = uuidv7()
    const startedAt = new Date(SEED_NOW.getTime() - 4 * HOUR)
    const stoppedAt = new Date(SEED_NOW.getTime() - 3 * HOUR)
    const created = await admin('createEntry', {
      organizationId,
      id,
      description: 'Review',
      startedAt,
      stoppedAt,
    })
    expect(created).toMatchObject({ id, description: 'Review', startedAt, stoppedAt })

    const updated = await admin('updateEntry', { organizationId, id, description: 'Code review' })
    expect(updated).toEqual({ ...created, description: 'Code review' })

    expect(
      await send('updateEntry', {
        organizationId,
        id,
        stoppedAt: new Date(startedAt.getTime() - 1),
      }),
    ).toEqual({ status: 422, body: refused('INVALID', 'entry_end_before_start') })

    expect(await admin('deleteEntry', { organizationId, id })).toEqual({ id })
    expect(await send('deleteEntry', { organizationId, id })).toEqual({
      status: 404,
      body: refused('NOT_FOUND', 'entry_not_found'),
    })
  })

  test('copies are created together, a retry is refused, and they are deleted together', async () => {
    const entries = [3, 1, 2].map((daysAgo) => {
      const startedAt = new Date(SEED_NOW.getTime() - daysAgo * 24 * HOUR - 6 * HOUR)
      return { id: uuidv7(), startedAt, stoppedAt: new Date(startedAt.getTime() + HOUR / 4) }
    })
    const created = await admin('createEntries', {
      organizationId,
      description: 'Standup',
      ticket: 'WEB-12',
      entries,
    })
    expect(created.map((e) => e.id)).toEqual(entries.map((e) => e.id))
    for (const [i, entry] of created.entries()) {
      expect(entry).toMatchObject({
        organizationId,
        description: 'Standup',
        ticket: 'WEB-12',
        projectId: null,
        startedAt: entries[i].startedAt,
        stoppedAt: entries[i].stoppedAt,
      })
    }

    expect(
      await send('createEntries', { organizationId, description: 'Standup', entries }),
    ).toEqual({ status: 409, body: refused('CONFLICT', 'entry_id_taken') })

    const ids = entries.map((e) => e.id)
    expect(await admin('deleteEntries', { organizationId, ids })).toEqual({ ids })
    expect(await send('deleteEntries', { organizationId, ids })).toEqual({
      status: 404,
      body: refused('NOT_FOUND', 'entry_not_found'),
    })
  })

  test('a batch is refused whole: too many entries, or past the daily limit', async () => {
    // A year ahead, clear of the seeded weeks.
    const day = SEED_NOW.getTime() + 365 * 24 * HOUR
    function batch(count: number, from = 0) {
      return Array.from({ length: count }, (_, i) => {
        const startedAt = new Date(day + (from + i) * 60_000)
        return { id: uuidv7(), startedAt, stoppedAt: new Date(startedAt.getTime() + 30_000) }
      })
    }
    expect((await send('createEntries', { organizationId, entries: batch(101) })).status).toBe(400)

    // 200 entries within a day is the limit (limits.entriesPerMemberPerDay).
    const saved = [...(await admin('createEntries', { organizationId, entries: batch(100) }))]
    saved.push(...(await admin('createEntries', { organizationId, entries: batch(99, 100) })))
    const over = batch(2, 199)
    expect(await send('createEntries', { organizationId, entries: over })).toEqual({
      status: 422,
      body: refused('LIMIT_REACHED', 'entry_limit'),
    })
    expect(await send('deleteEntries', { organizationId, ids: [over[0].id] })).toEqual({
      status: 404,
      body: refused('NOT_FOUND', 'entry_not_found'),
    })

    const ids = saved.map((e) => e.id)
    await admin('deleteEntries', { organizationId, ids: ids.slice(0, 100) })
    await admin('deleteEntries', { organizationId, ids: ids.slice(100) })
  })

  test("recent work lists the user's distinct work of 90 days, newest first", async () => {
    const startedAt = new Date(SEED_NOW.getTime() - 60 * 24 * HOUR)
    const logged = [80, 60].map((daysAgo) => {
      const at = new Date(SEED_NOW.getTime() - daysAgo * 24 * HOUR)
      return { id: uuidv7(), startedAt: at, stoppedAt: new Date(at.getTime() + HOUR) }
    })
    await admin('createEntries', {
      organizationId,
      description: 'Quarterly review',
      ticket: 'OPS-9',
      entries: logged,
    })
    const old = new Date(SEED_NOW.getTime() - 100 * 24 * HOUR)
    const tooOld = { id: uuidv7(), startedAt: old, stoppedAt: new Date(old.getTime() + HOUR) }
    await admin('createEntry', { organizationId, description: 'Old roadmap', ...tooOld })

    const work = await admin('listRecentWork', { organizationId })
    expect(work.length).toBeLessThanOrEqual(200)
    expect(work.filter((w) => w.description === 'Quarterly review')).toEqual([
      { description: 'Quarterly review', ticket: 'OPS-9', projectId: null, lastUsedAt: startedAt },
    ])
    expect(work.map((w) => w.description)).not.toContain('Old roadmap')
    const keys = work.map((w) => JSON.stringify([w.description, w.ticket, w.projectId]))
    expect(new Set(keys).size).toBe(keys.length)
    const starts = work.map((w) => w.lastUsedAt.getTime())
    expect(starts).toEqual(starts.toSorted((a, b) => b - a))

    const own = await caller(server.url, headers.member)('listRecentWork', { organizationId })
    expect(own.map((w) => w.description)).not.toContain('Quarterly review')

    await admin('deleteEntries', { organizationId, ids: [...logged, tooOld].map((e) => e.id) })
  })

  test("the user's first entry started before today", async () => {
    const [entry] = await today()
    const first = await admin('getFirstEntryStart', { organizationId, userId: entry.userId })
    expect(first).toBeInstanceOf(Date)
    expect(first!.getTime()).toBeLessThan(SEED_NOW.getTime() - 24 * HOUR)
  })
})
