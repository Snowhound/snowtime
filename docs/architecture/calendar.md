# Calendar integration

A user connects a Google account, picks which of its calendars to show, and logs their
events as time entries (task 097). The product decisions, the provider-neutral design, the
data model, and why calendar access is its own connection are in the
[task README](../../tasks/097-calendar-integration/README.md#decisions). This page records
how the connection and logging work (subtask 02, 2026-11-03), hiding events (subtask 06,
2026-12-07), the Events popover's filters (subtask 07, 2026-12-07), and tasks (subtask 08,
2026-12-08).

## Connecting

`src/server/calendar/` holds the domain. Its routes and schemas name no provider. Each
provider's adapter (`providers/google.server.ts`) is the only code that knows its endpoints
and field names.

- The flow is OAuth 2.0 with PKCE. `connectCalendar` answers the consent URL with a state
  that carries the user, the PKCE verifier, the page to return to, and an expiry 10 minutes
  out, sealed with AES-GCM. The server stores nothing until the user comes back.
- Google redirects to the app page `/calendar/callback`, not to the API. The page POSTs the
  code and state to `finishCalendarConnection`, which exchanges the code. This keeps the
  rule that a GET only reads (`README.md`, "Application rules"). The rule refuses a state
  sealed for another user or past its expiry with `calendar_state_invalid`. If the user
  unticked a scope on the consent page, the rule revokes the token and refuses with
  `calendar_scopes_missing`.
- The account is the primary calendar: its id is the account's address, so the two calendar
  scopes are enough and Snowtime doesn't ask for the user's profile. A new connection shows
  only the primary calendar. Connecting the same account again keeps the user's choices and
  adds or removes calendars to match the provider.
- Disconnecting revokes the refresh token at the provider when it can, and deletes the
  connection and its sources whether or not the revoke succeeds.

## Tokens

`tokens.server.ts` seals tokens and states with AES-GCM under a key that HKDF-SHA256 derives
from `BETTER_AUTH_SECRET`, with a separate key per purpose. No API answer carries a token.
Rotating the secret makes stored tokens unreadable, so users reconnect.

Before a read, the server refreshes an access token that expires within 60 seconds. When
the provider refuses the refresh, the connection's status becomes `reconnect`. Its events
are then left out, and Settings and the timer say to reconnect. A provider that doesn't
answer is `503 calendar_provider_unavailable`, and the connection stays as it is.

## Reading events

`listCalendarEvents` is a `POST` marked `reads`, for a range of at most 93 days. It answers
the shown calendars' events, each connection's status, `logs`: the user's entries in any
organization, deleted ones included, that carry one of the events' keys, and `hidden`: the
keys the user hid among the events' own and their series' (see "Hiding"). The browser
caches the answer per organization and range for a minute (`calendarEventsQuery`) and
reads it again after a log or an Undo.

An event is logged here when a loaded entry carries its key, or when a log in this
organization does. The week calendar draws a logged event as its entry only. The list
shows a started meeting that isn't logged, or whose entry was deleted, as a row among its
day's entries (Bar and Focus layouts; Table shows none).

An event's `guests` says whether someone besides the user is invited. The Google adapter
sets it when `attendees` lists someone who isn't the user's own calendar (`self`) or a room
(`resource`), or when Google marks the list shortened (`attendeesOmitted`); `events.list`
asks for those three fields. An event without guests is time the user blocked for
themselves, such as focus time; a Workspace calendar showed a Google Task with a time as
focus time, shown as free, without guests (2026-12-07), though what `events.list` returns
for one is open (see "Filters"). The popover says "Only you, no guests" for a timed event
or focus time without guests, in place of the user's answer.

## Logging

Logging is `createEntries`, whose entries each carry their own description, ticket,
project, and `calendarEvent` key, so one save is one Undo for up to 100 meetings. Inside the
transaction, `claimCalendarEvents` refuses a key used twice in the call or already on a live
entry of the user, in any organization, with `409 calendar_event_logged`. A key on a deleted
entry moves to the new one, because the user asked to log the event again. The partial
unique index on (`user_id`, `calendar_event`) settles a race between two tabs: the second
insert fails, and the rule answers the same 409.

A meeting's project starts as that of the user's latest loaded entry with the same
description, if that project is active; the popover and the dialog let the user change it.
A meeting under way logs to its scheduled end, or to now with **Log until now** when it
ended early. Undo sits where the user acted: on the new entry's row after a log from a
meeting's row or popover in the list, until the next change; and in the calendar's status
line, also after the Log meetings dialog, which only the calendar's toolbar opens. Deleting
a logged meeting's entry, or undoing its log, reads the events again, so the meeting shows
to log anew.

An all-day event logs only on request, as 8 hours from 09:00 on each day it covers. An
event that covers several days skips weekends and the user's public holidays. Each day's
key is the event's key plus `:<date>`, so each day is logged once.

Google keeps a day off as an out-of-office event from midnight to midnight, not as an
all-day event, so the calendar labels such a span "All day" rather than "00:00–00:00".

## Hiding

A user hides an event they won't log, or every meeting of its series, so the Timer page
stops showing it (design: `prototypes/calendar-hiding.html`). `calendar_hidden_event` holds
one row per hidden key and user: the key of an occurrence, or of a series, as the adapter
builds it. A series key hides the series' meetings to come too. Like
`time_entry.calendar_event`, a row records what the user did and stores no event, so events
are still read, not stored. Hiding is per user, not per organization, because a hidden event
is time the user won't log anywhere. Disconnecting keeps the rows, as entries keep their
keys.

- `hideCalendarEvent` (`POST /calendar/events/hide`) and `showCalendarEvent`
  (`POST /calendar/events/show`) each take one key and change nothing when the key is
  already in that state. They are user routes, like connecting, and app-only. The key isn't
  checked against the user's calendars: it names no one else's data.
- `listCalendarEvents` keeps hidden events in its answer and lists their keys in `hidden`.
  The client decides what to draw (`hiddenAs` in `calendar.schemas.ts` tells a key hidden
  as itself from one hidden with its series), so a view that shows hidden events (subtask
  07's Hidden events) needs no second read.
- A hidden event isn't drawn in the week calendar or the list and isn't listed in Log
  meetings, unless Hidden events is on (see "Filters"). `skipReason` gives it the `hidden`
  reason, ready for auto-track (subtask 04) to leave it out. Logging it by hand from its
  popover still works where it shows.
- The popover's Hide hides a one-off at once; for a series it asks for **This meeting** or
  **Every meeting in the series**. A hidden event's popover says so and offers **Show
  again**. In the list, a meeting's row has a Hide icon button after Log, and the hidden
  meeting's row keeps its place as "Hid “title”." with Undo, and for one meeting of a series
  **Hide every meeting in the series**, until the next change. Undo sits where the user
  acted, as logging's does: the calendar's status line, or the list's row.
- Hiding and showing update every cached read of events at once, in each organization, and
  read the events again after. The writes to one key go out one after another
  (`inOrder` in `src/features/timer/meetings/queries.ts`): Undo right after Hide would
  otherwise send Show again while Hide is on its way, and if Show reached the database
  first it would remove nothing, so the event would stay hidden.

## Filters

The Events popover in the calendar's toolbar turns kinds of event off (design:
`prototypes/calendar-hiding.html`). Its five switches are user settings in `user_settings`,
saved at once like the View popover's:

| Setting               | Column                       | Default | Off leaves out                             |
| --------------------- | ---------------------------- | ------- | ------------------------------------------ |
| Show calendar events  | `show_calendar_events`       | on      | every event, in the calendar and the list  |
| Events without guests | `show_events_without_guests` | on      | timed events and focus time without guests |
| Tasks                 | `show_tasks`                 | off     | tasks with a time (see "Tasks")            |
| Declined events       | `show_declined_events`       | off     | events the user declined                   |
| Hidden events         | `show_hidden_events`         | off     | the events the user hid                    |

- All-day events, out of office, and working locations frame the day rather than fill it,
  so Events without guests keeps them; only hiding removes one. Declined events is off by
  default, so declined events that showed before the setting existed no longer do; the
  approved design chose that.
- Only the Tasks switch governs tasks; Events without guests leaves them be. Tasks is off by
  default, as the user who asked for it wanted: tasks are planned work, not meetings to log.
  Like Declined events, that changes what users see: tasks that showed as focus time before
  the setting existed no longer do.
- `leftOut` in `src/features/timer/meetings/meetings.ts` gives the reason a switch leaves an
  event out, and `createMeetingState().shownEvents()` draws the rest. The filters run on the
  client: `listCalendarEvents` answers every event of the shown calendars, hidden ones
  included, so turning a switch needs no second read.
- Hidden events on draws hidden events faded and in italics, with an eye-off icon in place
  of their kind's, so their popover can show them again. The list leaves hidden events out
  either way, because its rows ask the user to log.
- The list has no toolbar, and the Timer page's header keeps task 098's List | Calendar, Add
  entry, and View settings. So in List view with a calendar connected, the View popover
  holds the same switches under "Calendar events" (`EventFilterFields` in
  `events-popover.tsx`); in Calendar view it leaves them to the toolbar's Events popover.
- The Events button names how many events of the shown week the switches leave out,
  "Events · 25 not shown", so a filter isn't forgotten. Below 640 px it shows only its icon
  and the count. In the list, View settings counts this week up to today, the part the list
  shows: a badge on its gear, and its name and tooltip "View settings, 25 events not shown",
  with or without Compact buttons. With Show calendar events off the count is every event.
  Events already logged here don't count.
- Log meetings lists what the calendar would show, so the guests, declined, and hidden
  switches apply there too, and names what they leave out of its range: "Left out by your
  Events settings: 3 hidden events." Show calendar events doesn't apply, since the user
  opened the dialog to log.
- `skipReason` gives an event the `without_guests` reason while Events without guests is
  off, so what the calendar leaves out isn't logged behind the user's back either. It gives
  a task the `task` reason with the Tasks switch on or off, as it does focus time. The rules
  are ready for auto-track (subtask 04), which isn't built yet.

## Tasks

The Google adapter maps focus time shown as free to the kind `task`, and focus time shown as
busy stays `focus_time` (`kindOf` in `providers/google.server.ts`). The calendar draws a task
with a circle-check icon, and its popover says "Task" in place of the guests line.

The signal is undocumented. On 2026-12-07, in the maintainer's Workspace calendar in
production, a Google task with a time came from `events.list` as `eventType: focusTime` with
`transparency: transparent`, and focus time the user booked came as `focusTime`, opaque.
Google's own dialogs say "Free" for the task and "Busy" for the focus session. Google's docs
don't mention tasks: the `eventType` values are `default`, `birthday`, `focusTime`,
`fromGmail`, `outOfOffice`, and `workingLocation`, and the focus-time guide says focus time
is created opaque
([Events reference](https://developers.google.com/workspace/calendar/api/v3/reference/events),
[Event types](https://developers.google.com/workspace/calendar/api/guides/event-types)).

- A user who marks their own focus time free sees it counted as a task, behind the Tasks
  switch.
- If Google changes how it passes tasks, they show as focus time again, under Events
  without guests. The adapter test pins the mapping, not Google's behavior.
