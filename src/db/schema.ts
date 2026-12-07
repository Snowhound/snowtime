// Drizzle mapping of the database schema. Hand-maintained to match the SQL migrations in
// drizzle/; `bun run db:drift` reports any difference. See docs/migrations.md.
import { sql } from 'drizzle-orm'
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { APP_ICON_IDS, DEFAULT_APP_ICON } from '~/lib/app-icon'
import { DEFAULT_COPY_PATTERN } from '~/lib/duration-pattern-settings'
import { COUNTRIES } from '~/lib/holidays/region'
import { COLLECTION_IDS, IMAGE_IDS } from '~/lib/scene/images'
import {
  CALENDAR_CONNECTION_STATUSES,
  CALENDAR_PROVIDERS,
} from '~/server/calendar/calendar.schemas'
import {
  COPY_DURATION_CONTROLS,
  DATE_FORMATS,
  DURATION_FORMATS,
  LOCALES,
  SCENE_STRENGTHS,
  SURFACES,
  THEMES,
  TIME_FORMATS,
  TIMER_LAYOUTS,
  TIMER_VIEWS,
} from '~/server/settings/settings.schemas'
import { currentActor } from './actor'

const nowMs = sql`(CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER))`

function timestamp(name: string) {
  return integer(name, { mode: 'timestamp_ms' })
}

// Audit columns, in the order docs/migrations.md prescribes. updated_at is set here on
// every update; the table's trigger only covers statements that bypass Drizzle.
function createdAudit() {
  return {
    createdAt: timestamp('created_at').default(nowMs).notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id)
      .$defaultFn(currentActor),
  }
}

function updatedAudit() {
  return {
    updatedAt: timestamp('updated_at')
      .default(nowMs)
      .notNull()
      .$onUpdateFn(() => new Date()),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id)
      .$defaultFn(currentActor)
      .$onUpdateFn(currentActor),
  }
}

function sysDeleted() {
  return {
    sysDeleted: integer('sys_deleted', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
  }
}

// Auth (Better Auth core) -------------------------------------------------------------------

export const user = sqliteTable(
  'user',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    email: text().notNull(),
    emailVerified: integer('email_verified', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    image: text(),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('user_email_unique').on(t.email),
    check('user_email_verified', sql`email_verified IN (0, 1)`),
  ],
)

export const organization = sqliteTable(
  'organization',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    slug: text().notNull(),
    logo: text(),
    metadata: text(),
    createdAt: timestamp('created_at').notNull(),
    // An app column Better Auth never reads or writes: the Issue links URL with {key}.
    issueLinks: text('issue_links'),
  },
  (t) => [uniqueIndex('organization_slug_unique').on(t.slug)],
)

export const team = sqliteTable(
  'team',
  {
    id: text().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    memberCount: integer('member_count').default(0).notNull(),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at'),
  },
  (t) => [
    uniqueIndex('team_organization_id_name_unique').on(t.organizationId, t.name),
    uniqueIndex('team_id_organization_id_unique').on(t.id, t.organizationId),
  ],
)

export const session = sqliteTable(
  'session',
  {
    id: text().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    activeOrganizationId: text('active_organization_id').references(() => organization.id, {
      onDelete: 'set null',
    }),
    // Retained for compatibility; the app does not use an active team.
    activeTeamId: text('active_team_id').references(() => team.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('session_token_unique').on(t.token),
    index('session_user_id_idx').on(t.userId),
  ],
)

export const account = sqliteTable(
  'account',
  {
    id: text().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text(),
    password: text(),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (t) => [
    index('account_user_id_idx').on(t.userId),
    // Better Auth finds an OAuth account by these at each sign-in.
    index('account_provider_id_account_id_idx').on(t.providerId, t.accountId),
  ],
)

// @better-auth/passkey's table. The key credentialID matches the plugin's
// field name, which the Drizzle adapter looks up.
export const passkey = sqliteTable(
  'passkey',
  {
    id: text().primaryKey(),
    name: text(),
    publicKey: text('public_key').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    credentialID: text('credential_id').notNull(),
    counter: integer().notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull(),
    transports: text(),
    createdAt: timestamp('created_at'),
    aaguid: text(),
  },
  (t) => [
    index('passkey_user_id_idx').on(t.userId),
    uniqueIndex('passkey_credential_id_unique').on(t.credentialID),
    check('passkey_backed_up', sql`backed_up IN (0, 1)`),
  ],
)

// @better-auth/api-key's table. The export is named `apikey`, the plugin's model name, which
// the Drizzle adapter looks up; the keys match the plugin's field names.
export const apikey = sqliteTable(
  'api_key',
  {
    id: text().primaryKey(),
    configId: text('config_id').default('default').notNull(),
    name: text(),
    // Always null: apiKeyOptions turns off storing a key's first characters. The column stays
    // because Better Auth refuses to start when the Drizzle schema lacks any field a plugin
    // declares, optional or not.
    start: text(),
    referenceId: text('reference_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    prefix: text(),
    key: text().notNull(),
    refillInterval: integer('refill_interval'),
    refillAmount: integer('refill_amount'),
    lastRefillAt: timestamp('last_refill_at'),
    enabled: integer({ mode: 'boolean' })
      .default(sql`1`)
      .notNull(),
    rateLimitEnabled: integer('rate_limit_enabled', { mode: 'boolean' })
      .default(sql`1`)
      .notNull(),
    rateLimitTimeWindow: integer('rate_limit_time_window'),
    rateLimitMax: integer('rate_limit_max'),
    requestCount: integer('request_count').default(0).notNull(),
    remaining: integer(),
    lastRequest: timestamp('last_request'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
    permissions: text(),
    metadata: text(),
  },
  (t) => [
    index('api_key_reference_id_idx').on(t.referenceId),
    uniqueIndex('api_key_key_unique').on(t.key),
    check('api_key_enabled', sql`enabled IN (0, 1)`),
    check('api_key_rate_limit_enabled', sql`rate_limit_enabled IN (0, 1)`),
  ],
)

export const verification = sqliteTable(
  'verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
)

// Tenancy (Better Auth organizations, app-owned teams) -----------------------------------

export const member = sqliteTable(
  'member',
  {
    id: text().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text().default('member').notNull(),
    createdAt: timestamp('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('member_organization_id_user_id_unique').on(t.organizationId, t.userId),
    index('member_user_id_idx').on(t.userId),
  ],
)

export const teamMember = sqliteTable(
  'team_member',
  {
    id: text().primaryKey(),
    teamId: text('team_id')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // App-managed; Better Auth never reads or writes it.
    role: text({ enum: ['lead', 'member'] })
      .default('member')
      .notNull(),
    membershipKey: text('membership_key'),
    createdAt: timestamp('created_at'),
  },
  (t) => [
    uniqueIndex('team_member_team_id_user_id_unique').on(t.teamId, t.userId),
    uniqueIndex('team_member_membership_key_unique').on(t.membershipKey),
    index('team_member_user_id_idx').on(t.userId),
    check('team_member_role', sql`role IN ('lead', 'member')`),
  ],
)

export const invitation = sqliteTable(
  'invitation',
  {
    id: text().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    role: text(),
    teamId: text('team_id').references(() => team.id, { onDelete: 'set null' }),
    status: text().default('pending').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').notNull(),
  },
  (t) => [index('invitation_organization_id_email_idx').on(t.organizationId, t.email)],
)

// App -----------------------------------------------------------------------------------------

export const userSettings = sqliteTable(
  'user_settings',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id),
    timeZone: text('time_zone').notNull(),
    weekStart: text('week_start', { enum: ['mon', 'sun'] })
      .default('mon')
      .notNull(),
    ...createdAudit(),
    ...updatedAudit(),
    // Added by a later migration, so they follow the audit columns. Text values are
    // validated in the app (src/server/settings/settings.schemas.ts).
    locale: text({ enum: LOCALES }).default('en').notNull(),
    theme: text({ enum: THEMES }).default('system').notNull(),
    timerLayout: text('timer_layout', { enum: TIMER_LAYOUTS }).default('bar').notNull(),
    showSummary: integer('show_summary', { mode: 'boolean' })
      .default(sql`1`)
      .notNull(),
    compactRows: integer('compact_rows', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    appIcon: text('app_icon', { enum: APP_ICON_IDS }).default(DEFAULT_APP_ICON).notNull(),
    // Replaced by sceneCollection and scenePin; kept, unread, until a migration drops it.
    sceneSeason: text('scene_season').default('auto').notNull(),
    sceneBackground: integer('scene_background', { mode: 'boolean' })
      .default(sql`1`)
      .notNull(),
    sceneStrength: text('scene_strength', { enum: SCENE_STRENGTHS }).default('dimmed').notNull(),
    surfaces: text({ enum: SURFACES }).default('glass').notNull(),
    sceneWeather: integer('scene_weather', { mode: 'boolean' })
      .default(sql`1`)
      .notNull(),
    sceneIntro: integer('scene_intro', { mode: 'boolean' })
      .default(sql`1`)
      .notNull(),
    sceneTagline: integer('scene_tagline', { mode: 'boolean' })
      .default(sql`1`)
      .notNull(),
    durationFormat: text('duration_format', { enum: DURATION_FORMATS }).default('clock').notNull(),
    dateFormat: text('date_format', { enum: DATE_FORMATS }).default('dmy').notNull(),
    timeFormat: text('time_format', { enum: TIME_FORMATS }).default('24h').notNull(),
    // Null: guess from the time zone (src/lib/holidays/region.ts).
    country: text({ enum: COUNTRIES }),
    wideTimer: integer('wide_timer', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    compactButtons: integer('compact_buttons', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    sceneCollection: text('scene_collection', { enum: COLLECTION_IDS })
      .default('mountains')
      .notNull(),
    // Null: the calendar picks the collection's image.
    scenePin: text('scene_pin', { enum: IMAGE_IDS }),
    timerView: text('timer_view', { enum: TIMER_VIEWS }).default('list').notNull(),
    calendarWeekend: integer('calendar_weekend', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    // The Events popover's switches (docs/architecture/calendar.md, "Filters").
    showCalendarEvents: integer('show_calendar_events', { mode: 'boolean' })
      .default(sql`1`)
      .notNull(),
    showEventsWithoutGuests: integer('show_events_without_guests', { mode: 'boolean' })
      .default(sql`1`)
      .notNull(),
    showTasks: integer('show_tasks', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    showDeclinedEvents: integer('show_declined_events', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    showHiddenEvents: integer('show_hidden_events', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    copyDurationPattern: text('copy_duration_pattern').default(DEFAULT_COPY_PATTERN).notNull(),
    copyDurationControl: text('copy_duration_control', { enum: COPY_DURATION_CONTROLS })
      .default('text')
      .notNull(),
  },
  () => [
    check('user_settings_week_start', sql`week_start IN ('mon', 'sun')`),
    check('user_settings_show_summary', sql`show_summary IN (0, 1)`),
    check('user_settings_compact_rows', sql`compact_rows IN (0, 1)`),
    check('user_settings_scene_background', sql`scene_background IN (0, 1)`),
    check('user_settings_scene_weather', sql`scene_weather IN (0, 1)`),
    check('user_settings_scene_intro', sql`scene_intro IN (0, 1)`),
    check('user_settings_scene_tagline', sql`scene_tagline IN (0, 1)`),
    check('user_settings_wide_timer', sql`wide_timer IN (0, 1)`),
    check('user_settings_compact_buttons', sql`compact_buttons IN (0, 1)`),
    check('user_settings_calendar_weekend', sql`calendar_weekend IN (0, 1)`),
    check('user_settings_show_calendar_events', sql`show_calendar_events IN (0, 1)`),
    check('user_settings_show_events_without_guests', sql`show_events_without_guests IN (0, 1)`),
    check('user_settings_show_tasks', sql`show_tasks IN (0, 1)`),
    check('user_settings_show_declined_events', sql`show_declined_events IN (0, 1)`),
    check('user_settings_show_hidden_events', sql`show_hidden_events IN (0, 1)`),
  ],
)

export const project = sqliteTable(
  'project',
  {
    id: text().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text().notNull(),
    color: text(),
    archivedAt: timestamp('archived_at'),
    ...createdAudit(),
    ...updatedAudit(),
    ...sysDeleted(),
  },
  (t) => [
    uniqueIndex('project_organization_id_name_unique')
      .on(t.organizationId, t.name)
      .where(sql`sys_deleted = 0`),
    uniqueIndex('project_id_organization_id_unique').on(t.id, t.organizationId),
    check('project_sys_deleted', sql`sys_deleted IN (0, 1)`),
  ],
)

export const projectTeam = sqliteTable(
  'project_team',
  {
    projectId: text('project_id').notNull(),
    teamId: text('team_id').notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    ...createdAudit(),
  },
  (t) => [
    primaryKey({ name: 'project_team_pk', columns: [t.projectId, t.teamId] }),
    foreignKey({
      name: 'project_team_project_fk',
      columns: [t.projectId, t.organizationId],
      foreignColumns: [project.id, project.organizationId],
    }),
    foreignKey({
      name: 'project_team_team_fk',
      columns: [t.teamId, t.organizationId],
      foreignColumns: [team.id, team.organizationId],
    }).onDelete('cascade'),
    index('project_team_organization_id_team_id_idx').on(t.organizationId, t.teamId),
  ],
)

export const timeEntry = sqliteTable(
  'time_entry',
  {
    id: text().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    projectId: text('project_id'),
    description: text().default('').notNull(),
    startedAt: timestamp('started_at').notNull(),
    stoppedAt: timestamp('stopped_at'),
    ...createdAudit(),
    ...updatedAudit(),
    ...sysDeleted(),
    ticket: text(),
    // Added by a later migration. The key of the calendar event the entry was logged from.
    calendarEvent: text('calendar_event'),
  },
  (t) => [
    foreignKey({
      name: 'time_entry_project_fk',
      columns: [t.projectId, t.organizationId],
      foreignColumns: [project.id, project.organizationId],
    }),
    check('time_entry_stopped_after_started', sql`stopped_at IS NULL OR stopped_at > started_at`),
    check('time_entry_sys_deleted', sql`sys_deleted IN (0, 1)`),
    uniqueIndex('time_entry_one_running')
      .on(t.userId)
      .where(sql`stopped_at IS NULL AND sys_deleted = 0`),
    index('time_entry_organization_id_user_id_started_at_idx').on(
      t.organizationId,
      t.userId,
      t.startedAt,
      t.sysDeleted,
      t.stoppedAt,
      t.projectId,
      t.ticket,
    ),
    index('time_entry_organization_id_started_at_idx').on(
      t.organizationId,
      t.startedAt,
      t.sysDeleted,
      t.stoppedAt,
      t.userId,
      t.projectId,
      t.ticket,
    ),
    index('time_entry_project_id_idx').on(t.projectId),
    index('time_entry_organization_id_ticket_started_at_idx').on(
      t.organizationId,
      t.ticket,
      t.startedAt,
    ),
    uniqueIndex('time_entry_user_id_calendar_event_unique')
      .on(t.userId, t.calendarEvent)
      .where(sql`calendar_event IS NOT NULL`),
  ],
)

// Calendars (task 097) ------------------------------------------------------------------------

export const calendarConnection = sqliteTable(
  'calendar_connection',
  {
    id: text().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    provider: text({ enum: CALENDAR_PROVIDERS }).notNull(),
    accountId: text('account_id').notNull(),
    accountEmail: text('account_email').notNull(),
    // Encrypted (src/server/calendar/tokens.server.ts).
    accessToken: text('access_token').notNull(),
    refreshToken: text('refresh_token').notNull(),
    accessTokenExpiresAt: timestamp('access_token_expires_at').notNull(),
    scope: text().notNull(),
    status: text({ enum: CALENDAR_CONNECTION_STATUSES }).default('connected').notNull(),
    ...createdAudit(),
    ...updatedAudit(),
  },
  (t) => [
    uniqueIndex('calendar_connection_user_id_provider_account_id_unique').on(
      t.userId,
      t.provider,
      t.accountId,
    ),
  ],
)

export const calendarSource = sqliteTable(
  'calendar_source',
  {
    id: text().primaryKey(),
    connectionId: text('connection_id')
      .notNull()
      .references(() => calendarConnection.id, { onDelete: 'cascade' }),
    providerCalendarId: text('provider_calendar_id').notNull(),
    name: text().notNull(),
    color: text(),
    isPrimary: integer('is_primary', { mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    shown: integer({ mode: 'boolean' })
      .default(sql`0`)
      .notNull(),
    autoTrackOrganizationId: text('auto_track_organization_id').references(() => organization.id, {
      onDelete: 'set null',
    }),
    autoTrackSince: timestamp('auto_track_since'),
    ...createdAudit(),
    ...updatedAudit(),
  },
  (t) => [
    check('calendar_source_is_primary', sql`is_primary IN (0, 1)`),
    check('calendar_source_shown', sql`shown IN (0, 1)`),
    uniqueIndex('calendar_source_connection_id_provider_calendar_id_unique').on(
      t.connectionId,
      t.providerCalendarId,
    ),
  ],
)

// A key the user hid: an occurrence's, or a series' for its every meeting. Showing it again
// deletes the row.
export const calendarHiddenEvent = sqliteTable(
  'calendar_hidden_event',
  {
    id: text().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    eventKey: text('event_key').notNull(),
    ...createdAudit(),
  },
  (t) => [uniqueIndex('calendar_hidden_event_user_id_event_key_unique').on(t.userId, t.eventKey)],
)
