# 097.07: Event filters

Status: todo

An Events popover in the calendar's toolbar and the list's header lets the user turn off
kinds of event: all of them, those without guests, declined ones, and hidden ones. The
design is approved: `prototypes/calendar-hiding.html` ("Hiding calendar events" in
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
  frame the day. Auto-track skips what this switch leaves out. Hidden events on draws hidden
  events (097.06) faded, in italics, with an eye-off icon; the list leaves them out either
  way.
- **The button** names how many of the week's events it leaves out, "Events · 25 not shown",
  so a filter isn't forgotten.
- **Log meetings** lists what the calendar shows and names what it leaves out: "Not listed,
  as in your calendar: 3 hidden events."
- Open: whether Google marks a task apart from focus time the user booked. Compare both raw
  events before building; if a field tells them apart, the adapter maps tasks to their own
  kind, and the popover gets a Tasks switch.

## Acceptance criteria

- [ ] The adapter sets `guests`, with a test
- [ ] A migration adds the four settings, and the datamodel shows them
- [ ] The Events popover switches each, in the calendar's toolbar and the list's header, and
      its button counts what the week leaves out
- [ ] Each switch leaves out what it names in the calendar and Log meetings, which says what
      it left out
- [ ] Auto-track skips events without guests while that switch is off
- [ ] `docs/architecture/calendar.md` describes the filters
- [ ] Tests cover each filter, the context events kept, and the count
