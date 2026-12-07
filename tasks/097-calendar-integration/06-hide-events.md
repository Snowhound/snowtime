# 097.06: Hide events

Status: done

A user hides a calendar event they won't log, or every meeting of its series, so it stops
showing on the Timer page and isn't offered for logging. The design is approved:
`prototypes/calendar-hiding.html` ("Hiding calendar events" in `prototypes/README.md`). A
user asked on 2026-12-02 to dismiss events, since nothing could remove them.

## Initial ideas

- **Storage.** A table of hidden keys per user: `user_id`, `key`, `created_at`, unique on
  (`user_id`, `key`). Built as `calendar_hidden_event`, whose key column is `event_key`. The key is an occurrence's or a series' key as the adapter builds it,
  so a series key hides its meetings to come too. Per user, not per organization: a hidden
  event is time the user won't log anywhere. Like `time_entry.calendar_event`, it records
  what the user did and stores no event, so "Events are read, not stored" holds; say so in
  `docs/architecture/calendar.md`. Disconnecting keeps the rows, as it keeps logged keys.
- **The calls.** Hide and show again, each taking one key. `listCalendarEvents` answers the
  hidden keys in its range's events, and the client decides what to draw, so turning on
  Hidden events (097.07) needs no second read.
- **Where it applies.** A hidden event isn't drawn, listed in Log meetings, or auto-tracked
  (097.04 skips it). Logging one by hand from its popover still works.
- **The popover.** Hide at the start of the footer: a one-off hides at once; a series opens a
  menu, This meeting or Every meeting in the series. A hidden event's popover says so and
  offers Show again. Every event can be hidden, all-day and out of office included.
- **The list.** A meeting's row gets a Hide icon button after Log. The row keeps its place as
  "Hid “title”." with Undo, plus Hide every meeting in the series for a series, until the
  next change.
- **Undo** sits where the user acted, as logging's does: the calendar's status line, or the
  list's row.

## Acceptance criteria

- [x] A migration adds the table, and the datamodel shows it
- [x] Routes, client functions, schemas, and conformance tests for hide and show again, per
      `AGENTS.md`; `listCalendarEvents` answers the hidden keys
- [x] The popover hides a one-off, a meeting of a series, or the series, and shows a hidden
      event again
- [x] The list's row hides its meeting, with Undo and the series offer in its place
- [x] Hidden events aren't drawn, listed in Log meetings, or auto-tracked (`skipReason`
      answers `hidden`, which auto-track inherits once 097.04 builds it)
- [x] `docs/architecture/calendar.md` and `docs/api.md` describe hiding
- [x] Tests cover hiding by occurrence and by series, Undo, and that a hidden event is left
      out of Log meetings
