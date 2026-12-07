/// <reference types="bun" />

import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'
import { eq, inArray } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import * as v from 'valibot'
import type { Database } from '~/db'
import { SYSTEM_USER_ID } from '~/db/actor'
import { timeEntry } from '~/db/schema'
import { seedIds } from '~/db/seed'
import { limits } from '../limits.server'
import { createProject, deleteProject } from '../projects/projects.server'
import { failedConstraint } from '../queries.server'
import type { Scope } from '../scope.server'
import { as, createSeededDatabase, interleaved, scopeOf } from '../testing'
import {
  CreateEntriesInput,
  CreateEntryInput,
  MAX_BATCH_ENTRIES,
  MAX_ENTRY_HOURS,
  MAX_RECENT_WORK,
  RECENT_WORK_DAYS,
  UpdateEntryInput,
} from './entries.schemas'
import {
  createEntries,
  createEntry,
  deleteEntries,
  deleteEntry,
  getFirstEntryStart,
  listEntries,
  listRecentWork,
  updateEntry,
} from './entries.server'

const { users: U, orgs: O, projects: P, entries: E } = seedIds

// Wednesday; the seed covers the three weeks before it.
const NOW = new Date('2026-09-23T12:00:00Z')
const TODAY = new Date('2026-09-23T00:00:00Z')
const DAY = 86_400_000
const range = { from: new Date(NOW.getTime() - 22 * DAY), to: new Date(NOW.getTime() + DAY) }

let db: Database
let cleanup: () => Promise<void>
const scopes: Record<keyof typeof U, Scope> = {} as never

beforeAll(async () => {
  ;({ db, cleanup } = await createSeededDatabase(NOW))
  for (const [key, id] of Object.entries(U)) {
    scopes[key as keyof typeof U] = await scopeOf(db, id, O.northwind)
  }
})

afterAll(() => cleanup())

function usersIn(entries: { userId: string }[]) {
  return [...new Set(entries.map((e) => e.userId))].sort()
}
function past(hoursAgo: number, hours = 1) {
  return {
    startedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000),
    stoppedAt: new Date(NOW.getTime() - (hoursAgo - hours) * 3_600_000),
  }
}

describe('getFirstEntryStart', () => {
  test("the start of the user's earliest entry in the organization", async () => {
    const all = await listEntries(db, scopes.admin, { ...range, userId: U.member })
    const earliest = Math.min(...all.map((e) => e.startedAt.getTime()))
    const first = await getFirstEntryStart(db, scopes.member, { userId: U.member })
    expect(first?.getTime()).toBe(earliest)
  })

  test('null without entries, and limited to readable users', async () => {
    expect(await getFirstEntryStart(db, scopes.admin, { userId: uuidv7() })).toBeNull()
    await expect(getFirstEntryStart(db, scopes.member, { userId: U.lead })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
  })
})

describe('listEntries', () => {
  test('member: own entries only, including the running timer', async () => {
    const entries = await listEntries(db, scopes.member, range)
    expect(usersIn(entries)).toEqual([U.member])
    expect(entries[0].id).toBe(E.running)
  })

  test("team lead: own entries and the led team's members'", async () => {
    expect(usersIn(await listEntries(db, scopes.lead, range))).toEqual([U.lead, U.member].sort())
    expect(usersIn(await listEntries(db, scopes.engLead, range))).toEqual(
      [U.member, U.engLead, U.engineer].sort(),
    )
  })

  test('admin and owner: everyone in the organization, never deleted rows or other organizations', async () => {
    for (const scope of [scopes.admin, scopes.owner]) {
      const entries = await listEntries(db, scope, range)
      expect(usersIn(entries)).toEqual(Object.values(U).sort())
      const ids = entries.map((e) => e.id)
      expect(ids).not.toContain(E.deleted)
      expect(ids).not.toContain(E.harbor)
    }
  })

  test('filtering by user is limited to readable users', async () => {
    const maxOnly = await listEntries(db, scopes.lead, { ...range, userId: U.member })
    expect(usersIn(maxOnly)).toEqual([U.member])
    await expect(
      listEntries(db, scopes.lead, { ...range, userId: U.engineer }),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
    await expect(
      listEntries(db, scopes.member, { ...range, userId: U.lead }),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
  })

  test('entries overlapping the range start are included', async () => {
    const today = await listEntries(db, scopes.engLead, {
      from: TODAY,
      to: new Date(TODAY.getTime() + DAY),
      userId: U.engLead,
    })
    expect(today.map((e) => e.id)).toEqual([E.overnight])
  })
})

describe('createEntry', () => {
  test('a member logs a past entry for themselves', async () => {
    const id = uuidv7()
    const entry = await as(scopes.member, () =>
      createEntry(db, scopes.member, {
        id,
        description: 'Call',
        projectId: P.website,
        ...past(30),
      }),
    )
    expect(entry).toMatchObject({ id, userId: U.member, organizationId: O.northwind })
    const [row] = await db.select().from(timeEntry).where(eq(timeEntry.id, id))
    expect(row.createdBy).toBe(U.member)
  })

  test('an entry takes a ticket key in its format', async () => {
    const id = uuidv7()
    const entry = await as(scopes.member, () =>
      createEntry(db, scopes.member, { id, description: 'Fix', ticket: 'NBW-412', ...past(31) }),
    )
    expect(entry.ticket).toBe('NBW-412')
    const [listed] = (await listEntries(db, scopes.member, range)).filter((e) => e.id === id)
    expect(listed.ticket).toBe('NBW-412')
    const input = { id: uuidv7(), ...past(32) }
    expect(v.is(CreateEntryInput, { ...input, ticket: null })).toBe(true)
    for (const ticket of ['nbw-412', 'NBW-412 ', 'NBW 412', 'N-1', 'NBW-0']) {
      expect(v.is(CreateEntryInput, { ...input, ticket })).toBe(false)
    }
  })

  test(`an entry is at most ${MAX_ENTRY_HOURS} hours long`, () => {
    const entry = { id: uuidv7(), ...past(48, MAX_ENTRY_HOURS) }
    expect(v.is(CreateEntryInput, entry)).toBe(true)
    expect(v.is(CreateEntryInput, { ...entry, ...past(48, MAX_ENTRY_HOURS + 1) })).toBe(false)
  })

  test('only admins and owners log entries for other members', async () => {
    function forMax() {
      return { id: uuidv7(), userId: U.member, description: '', ...past(40) }
    }
    await expect(
      as(scopes.lead, () => createEntry(db, scopes.lead, forMax())),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
    await expect(
      as(scopes.engineer, () => createEntry(db, scopes.engineer, forMax())),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
    const entry = await as(scopes.admin, () => createEntry(db, scopes.admin, forMax()))
    const [row] = await db.select().from(timeEntry).where(eq(timeEntry.id, entry.id))
    expect(row).toMatchObject({ userId: U.member, createdBy: U.admin })
  })

  test('the other user must be a member of the organization', async () => {
    await expect(
      as(scopes.owner, () =>
        createEntry(db, scopes.owner, {
          id: uuidv7(),
          userId: SYSTEM_USER_ID,
          description: '',
          ...past(40),
        }),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  test('archived projects are rejected for new entries', async () => {
    await expect(
      as(scopes.engLead, () =>
        createEntry(db, scopes.engLead, {
          id: uuidv7(),
          description: '',
          projectId: P.legacy,
          ...past(50),
        }),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  test('a member at the daily entry limit is refused entries within a day', async () => {
    // A year ahead, clear of the seeded weeks.
    const start = new Date(NOW.getTime() + 365 * DAY)
    await as(scopes.loner, async () => {
      await db.insert(timeEntry).values(
        Array.from({ length: limits.entriesPerMemberPerDay }, (_, i) => ({
          id: uuidv7(),
          organizationId: O.northwind,
          userId: U.loner,
          startedAt: new Date(start.getTime() + i * 60_000),
          stoppedAt: new Date(start.getTime() + i * 60_000 + 30_000),
        })),
      )
    })
    function at(time: number) {
      return {
        id: uuidv7(),
        description: '',
        startedAt: new Date(time),
        stoppedAt: new Date(time + 1),
      }
    }
    await expect(
      as(scopes.loner, () => createEntry(db, scopes.loner, at(start.getTime() - 12 * 3_600_000))),
    ).rejects.toMatchObject({ code: 'LIMIT_REACHED', key: 'entry_limit' })
    await as(scopes.loner, () => createEntry(db, scopes.loner, at(start.getTime() + 2 * DAY)))
  })

  test('a project deleted between the check and the insert takes no entry', async () => {
    const project = await as(scopes.admin, () =>
      createProject(db, scopes.admin, { id: uuidv7(), name: 'Deleted mid-write', color: null }),
    )
    // Another request deletes the project after createEntry has found it usable.
    const racing = interleaved(db, /^insert into "time_entry"/, () =>
      as(scopes.admin, () => deleteProject(db, scopes.admin, { id: project.id })),
    )
    const write = as(scopes.admin, () =>
      createEntry(racing, scopes.admin, {
        id: uuidv7(),
        description: '',
        projectId: project.id,
        ...past(70),
      }),
    )
    await expect(write).rejects.toMatchObject({ code: 'NOT_FOUND', key: 'project_not_found' })
    const onIt = await db.select().from(timeEntry).where(eq(timeEntry.projectId, project.id))
    expect(onIt).toEqual([])
  })
})

describe('createEntries', () => {
  // Each a day apart, an hour long, starting `daysAhead` days from now.
  function days(daysAhead: number, count: number) {
    return Array.from({ length: count }, (_, i) => {
      const startedAt = new Date(NOW.getTime() + (daysAhead + i) * DAY)
      return { id: uuidv7(), startedAt, stoppedAt: new Date(startedAt.getTime() + 3_600_000) }
    })
  }

  test('saves the work at each time, answering in input order', async () => {
    const entries = days(400, 3).toReversed()
    const created = await as(scopes.member, () =>
      createEntries(db, scopes.member, {
        description: 'Standup',
        projectId: P.website,
        ticket: 'NBW-412',
        entries,
      }),
    )
    expect(created.map((e) => e.id)).toEqual(entries.map((e) => e.id))
    for (const entry of created) {
      expect(entry).toMatchObject({
        userId: U.member,
        organizationId: O.northwind,
        description: 'Standup',
        projectId: P.website,
        ticket: 'NBW-412',
      })
    }
  })

  test('saves all or none: a used id or an archived project takes none', async () => {
    const [first] = await as(scopes.member, () =>
      createEntries(db, scopes.member, { description: 'Once', entries: days(410, 1) }),
    )
    const retried = days(412, 2)
    await expect(
      as(scopes.member, () =>
        createEntries(db, scopes.member, {
          description: 'Twice',
          entries: [...retried, { ...retried[0], id: first.id }],
        }),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', key: 'entry_id_taken' })
    await expect(
      as(scopes.engLead, () =>
        createEntries(db, scopes.engLead, {
          description: '',
          projectId: P.legacy,
          entries: days(414, 2),
        }),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    const ids = retried.map((e) => e.id)
    const saved = await db.select().from(timeEntry).where(inArray(timeEntry.id, ids))
    expect(saved).toEqual([])
  })

  test('only admins and owners save them for other members', async () => {
    const entries = days(420, 2)
    await expect(
      as(scopes.lead, () =>
        createEntries(db, scopes.lead, {
          description: '',
          userId: U.member,
          entries: days(420, 2),
        }),
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const created = await as(scopes.admin, () =>
      createEntries(db, scopes.admin, { description: '', userId: U.member, entries }),
    )
    expect(created.map((e) => e.userId)).toEqual([U.member, U.member])
  })

  test("the daily limit counts the batch's own entries", async () => {
    // Clear of the seed and of the other limit tests.
    const start = new Date(NOW.getTime() + 700 * DAY)
    await as(scopes.loner, async () => {
      await db.insert(timeEntry).values(
        Array.from({ length: limits.entriesPerMemberPerDay - 2 }, (_, i) => ({
          id: uuidv7(),
          organizationId: O.northwind,
          userId: U.loner,
          startedAt: new Date(start.getTime() + i * 60_000),
          stoppedAt: new Date(start.getTime() + i * 60_000 + 30_000),
        })),
      )
    })
    function at(time: number) {
      return { id: uuidv7(), startedAt: new Date(time), stoppedAt: new Date(time + 1000) }
    }
    const late = start.getTime() + 6 * 3_600_000
    await expect(
      as(scopes.loner, () =>
        createEntries(db, scopes.loner, {
          description: '',
          entries: [at(late), at(late + 1), at(late + 2)],
        }),
      ),
    ).rejects.toMatchObject({ code: 'LIMIT_REACHED', key: 'entry_limit' })
    const created = await as(scopes.loner, () =>
      createEntries(db, scopes.loner, {
        description: '',
        entries: [at(late), at(late + 1), at(start.getTime() + 3 * DAY)],
      }),
    )
    expect(created).toHaveLength(3)
  })

  test(`takes 1 to ${MAX_BATCH_ENTRIES} entries, each with valid times`, () => {
    const one = days(600, 1)
    expect(v.is(CreateEntriesInput, { entries: one })).toBe(true)
    expect(v.is(CreateEntriesInput, { entries: [] })).toBe(false)
    expect(v.is(CreateEntriesInput, { entries: days(600, MAX_BATCH_ENTRIES) })).toBe(true)
    expect(v.is(CreateEntriesInput, { entries: days(600, MAX_BATCH_ENTRIES + 1) })).toBe(false)
    const backwards = { ...one[0], stoppedAt: new Date(one[0].startedAt.getTime() - 1) }
    expect(v.is(CreateEntriesInput, { entries: [backwards] })).toBe(false)
    const long = {
      ...one[0],
      stoppedAt: new Date(one[0].startedAt.getTime() + (MAX_ENTRY_HOURS + 1) * 3_600_000),
    }
    expect(v.is(CreateEntriesInput, { entries: [long] })).toBe(false)
  })
})

describe('deleteEntries', () => {
  test("deletes them all, and none when one is missing or not the user's", async () => {
    function made(scope: Scope, count: number) {
      return as(scope, () =>
        createEntries(db, scope, {
          description: '',
          entries: Array.from({ length: count }, (_, i) => ({
            id: uuidv7(),
            ...past(90 + i),
          })),
        }),
      )
    }
    const mine = await made(scopes.member, 2)
    const theirs = await made(scopes.admin, 1)
    const ids = mine.map((e) => e.id)

    await expect(
      as(scopes.member, () => deleteEntries(db, scopes.member, { ids: [...ids, theirs[0].id] })),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(
      as(scopes.member, () => deleteEntries(db, scopes.member, { ids: [...ids, uuidv7()] })),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', key: 'entry_not_found' })
    expect((await listEntries(db, scopes.member, range)).map((e) => e.id)).toEqual(
      expect.arrayContaining(ids),
    )

    expect(await as(scopes.member, () => deleteEntries(db, scopes.member, { ids }))).toEqual({
      ids,
    })
    const listed = (await listEntries(db, scopes.member, range)).map((e) => e.id)
    expect(listed).not.toContain(ids[0])
    expect(listed).not.toContain(ids[1])
  })
})

describe('updateEntry', () => {
  async function newEntry(scope: Scope, projectId: string | null = null) {
    return as(scope, () =>
      createEntry(db, scope, { id: uuidv7(), description: 'Draft', projectId, ...past(60) }),
    )
  }

  test('a member updates their own entry', async () => {
    const entry = await newEntry(scopes.member)
    const updated = await as(scopes.member, () =>
      updateEntry(db, scopes.member, { id: entry.id, description: 'Final', projectId: P.mobile }),
    )
    expect(updated).toMatchObject({ description: 'Final', projectId: P.mobile })
    const [row] = await db.select().from(timeEntry).where(eq(timeEntry.id, entry.id))
    expect(row.updatedBy).toBe(U.member)
    expect(updated.startedAt).toEqual(entry.startedAt)
  })

  test('the ticket changes when given, and null removes it', async () => {
    const entry = await newEntry(scopes.member)
    const set = await as(scopes.member, () =>
      updateEntry(db, scopes.member, { id: entry.id, ticket: 'CP-91' }),
    )
    expect(set).toMatchObject({ ticket: 'CP-91', description: 'Draft' })
    const renamed = await as(scopes.member, () =>
      updateEntry(db, scopes.member, { id: entry.id, description: 'Review' }),
    )
    expect(renamed.ticket).toBe('CP-91')
    const removed = await as(scopes.member, () =>
      updateEntry(db, scopes.member, { id: entry.id, ticket: null }),
    )
    expect(removed.ticket).toBeNull()
    expect(v.is(UpdateEntryInput, { id: entry.id, ticket: 'cp-91' })).toBe(false)
  })

  test('the running entry takes a ticket too', async () => {
    const updated = await as(scopes.member, () =>
      updateEntry(db, scopes.member, { id: E.running, ticket: 'SNOW-160' }),
    )
    expect(updated).toMatchObject({ ticket: 'SNOW-160', stoppedAt: null })
  })

  test("a team lead cannot change a team member's entry; an admin can", async () => {
    const entry = await newEntry(scopes.member)
    await expect(
      as(scopes.lead, () => updateEntry(db, scopes.lead, { id: entry.id, description: 'Lead' })),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const updated = await as(scopes.admin, () =>
      updateEntry(db, scopes.admin, { id: entry.id, description: 'Admin' }),
    )
    const [row] = await db.select().from(timeEntry).where(eq(timeEntry.id, updated.id))
    expect(row).toMatchObject({ description: 'Admin', userId: U.member, updatedBy: U.admin })
  })

  test('the end must stay after the start, and a running entry is stopped by the timer', async () => {
    const entry = await newEntry(scopes.member)
    await expect(
      as(scopes.member, () =>
        updateEntry(db, scopes.member, { id: entry.id, startedAt: entry.stoppedAt! }),
      ),
    ).rejects.toMatchObject({ code: 'INVALID' })
    await expect(
      as(scopes.member, () => updateEntry(db, scopes.member, { id: E.running, stoppedAt: NOW })),
    ).rejects.toMatchObject({ code: 'INVALID' })
  })

  test(`an entry stays at most ${MAX_ENTRY_HOURS} hours long`, async () => {
    const entry = await newEntry(scopes.member)
    const startedAt = new Date(entry.stoppedAt!.getTime() - (MAX_ENTRY_HOURS + 1) * 3_600_000)
    await expect(
      as(scopes.member, () => updateEntry(db, scopes.member, { id: entry.id, startedAt })),
    ).rejects.toMatchObject({ code: 'INVALID', key: 'entry_too_long' })
  })

  test('two edits, one to each end, cannot together make an entry too long', async () => {
    const entry = await newEntry(scopes.member)
    const shift = (MAX_ENTRY_HOURS - 2) * 3_600_000
    const results = await Promise.allSettled([
      as(scopes.member, () =>
        updateEntry(db, scopes.member, {
          id: entry.id,
          startedAt: new Date(entry.startedAt.getTime() - shift),
        }),
      ),
      as(scopes.member, () =>
        updateEntry(db, scopes.member, {
          id: entry.id,
          stoppedAt: new Date(entry.stoppedAt!.getTime() + shift),
        }),
      ),
    ])
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(rejected).toHaveLength(1)
    expect(rejected[0].reason).toMatchObject({ code: 'INVALID', key: 'entry_too_long' })
  })

  test('the database refuses an entry longer than the maximum', async () => {
    const start = NOW.getTime() - 60 * DAY
    const write = as(scopes.member, async () => {
      await db.insert(timeEntry).values({
        id: uuidv7(),
        organizationId: O.northwind,
        userId: U.member,
        startedAt: new Date(start),
        stoppedAt: new Date(start + MAX_ENTRY_HOURS * 3_600_000 + 1),
      })
    })
    expect(await write.then(() => null, failedConstraint)).toBe('time_entry_max_length')
  })

  test('moving an entry into a full day is refused; moving one within it is not', async () => {
    // Clear of the seed and of the createEntry limit test.
    const start = NOW.getTime() + 500 * DAY
    const ids = Array.from({ length: limits.entriesPerMemberPerDay }, () => uuidv7())
    await as(scopes.loner, async () => {
      await db.insert(timeEntry).values(
        ids.map((id, i) => ({
          id,
          organizationId: O.northwind,
          userId: U.loner,
          startedAt: new Date(start + i * 60_000),
          stoppedAt: new Date(start + i * 60_000 + 30_000),
        })),
      )
    })
    const outside = await as(scopes.loner, () =>
      createEntry(db, scopes.loner, {
        id: uuidv7(),
        description: '',
        startedAt: new Date(start + 3 * DAY),
        stoppedAt: new Date(start + 3 * DAY + 60_000),
      }),
    )
    await expect(
      as(scopes.loner, () =>
        updateEntry(db, scopes.loner, {
          id: outside.id,
          startedAt: new Date(start - 3_600_000),
          stoppedAt: new Date(start - 3_600_000 + 60_000),
        }),
      ),
    ).rejects.toMatchObject({ code: 'LIMIT_REACHED', key: 'entry_limit' })
    await as(scopes.loner, () =>
      updateEntry(db, scopes.loner, { id: ids[0], startedAt: new Date(start - 60_000) }),
    )
  })

  test('time cannot move onto an archived project, but an entry already on one stays editable', async () => {
    const entry = await newEntry(scopes.engLead)
    await expect(
      as(scopes.engLead, () =>
        updateEntry(db, scopes.engLead, { id: entry.id, projectId: P.legacy }),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    const [onLegacy] = (
      await listEntries(db, scopes.engLead, { ...range, userId: U.engLead })
    ).filter((e) => e.projectId === P.legacy)
    const updated = await as(scopes.engLead, () =>
      updateEntry(db, scopes.engLead, {
        id: onLegacy.id,
        projectId: P.legacy,
        description: 'Kept',
      }),
    )
    expect(updated.description).toBe('Kept')
  })

  test('entries of another organization are not found', async () => {
    await expect(
      as(scopes.admin, () => updateEntry(db, scopes.admin, { id: E.harbor, description: 'x' })),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  test('time cannot move onto a project deleted between the check and the update', async () => {
    const entry = await newEntry(scopes.admin)
    const project = await as(scopes.admin, () =>
      createProject(db, scopes.admin, { id: uuidv7(), name: 'Deleted mid-move', color: null }),
    )
    const racing = interleaved(db, /^update "time_entry"/, () =>
      as(scopes.admin, () => deleteProject(db, scopes.admin, { id: project.id })),
    )
    await expect(
      as(scopes.admin, () =>
        updateEntry(racing, scopes.admin, { id: entry.id, projectId: project.id }),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', key: 'project_not_found' })
    const [kept] = await db.select().from(timeEntry).where(eq(timeEntry.id, entry.id))
    expect(kept.projectId).toBeNull()
  })
})

describe('deleteEntry', () => {
  test('a member deletes their own entry, which then disappears from lists', async () => {
    const entry = await as(scopes.member, () =>
      createEntry(db, scopes.member, { id: uuidv7(), description: 'Oops', ...past(70) }),
    )
    await as(scopes.member, () => deleteEntry(db, scopes.member, { id: entry.id }))
    const ids = (await listEntries(db, scopes.member, range)).map((e) => e.id)
    expect(ids).not.toContain(entry.id)
    await expect(
      as(scopes.member, () => deleteEntry(db, scopes.member, { id: entry.id })),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  test("only admins and owners delete other members' entries", async () => {
    const entry = await as(scopes.member, () =>
      createEntry(db, scopes.member, { id: uuidv7(), description: 'Keep', ...past(80) }),
    )
    await expect(
      as(scopes.engLead, () => deleteEntry(db, scopes.engLead, { id: entry.id })),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
    await as(scopes.owner, () => deleteEntry(db, scopes.owner, { id: entry.id }))
    const ids = (await listEntries(db, scopes.owner, range)).map((e) => e.id)
    expect(ids).not.toContain(entry.id)
  })
})

describe('listRecentWork', () => {
  beforeAll(() => setSystemTime(NOW))
  afterAll(() => setSystemTime())

  function keyOf(work: { description: string; ticket: string | null; projectId: string | null }) {
    return JSON.stringify([work.description, work.ticket, work.projectId])
  }

  test("the user's own distinct work in the organization, newest first, with its last start", async () => {
    const work = await listRecentWork(db, scopes.member)
    const own = await listEntries(db, scopes.member, { ...range, userId: U.member })
    const latest = new Map<string, number>()
    for (const e of own) {
      if ((!e.description && !e.ticket) || e.startedAt > NOW) continue
      latest.set(keyOf(e), Math.max(latest.get(keyOf(e)) ?? 0, e.startedAt.getTime()))
    }
    expect(new Map(work.map((w) => [keyOf(w), w.lastUsedAt.getTime()]))).toEqual(latest)
    const starts = work.map((w) => w.lastUsedAt.getTime())
    expect(starts).toEqual(starts.toSorted((a, b) => b - a))
    // The running timer's work leads; Harbor's work stays in Harbor.
    expect(work[0]).toMatchObject({ description: 'Landing page', projectId: P.website })
    expect(work.map((w) => w.description)).not.toContain('Audit prep')
    expect(work.map((w) => w.description)).not.toContain('')
  })

  test(`only work of the last ${RECENT_WORK_DAYS} days`, async () => {
    function daysAgo(days: number, description: string) {
      const startedAt = new Date(NOW.getTime() - days * DAY)
      const stoppedAt = new Date(startedAt.getTime() + 3_600_000)
      return { id: uuidv7(), description, startedAt, stoppedAt }
    }
    await as(scopes.member, async () => {
      await createEntry(db, scopes.member, daysAgo(RECENT_WORK_DAYS - 1, 'Quarterly plan'))
      await createEntry(db, scopes.member, daysAgo(RECENT_WORK_DAYS + 1, 'Old roadmap'))
    })
    const descriptions = (await listRecentWork(db, scopes.member)).map((w) => w.description)
    expect(descriptions).toContain('Quarterly plan')
    expect(descriptions).not.toContain('Old roadmap')
  })

  test("leaves out deleted entries and archived projects' work", async () => {
    const engLead = await listRecentWork(db, scopes.engLead)
    expect(engLead.length).toBeGreaterThan(0)
    expect(engLead.map((w) => w.projectId)).not.toContain(P.legacy)
    const engineer = await listRecentWork(db, scopes.engineer)
    expect(engineer.map((w) => w.description)).not.toContain('Logged by mistake')
  })

  test(`answers at most ${MAX_RECENT_WORK}, the newest`, async () => {
    const harbor = await scopeOf(db, U.engineer, O.harbor)
    const count = MAX_RECENT_WORK + 5
    await as(harbor, async () => {
      await db.insert(timeEntry).values(
        Array.from({ length: count }, (_, i) => ({
          id: uuidv7(),
          organizationId: O.harbor,
          userId: U.engineer,
          description: `Task ${i}`,
          startedAt: new Date(NOW.getTime() - (i + 1) * 3_600_000),
          stoppedAt: new Date(NOW.getTime() - (i + 1) * 3_600_000 + 1_800_000),
        })),
      )
    })
    const work = await listRecentWork(db, harbor)
    expect(work).toHaveLength(MAX_RECENT_WORK)
    expect(work[0].description).toBe('Task 0')
    expect(work.at(-1)!.description).toBe(`Task ${MAX_RECENT_WORK - 1}`)
  })
})
