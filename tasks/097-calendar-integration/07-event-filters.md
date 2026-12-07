# 097.07: Event filters

Status: done

An Events popover in the calendar's toolbar, and the View popover in the list, let the user
turn off kinds of event: all of them, those without guests, declined ones, and hidden ones.
The design is approved: `prototypes/calendar-hiding.html` ("Hiding calendar events" in
`prototypes/README.md`). A user asked on 2026-12-02 for her Google Tasks to stay out: a
Workspace calendar passes a timed task as focus time, shown as free, without guests.

## Initial ideas

- **Guests.** `CalendarEvent` gains `guests`: someone besides the user is invited. The
  Google adapter reads it from `attendees`, which it already asks for. The popover says
  "Only you, no guests" for such an event, in place of the user's answer.
- **Settings.** Four user settings, saved at once like the View popover's: Show calendar
  events (on), Events without guests (on), Declined events (off), Hidden events (off).
  Declined events off by default changes what users see today; the prototype chose it.
- **What each leaves out.** Events without guests off leaves out timed events and focus time
  without guests; all-day events, out of office, and working locations stay, since they
  frame the day. Auto-track skips what this switch leaves out: `skipReason` answers
  `without_guests`, ready for 097.04, which isn't built yet. Hidden events on draws hidden
  events (097.06) faded, in italics, with an eye-off icon; the list leaves them out either
  way.
- **The button** names how many of the week's events it leaves out, "Events · 25 not shown",
  so a filter isn't forgotten.
- **Log meetings** lists what the calendar shows and names what it leaves out: "Left out by
  your Events settings: 3 hidden events." Reworded on 2026-12-07 from the prototype's "Not
  listed, as in your calendar", which could read as Google Calendar.
- Resolved by task 097.08: Google passes a timed task as free focus time, so a Tasks switch
  followed. Before that: whether Google marks a task apart from focus time the user booked.
  Decided on 2026-12-07 to build the four switches only, with no Tasks switch. Google's `eventType`
  values are `default`, `birthday`, `focusTime`, `fromGmail`, `outOfOffice`, and
  `workingLocation`; the Events resource names no field for tasks, and `source` is a URL
  only the creator sees
  ([Events reference](https://developers.google.com/workspace/calendar/api/v3/reference/events),
  [Event types](https://developers.google.com/workspace/calendar/api/guides/event-types)).
  The Tasks API keeps tasks apart, so the docs don't say what `events.list` returns for a
  timed task on a Workspace calendar, and a free event without guests can be a focus
  session the user booked. Still to do, with the maintainer's live data: create one timed
  task and one focus session booked by hand on the same calendar, and read both with
  `events.list` without the adapter's `eventTypes` and `fields` (either can hide a
  difference). If the task is absent, that answers it for that calendar. If both appear,
  look for a documented field that tells them apart before adding a Tasks switch.

## Outcome

Built on 2026-12-07. Migration `20261207163955_add_user_settings_event_filters` adds
`show_calendar_events`, `show_events_without_guests`, `show_declined_events`, and
`show_hidden_events` to `user_settings`. `docs/architecture/calendar.md` ("Filters")
describes them.

- In the list, the switches are in the View popover under "Calendar events", and View
  settings counts this week up to today with a badge on its gear, so the Timer page's header
  keeps task 098's buttons. An Events button in the header was tried first and dropped on
  2026-12-07, since it undid task 098.
- Below 640 px, the calendar toolbar's button shows only its icon and the count, so the
  toolbar keeps Log meetings and Weekend on one row.
- The popover links to "Manage calendars in Settings", not "Calendars and auto-track", since
  auto-track isn't built.
- The Hidden events hint counts what the user hid this week, as the API answers only the
  read range's hidden keys.
- Also fixed: Undo right after Hide could send Show again before Hide reached the server,
  leaving the event hidden; writes to one key now go out in order.

Checked on 2026-12-07 in Chrome (Playwright) against the dev app as Mia Engineer with a
fake calendar, at 1440 and 390 px, light and dark: each switch in the calendar and the
list, the button's count, Log meetings' not-listed line, Show again of a meeting and of a
series with Hidden events on (also after a reload), "Only you, no guests", and the
settings after a reload, with no browser errors and no sideways scrolling.

The View popover's switches and its gear's count were checked the same way on 2026-12-07,
at 1440 px light and dark, with Compact buttons, and at 390 px, where the popover scrolls
inside the room below its button.

## Acceptance criteria

- [x] The adapter sets `guests`, with a test
- [x] A migration adds the four settings, and the datamodel shows them
- [x] The Events popover switches each in the calendar's toolbar, and the View popover in the
      list, and their buttons count what the week leaves out
- [x] Each switch leaves out what it names in the calendar and Log meetings, which says what
      it left out
- [x] Auto-track skips events without guests while that switch is off (`skipReason`, which
      097.04 inherits)
- [x] `docs/architecture/calendar.md` describes the filters
- [x] Tests cover each filter, the context events kept, and the count
