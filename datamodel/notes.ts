// The hand-written part of the diagram: table groups and notes. datamodel/generate-dbml.ts
// reads everything else (columns, types, keys, indexes, references) from src/db/schema.ts.
//
// The generator adds these on its own, so leave them out of the notes here: ON DELETE
// rules, partial index WHERE clauses, and which composite foreign key a column is part of.
// Notes are plain text without apostrophes (the ChartDB converter reads single-quoted
// strings only).

export const projectNote = `
Data model for Snowtime on Turso (libSQL/SQLite).

Auth, organizations, members, and invitations use Better Auth. The app owns team
rules and stores invitation team choices; their tables retain the inherited shape.
The tracking and settings tables are owned by the app.`

export interface Group {
  name: string
  color: string
  // Section heading and comment lines above the group's tables.
  title: string
  comment?: string[]
  tables: string[]
}

// Every table belongs to one group; the generator warns about any that does not.
export const groups: Group[] = [
  {
    name: 'auth',
    color: '#BAB0AC',
    title: 'Auth (Better Auth core, passkey and API key plugins)',
    tables: ['user', 'session', 'account', 'passkey', 'api_key', 'verification'],
  },
  {
    name: 'tenancy',
    color: '#4E79A7',
    title: 'Tenancy (Better Auth organizations, app-owned teams)',
    tables: ['organization', 'member', 'team', 'team_member', 'invitation'],
  },
  {
    name: 'tracking',
    color: '#59A14F',
    title: 'App',
    comment: [
      'Audit columns (see datamodel/README.md): created_*/updated_* on mutable tables,',
      'created_* only on insert-and-delete link tables, sys_deleted on entities users delete.',
    ],
    tables: ['user_settings', 'project', 'project_team', 'time_entry'],
  },
  {
    name: 'calendar',
    color: '#F28E2B',
    title: 'Calendar (task 097)',
    comment: [
      'A user connects calendar accounts; events are read from the provider and never stored.',
    ],
    tables: ['calendar_connection', 'calendar_source', 'calendar_hidden_event'],
  },
]

// Notes for the audit columns of every app-owned table (those with created_by). A table's
// own column note replaces them.
export const auditNotes: Record<string, string> = {
  created_at: 'Audit. Epoch ms, set by the database.',
  created_by: 'Audit. Acting user, set by the app per request.',
  updated_at: 'Audit. Set by the app on update; trigger fallback.',
  updated_by: 'Audit. Acting user of the last change, set by the app.',
  sys_deleted:
    'Audit. Logical delete, CHECK 0 or 1. Deleted rows are excluded everywhere, reports included.',
}

export interface TableNotes {
  note?: string
  columns?: Record<string, string>
  // By index name, as in schema.ts.
  indexes?: Record<string, string>
}

export const tables: Record<string, TableNotes> = {
  user: {
    note: 'Better Auth user. One row per human, shared across organizations.',
    columns: {
      id: 'UUIDv7.',
      name: 'Display name.',
      email: 'Sign-in email, stored lowercased.',
      email_verified: 'Boolean.',
      image: 'Avatar URL.',
      created_at: 'Epoch ms, UTC.',
      updated_at: 'Epoch ms, UTC.',
    },
  },
  session: {
    note: 'Better Auth session. Carries the active organization; server functions scope queries to the organization named by the caller.',
    columns: {
      token: 'Session token held in the cookie.',
      expires_at: 'Epoch ms, UTC.',
      active_organization_id:
        'Organization plugin. The tenant every query in this session is scoped to.',
      active_team_id: 'Unused legacy team field, retained to avoid a session-table rebuild.',
    },
  },
  account: {
    note: 'Better Auth credential or linked provider. Email/password sign-in stores the password hash here.',
    columns: {
      account_id: 'Identifier at the provider; equals user_id for the credential provider.',
      provider_id: 'credential, or an OAuth provider id.',
      password: 'Password hash, credential provider only.',
    },
  },
  api_key: {
    note: 'API key plugin (@better-auth/api-key). A personal key for the /api/v1 routes (task 093); it reaches no other route.',
    columns: {
      reference_id: 'The user who owns the key.',
      key: 'Hash of the key. The key itself is shown once, at creation, and never stored.',
      start:
        'Always null: the plugin is set not to store the first characters. Kept because Better Auth refuses to start without any field a plugin declares.',
      permissions: 'JSON of scopes, read and optionally write, as {"api": [...]}.',
      expires_at: 'Null when the user chose no expiry.',
      last_request: 'Last use, saved at most once a minute and shown in Settings.',
      request_count:
        'Always 0: the API counts requests per key in the rate-limit store. Kept because the plugin writes it when it creates a key.',
    },
  },
  passkey: {
    note: 'Passkey plugin (@better-auth/passkey). A WebAuthn credential a signed-in user registered; sign-in looks it up by credential_id.',
    columns: {
      name: 'Label the user gave it.',
      public_key: 'COSE public key, base64.',
      credential_id: 'WebAuthn credential id, base64url.',
      counter: 'Signature counter, checked against replayed assertions.',
      device_type: 'singleDevice or multiDevice.',
      backed_up: 'Boolean. Synced by the platform, e.g. iCloud Keychain.',
      transports: 'Comma-separated, e.g. internal,hybrid.',
      created_at: 'Epoch ms, UTC.',
      aaguid: 'Authenticator model id.',
    },
  },
  verification: {
    note: 'Better Auth one-time values: email verification, password reset.',
    columns: {
      identifier: 'What the value verifies, e.g. an email address.',
    },
  },
  organization: {
    note: 'Tenant. Every app-owned table carries organization_id and every query filters by it.',
    columns: {
      slug: 'URL-safe handle.',
      metadata: 'Plugin-defined JSON. Not used by the app.',
      issue_links:
        'App-managed. Issue links: an https:// URL with {key}, which ticket chips link to. Null for plain labels. Better Auth never reads or writes it.',
    },
  },
  member: {
    note: 'A user in an organization. A user can be a member of several organizations.',
    columns: {
      role: 'owner, admin, member (plugin defaults). No CHECK: the plugin can store several roles comma-separated.',
    },
  },
  team: {
    note: 'A group of members within an organization. Groups people for access and reporting; it owns no data.',
    columns: {
      member_count: 'Maintained by the teams domain when members join or leave.',
    },
    indexes: {
      team_id_organization_id_unique:
        'Target of composite foreign keys, so rows pointing at a team cannot name another organization.',
    },
  },
  team_member: {
    note: 'A user in a team. A member can be in several teams of the same organization.',
    columns: {
      role: 'CHECK: lead, member. A lead reads and reports on the time of the team. The teams domain owns memberships; new rows default to member.',
      membership_key: 'Legacy Better Auth dedupe key. New app memberships leave it null.',
    },
  },
  invitation: {
    note: 'Pending invitation to an organization, optionally into a team.',
    columns: {
      email: 'Invitee address, lowercased.',
      role: 'Organization role granted on acceptance.',
      team_id: 'Team joined on acceptance, if any.',
      status: 'pending, accepted, rejected, canceled.',
    },
  },
  user_settings: {
    note: 'Per-user settings, one row per user, shared across organizations and devices. Created on first sign-in with the time zone and language of the browser. Lives as long as the user, so no sys_deleted.',
    columns: {
      time_zone: 'IANA zone, e.g. Europe/Tallinn. Drives display and report day/week boundaries.',
      week_start: 'CHECK: mon, sun.',
      locale:
        'UI language: en, et. Set from the browser on first sign-in; validated in the app, no CHECK.',
      theme:
        'system, light, dark. The server renders the theme class from it. Validated in the app, no CHECK.',
      timer_layout: 'bar, focus, table. Validated in the app, no CHECK.',
      show_summary: 'Boolean 0/1 (CHECK). Whether the timer page shows the summary.',
      compact_rows: 'Boolean 0/1 (CHECK), default 0. Whether the timer shows entry rows compact.',
      app_icon:
        'Brand concept 01 to 12 (src/lib/app-icon.ts), default 02. Header mark and favicon. Validated in the app, no CHECK.',
      scene_season:
        'Replaced by scene_collection and scene_pin (task 062) and no longer read; a later migration drops it.',
      scene_collection:
        'mountains (default), coast, countryside: the images the background follows through the year (src/lib/scene/images.ts). Validated in the app, no CHECK.',
      scene_pin:
        'An image id in scene_collection, or null to follow the calendar. The season of the image picks the tagline. Validated in the app, no CHECK.',
      scene_background: 'Boolean 0/1 (CHECK). Whether the collection image shows behind the pages.',
      scene_strength:
        'dimmed, full: how much page color covers the image. Validated in the app, no CHECK.',
      surfaces:
        'glass, solid: whether cards let the image show through. Validated in the app, no CHECK.',
      scene_weather: 'Boolean 0/1 (CHECK). Whether the weather effect of the image runs.',
      scene_intro: 'Boolean 0/1 (CHECK). Whether the intro plays on first visit and once a season.',
      scene_tagline: 'Boolean 0/1 (CHECK). Whether signed-in pages show the tagline by the title.',
      duration_format:
        'clock (11:10), units (11h 10m). How durations show; exports keep their own. Validated in the app, no CHECK.',
      date_format:
        'dmy (30.09.2026), mdy (09/30/2026), default dmy. Numeric dates. Validated in the app, no CHECK.',
      time_format:
        '24h, 12h, default 24h. Clock times and the time picker. Validated in the app, no CHECK.',
      country:
        'EE, US, other, or null to guess from time_zone (src/lib/holidays/region.ts). Whose public holidays the taglines skip. Validated in the app, no CHECK.',
      wide_timer:
        'Boolean 0/1 (CHECK), default 0. Wide page: the timer page up to 88rem, with a Ticket column in the rows.',
      compact_buttons:
        'Boolean 0/1 (CHECK), default 0. The view switch and Add entry in the Timer page header show as icons, named by tooltips.',
      timer_view:
        'list, calendar, default list. The Timer page shows entries as a list or a week calendar. Validated in the app, no CHECK.',
      calendar_weekend:
        'Boolean 0/1 (CHECK), default 0. The calendar shows Saturday and Sunday even when they have no time.',
      show_calendar_events:
        'Boolean 0/1 (CHECK), default 1. The Timer page shows calendar events at all: the first switch of the Events popover.',
      show_events_without_guests:
        'Boolean 0/1 (CHECK), default 1. Timed events and focus time that invite no one else show, and auto-track logs them. All-day events, out of office, and working locations show either way.',
      show_tasks:
        'Boolean 0/1 (CHECK), default 0. Tasks with a time from the calendar show. Auto-track never logs them.',
      show_declined_events: 'Boolean 0/1 (CHECK), default 0. Events the user declined show.',
      show_hidden_events:
        'Boolean 0/1 (CHECK), default 0. The events the user hid (calendar_hidden_event) show faded in the calendar, to show again. The list leaves them out either way.',
    },
  },
  project: {
    note: 'Owned by the organization. Visible to the whole organization unless assigned to teams.',
    columns: {
      id: 'UUIDv7, generated on the client.',
      color: 'Hex color for the UI, e.g. #4E79A7.',
      archived_at:
        'Epoch ms. Domain lifecycle, not deletion: archived projects take no new entries but stay in history and reports.',
    },
    indexes: {
      project_organization_id_name_unique: 'A deleted project frees its name.',
      project_id_organization_id_unique:
        'Target of composite foreign keys, so rows pointing at a project cannot name another organization.',
    },
  },
  project_team: {
    note: 'Assigns a project to a team. A project with no rows here is available to everyone in the organization. Rows are inserted and deleted, never updated, so only created_* audit columns.',
    columns: {
      team_id: 'Deleting a team cascades to its project assignments.',
      organization_id:
        'Tenant key. The composite foreign keys to project and team make it equal the organization of both.',
    },
  },
  time_entry: {
    note: 'A span of tracked time. A row with stopped_at null is the running timer; elapsed time is computed on the client and never written periodically.',
    columns: {
      id: 'UUIDv7, generated on the client so optimistic updates keep a stable key.',
      user_id:
        'Whose time this is. May differ from created_by when an admin adds an entry for someone.',
      project_id: 'Optional. Keeps the entry in the organization of its project.',
      description: 'What was worked on.',
      started_at: 'Epoch ms, UTC.',
      stopped_at: 'Epoch ms, UTC. CHECK stopped_at > started_at. Null while running.',
      ticket:
        'Optional ticket key, such as NBW-412, found in the description when it is committed. One per entry. Format checked in the app.',
      calendar_event:
        'Key of the calendar event the entry was logged from, such as google:<calendar>:<event>, plus :<date> for an all-day event logged as a day. References no table, so it outlives the connection.',
    },
    indexes: {
      time_entry_one_running: 'At most one running timer per user across all organizations.',
      time_entry_organization_id_user_id_started_at_idx: 'Own entry list and per-member reports.',
      time_entry_organization_id_started_at_idx: 'Organization-wide reports by time range.',
      time_entry_organization_id_ticket_started_at_idx:
        'Entries for one ticket within a report range.',
      time_entry_user_id_calendar_event_unique:
        'An event is logged once per user, across organizations. Covers deleted rows, so a deleted log stays deleted until the user logs the event again.',
    },
  },
  calendar_connection: {
    note: 'A user link to a calendar provider account, with its own OAuth flow; not a sign-in method. Deleted physically on disconnect, after the token is revoked.',
    columns: {
      provider: 'google. Routes and schemas name no provider.',
      account_id: 'The provider account id; for Google, the primary calendar id.',
      account_email: 'Shown in Settings.',
      access_token:
        'Encrypted, AES-GCM with a key derived from BETTER_AUTH_SECRET. Never in an API answer.',
      refresh_token: 'Encrypted as access_token.',
      access_token_expires_at: 'Epoch ms, UTC. Refreshed a minute before.',
      scope: 'Scopes the provider granted.',
      status: 'connected, or reconnect once the provider refused a refresh.',
    },
    indexes: {
      calendar_connection_user_id_provider_account_id_unique:
        'One connection per user and provider account.',
    },
  },
  calendar_source: {
    note: 'A calendar of a connection. Deleted with its connection.',
    columns: {
      provider_calendar_id: 'The calendar id at the provider.',
      shown: 'Boolean. Its events show in the timer. A new connection shows its primary calendar.',
      is_primary: 'Boolean. The account primary calendar.',
      auto_track_organization_id:
        'Null while auto-track is off (subtask 097.04). One organization per calendar.',
      auto_track_since: 'Epoch ms, UTC. When auto-track was switched on.',
    },
    indexes: {
      calendar_source_connection_id_provider_calendar_id_unique: 'One row per calendar.',
    },
  },
  calendar_hidden_event: {
    note: 'An event key the user hid (subtask 097.06), in every organization. Stores no event. Deleted physically when the user shows it again; kept on disconnect, as entries keep their keys.',
    columns: {
      event_key:
        'An occurrence key, such as google:<calendar>:<event>, or a series key, which hides its meetings to come too. References no table.',
    },
    indexes: {
      calendar_hidden_event_user_id_event_key_unique: 'A key is hidden once per user.',
    },
  },
}
