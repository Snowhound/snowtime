# Timer and settings

## Timer calendar

The Timer page shows the user's entries as a list by day or as a week calendar
(task 069; `prototypes/README.md`, "Timer calendar"). The calendar replaces the entry list and the summary;
the timer bar stays. Its code is in `src/features/timer/calendar/`, with the time math in
`week-grid.ts`.

- Settings: `timer_view` (`list` or `calendar`, default `list`) is the header's List | Calendar
  switch, so the page opens the way the user left it. `calendar_weekend` (default off) is the
  toolbar's Weekend toggle; a week with weekend time shows the weekend anyway. Show summary
  applies to the list only, so the View popover hides it in Calendar view. In List view with a
  calendar connected, the View popover also holds the calendar events switches ("Filters" in
  [calendar.md](calendar.md)).
- Data: the calendar loads each shown week with `listEntries`, from the week's first day to
  the next week's in the user's zone and week start, which is well within its 93-day limit.
  The route's loader loads the current week when the view is Calendar. The running entry
  comes from the running timer's cache, which the timer bar edits.
- Positions are wall-clock minutes from the day's midnight, so the hour lines stay right on
  the days clocks change. An entry that crosses midnight has a piece on each day.
- Mutations: the calendar uses the list's `createEntry`, `updateEntry`, and `deleteEntry`
  mutations and their optimistic updates (`src/features/timer/queries.ts`). A drag or an
  Alt+arrow key is one `updateEntry`. The status line names each change with an Undo, which
  writes the old values back; undoing a delete creates the entry again under a new id,
  because a deleted row keeps its id. `updateEntry`'s optimistic update moves an entry
  between the cached ranges it leaves and enters, so an entry moved into another week shows
  there at once.
- The entry popover is the list's, with its fields and validation: a running entry can't start
  in the future, and an end at or before the start means the next day. Other entries may lie
  after now. The calendar opens it beside the slot or the entry, with Delete for a stopped
  entry.

## Typed durations

The entry popover and the list's rows take a typed duration (task 096,
`prototypes/copy-entries.html`). `src/features/timer/duration-input.ts` parses it: `1:30`,
`1:30:00`, `1h 30m`, `1h30`, `90m`, `90 min`, `1.5`, `1,5`, and `1.5h`, and the same with
Estonian units (`1 t 30 min`) in either language. A bare number is hours, as the user asked,
and one over 24 suggests minutes ("90 hours is over a day. For minutes, write 90m."). An
entry is at least a minute and at most 24 hours. Only `H:MM:SS` keeps seconds.

- Start, end, and duration are one range. A typed duration keeps the start and moves the
  end; a typed start or end recomputes the duration. The running entry has no end, so its
  duration moves the start.
- A typed duration saves the end at the start plus the duration, to the second, as one
  `updateEntry`. Escape in a row puts back the duration and the end it moved.
- The popover rewrites the duration as `1:30` when it is left, and while it has focus the
  line under the times reads it back ("1h 30m"). A duration that doesn't read shows its
  error once left or on Save, and stops Save only when it was typed.

## Entry copies

One entry can be logged on many days, such as a daily standup (task 096,
`prototypes/copy-entries.html`). Repeat covers the usual case, a pattern of days; one-off
copies are ⌘C and ⌘V, Paste here, Duplicate, and Alt+drag. Every way of copying ends in
the same save.

- **Repeat leads.** The popover's Repeat field (`src/features/timer/repeat/`) is set to
  Doesn't repeat. A pattern, named for the entry's day (Every workday, Every day, Every
  Wednesday, Every month on the 7th), fills its days after the entry's up to Until at once,
  and the month under it previews them: a click takes a day out or adds one the pattern left
  out. The field keeps the pattern's days, the days clicked out, and the days clicked in
  apart, so the exceptions stay when Until, the pattern, or the entry's times change, and
  nothing needs filling again. Decided on 2026-11-02 after a first build that put a day
  picker first, with Repeat, Until, and a Fill button under it: filling a pattern is the
  usual case and picking scattered days the rare one, and Fill was easy to miss.
- **The popover and the field split the work.** `RepeatField` takes the form's entry as a
  day, a start, and a length, and hands back the days to copy to; the popover builds each
  copy's times with `copyTimes` in the user's zone, keeping the wall-clock start, and its
  Save sends the entry with its copies (`EntryPopoverValues.copies`), which the list and the
  calendar save. The day math is in `repeat-days.ts`, apart from the component, so it is
  tested without a DOM.
- **Every workday** leaves out weekends and the public holidays of the user's country
  (`userRegion`, `src/lib/holidays/`). Until starts at the end of the entry's month, a month
  later for a weekday, and six months later for monthly, and reaches at most a year ahead.
- **"Already has it"**: a day with an entry of the same description and project starting at
  the copy's minute shows a dot, and the pattern leaves it out and says how many it left
  out. The field reads the days up to Until with `listEntries` in 90-day chunks, and the
  shown month for the dots, since the user's other entries in those months aren't loaded
  otherwise. Save waits until the read is done.
- **The popover keeps clear of the sticky header**: with the month it can be taller than the
  room below the header, so Kobalte's top padding is the header's height and the popover
  scrolls within the height left (`--kb-popper-content-available-height`).
- **One call, one Undo.** An entry and its copies are one `createEntries`
  (`POST /organizations/:orgId/entries/batch`): the work's description, ticket, and project
  once, and up to `MAX_BATCH_ENTRIES` (100) id and times, saved in one transaction. The
  daily entry limit counts the batch's own entries. Undo is one `deleteEntries`
  (`POST …/entries/batch-delete`, also all or none), since a hundred single deletes would
  run into the 120 writes a minute (`writesPerUser`). Saving an edit with copies is
  `updateEntry` and then `createEntries`, and its Undo puts back both. Both calls are
  app-only, not opened to API keys. Rejected on 2026-11-02: a list of full entries, more
  general than copies need, and `createEntry` with extra days, which would put patterns
  and time zones on the server.
- **Duplicate** (in an entry's popover and menu) puts a copy at the same time and focuses
  it, so a drag or Alt+arrows moves it. **Alt+drag** (Option on a Mac) drops a copy where
  the entry is dropped; the ghost reads "Copy · 12:15–13:30". Both, and Paste here, are a
  `createEntries` of one, so they undo like the others.
- **Context menus** on the calendar: on an entry, Edit, Copy (⌘C or Ctrl+C on a focused
  entry), Duplicate, Repeat… (Edit with Repeat focused), and Delete, of which the running
  entry has only Edit; on empty time, titled with the day and the quarter hour, Add entry
  here, Paste here, and Paste every workday, every Wednesday, or on the 7th of every month. A right-click, a
  two-finger click, Ctrl+click on a Mac, Shift+F10, or the Menu key opens them; from the
  keyboard, under the entry. The repeats open Add entry with the copied work and Repeat set,
  so the days are checked before Save; Cancel saves nothing. A menu runs the picked item
  once it has closed: an item that opens the popover would otherwise have the closing
  menu's focus land outside the popover, which closes it.
- **⌘V or Ctrl+V** pastes the copied entry at the quarter hour under the pointer, as Paste
  here does; days aren't focusable, so the pointer says where. Off the grid it says to point
  at a time. Copy keeps the work and
  length in the page, not the system clipboard. `PointMenu` is a `DropdownMenu` anchored to
  the point with a hidden trigger, because Kobalte's `ContextMenu` opens on a 700 ms timer
  on touch and couldn't tell a long press from one that drags.
- **Touch**: a tap adds time or edits an entry, and a drag scrolls, as before. A press held
  for 500 ms without moving outlines the entry; lifting it then opens the context menu, and
  dragging it moves the entry, or adds time on empty time. A touch that moves before then
  is a scroll. Once the press is held, a non-passive `touchmove` listener stops the page
  from scrolling, so the drag reaches the grid (`grid-drag.ts`). Android's own long-press
  `contextmenu` event is ignored, and `-webkit-touch-callout: none` keeps iOS's callout and
  text selection off the grid.

## Date and time fields

The app's date and time fields are its own components in `src/components/date-time/`, not
native `<input type="date">` and `<input type="time">` (task 035). Each browser draws the native
inputs its own way, so they looked out of place next to the other controls and differed between
Chrome, Firefox, and Safari. The prototypes keep the native inputs.

- `DatePicker` is a text input with a calendar button. The calendar opens in a popover (inline in
  the entry row's date popover) and follows the WAI-ARIA date picker dialog pattern, with keyboard
  navigation by day, week, month, and year. Weeks start on the user's week start.
- `TimeInput` is a text input with a clock button. The button opens a column of hours and one of
  minutes in 5-minute steps, as Firefox's picker does; a typed time can be any minute. ArrowUp and
  ArrowDown in the input move the hour or minute under the caret.
- Both popovers carry Kobalte's `data-kb-top-layer`, so the entry dialog's focus trap and
  `aria-hidden` leave them usable from the keyboard and by screen readers.
- Both show text in the UI language's format and read short forms back
  (`src/lib/date-input.ts`): `25.9` or `25092026` for a date in Estonian, and `930`, `9.30`, or
  `9:30pm` for a time. Their values stay ISO dates and `HH:MM` times, read in the user's zone as
  before. English follows `Intl`'s `en`, so dates are month first and times use AM and PM, as the
  rest of the app formats them.
- Mobile uses the same components, not the native wheels: the calendar works by touch, and a time
  field asks for the number pad in 24-hour locales.

## Copying durations

A day's total on the Timer page copies on a click, and an entry row's duration through the
copy button beside it, for pasting into a ticket's work log or an invoice (task 078). A
row's duration is a field that takes a typed duration (task 096), so a click on it edits
it. Reports' totals copy as well.

- `copy_duration_pattern` sets the copied text, per user. In the pattern, `H`, `M`, and `S`
  are hours, minutes, and seconds, and a run of one letter sets the minimum digits: `HH`
  gives `09`. A backslash keeps the next character, and any other character is copied as
  typed, so `Hh Mm Ss` copies two hours as `2h 0m 0s`. The default, `H:MM:SS`, copies an
  entry's duration as its row shows it. `src/lib/duration-pattern.ts` formats
  patterns. `src/lib/duration-pattern-settings.ts` validates them for the client and server
  without loading the tokenizer into shared settings schemas.
- The first unit in the pattern holds the whole duration: hours don't wrap at 24, and
  `M:SS` copies 2:05:09 as `125:09`. This follows Google Sheets' `[h]` duration format.
- The copy starts from the milliseconds and rounds to the pattern's smallest field:
  minutes when there is `M` but no `S`, or hours when there is only `H`. Patterns with `S`
  cut off partial seconds, as entry rows do. `duration_format` doesn't change the copy.
- Uppercase `H`, `M`, and `S` are always fields, even inside a word, so `Hours` copies as
  `2ours`. The settings field colors each field behind the typed text and warns about a
  field after a letter or before two (`fieldsInWords`); one letter after is a unit, as in
  `Hh`. A warned pattern still saves.
- Settings > Preferences groups both settings under Copying durations.
- `copy_duration_control` picks how a total copies: a click on the duration (`text`, the
  default) or a copy button beside it (`button`). Entry rows always use the button
  (`CopyDuration`'s `control`), whatever the setting, decided on 2026-11-02. From 640 px
  the button shows only while its row or the duration is hovered or focused, like the
  rows' other controls. The rows' duration field is 80 px with the button beside it, and
  the table's duration column is 112 px, the same in every row so the times line up.
- After a copy, a bubble shows the copied text for two seconds. The bubble sits above an
  entry's duration and left of a day's total, where the day's card would clip it above.
  The prototype compared it with swapping the text in place, which made rows grow
  (`prototypes/README.md`, "Copy durations").
- `CopyAnnouncer`, one `aria-live="polite"` region, reads the same text aloud, because the
  bubble is `aria-hidden` and doesn't take focus. `AppFrame`, the shell of every signed-in
  page, renders it outside `IntroPage`, which is inert while the intro plays. The
  placement follows from three constraints:
  - A screen reader reads a live region's changes, and often skips a region that
    appears with its text, so the region must be in the page before the first copy. The
    first version created it on the first copy, which risked a silent first copy.
  - One region serves every duration. A region per duration would add about 200 hidden
    elements to the Timer page, whose rows are kept light (`row-activation.ts`).
  - Copying needs a signed-in user's settings, and the durations planned under task 078's
    "Later" are on Reports and Projects too, so the region belongs to the signed-in shell,
    which stays mounted between those pages.

  The root layout was rejected because it renders signed-out pages too, which never copy,
  and it would tie the root to one feature. `TimerPage` was rejected because Reports and
  Projects would each need their own region once their durations copy. If another
  feature needs announcements, the region should become a shared `announce()` in
  `src/lib/` rather than a second region.

  `announce()` clears the text and sets it 50 ms later, so the same copy twice is read
  twice, and the region is polite so it doesn't cut off speech.

- A click doesn't move focus to the copy control. An entry row stays active while it holds
  focus (`row-activation.ts`), so a focused copy control kept the row's hover controls
  showing after the pointer left. Keyboard focus is unchanged.

## User settings

- All of a user's settings live in `user_settings`, one row per user, so they follow the
  user across devices: time zone, week start, language (`locale`), theme, timer layout,
  whether the summary shows, compact entry rows (`compact_rows`), compact header buttons
  (`compact_buttons`), the Wide page setting (`wide_timer`), the Timer page's view and the
  calendar's weekend (`timer_view`, `calendar_weekend`; see "Timer calendar"), which
  calendar events show (`show_calendar_events`, `show_events_without_guests`,
  `show_tasks`, `show_declined_events`, `show_hidden_events`; "Filters" in [calendar.md](calendar.md)),
  the app icon
  (`app_icon`, the header mark and favicon), the seasonal scene (`scene_collection`,
  `scene_pin`, `scene_background`, `scene_strength`, `surfaces`, `scene_weather`, `scene_intro`,
  `scene_tagline`), and
  how durations, dates, and times show (`duration_format`, `date_format`, `time_format`),
  how durations copy (`copy_duration_pattern`, `copy_duration_control`; see "Copying
  durations"),
  and the country whose working days count (`country`; see "Working days" in [data.md](data.md)).
  They default to 11:10, 30.09.2026, and 15:30 in every language. Exports keep the
  formats spreadsheets read, whatever the duration format.
- The server renders the theme class from the session user's settings, so the first
  paint uses the right theme with no flash. This is the main reason view settings moved
  here from `localStorage`. Signed-out pages (sign-in, invitations) use the theme, app
  icon, and scene settings kept on the device (`snowtime.settings` in `localStorage`,
  `src/lib/device-settings.ts`), which their Appearance menu changes. Signed in, the root
  copies the account's values there when their values change, not on every session refetch.
  The sign-in page opens as the last user left it. Signed-out changes stay on the device,
  and the account's settings apply at sign-in. A change on the device doesn't trigger the
  copy, so a tab that hasn't noticed a sign-out in another tab doesn't undo that tab's
  changes.
  - The server renders the setting as `data-theme` on `<html>`. A script in `<head>`
    applies the `dark` class from it before the body paints, because only the browser
    can resolve `system`. Signed out, there is no `data-theme`, and the script reads the
    device's theme instead. The script also follows later changes to the setting and to
    the system preference.
- The UI saves each field when it changes, so `updateSettings` takes a partial patch.
  The session query carries the settings, and `useUpdateSettings` in
  `src/lib/queries/settings.ts` updates it optimistically. A change therefore shows at once
  wherever the settings are read. A new language applies without a reload: the root
  passes it to Paraglide, which sets the cookie, and renders the page again.
- The app validates the text values (`src/server/settings/settings.schemas.ts`); their columns
  have no `CHECK`, so adding a value needs no table rebuild. The booleans (`show_summary`,
  `compact_rows`, `compact_buttons`, `wide_timer`, `calendar_weekend`, the event filters, and the
  scene's switches) keep the usual 0/1 `CHECK`.
- Compact buttons (`compact_buttons`, off by default) shows only the icons of the Timer
  header's List, Calendar, and Add entry, with tooltips that name them. Off, they keep their
  labels.
- Wide page (`wide_timer`, off by default) widens the Timer page from the header's width to
  88rem and puts the timer across the summary column, so rows have room for a Ticket column.
  Off, the page keeps the header's width and each row's chip sits at the end of its
  description. The Timer route is `wide` (its `staticData`), so the view sets its own width.

## Adding an issue

The timer and entry form offer Add issue while no issue is attached; Wide page also offers
it in empty Ticket cells. The picker shows up to six distinct issues from loaded entries,
newest first, and accepts an issue key or URL. Choosing one changes only the issue, so the
description and project stay intact. The chip replaces Add issue until the issue is removed.

The picker returns focus to the description with recent-work suggestions closed. Typing or
an arrow key can open them again. This lets the user continue writing without immediately
offering to replace the entry with recent work.

## Timer project draft

The timer remembers the last selected project per user and organization in this browser,
including an explicit No project choice. Starting, selecting recent work, or editing the
running timer's project updates it. It is a draft, not a pick: a used description typed in
full replaces it (see "Recent work"). Stopping clears the description and issue, and keeps
that project for the next timer. A saved project must still be available and active.

This is a browser draft in `localStorage`, rather than a user setting: it reduces repeated
project selection without adding a server write for an unfinished timer. A running timer
always shows its own project, including when it runs in another organization.

## Recent work

The description fields of the timer bar and the entry popover suggest the user's work of
the last 90 days, and a used description typed in full fills in its project (task 099). A
user asked on 2026-12-02 for "an earlier description with its project": the loaded entries
cover only 14 days (`RECENT_DAYS`) until "Show earlier entries" adds more.

- **The call.** `listRecentWork` (`GET .../entries/recent-work`, [docs/api.md](../api.md))
  answers the user's distinct work in the organization, each a description, ticket, and
  project with when its latest entry started, over the 90 days up to now: newest first, at
  most 200. Entries with neither a description nor a ticket are left out, and so is work on
  an archived project. The `(organization_id, user_id, started_at)` index finds the
  entries, and SQLite groups and sorts them in temporary B-trees. On the company seed on
  2026-12-07, a user's 262 entries of 90 days gave 149 pieces of work (26 KB) in a median
  0.6 ms, read from a local file; it needs no index of its own.
- **Caching.** The timer view reads it per organization and user (`recentWorkQuery` in
  `src/features/timer/queries.ts`). The route's loader doesn't wait for it: until it
  arrives, the fields suggest the loaded entries. Starting a timer and creating, editing,
  or deleting entries mark it stale, so it is read again after the write.
- **Merging.** `mergeWork` (`src/features/timer/entries.ts`) applies the call's rules to
  the loaded entries and the call's answer together: the 90 days up to now, each work once,
  only work whose project can be picked (`canPick`: none, or a listed project that isn't
  archived), newest first, at most 200. The window holds for the loaded entries too, so
  "Show earlier entries" doesn't widen what is suggested or filled. Where both have a work,
  the loaded entries' copy counts, because they already show a write the call's answer may
  not have. `suggestWork` matches the typed text in the ticket or description in any case,
  leaves out the work already in the fields, and shows eight.
- **Filling the project.** When the typed description matches merged work in full, trimmed
  and in any case, the project becomes the newest such work's project, or No project for
  work without one (`matchProject`; `createProjectFill` in `project-fill.ts`). The fill
  never replaces a project the user picked in this edit, No project included. Selecting the
  option the field already shows counts as a pick: `ProjectSelect` reports every selection
  from its open list (`onPick`), not only a changed value. The timer's remembered project
  and an edited entry's saved project count as not picked. Typing on past the match puts
  back the project the fill replaced, unless the new text has a match of its own.
  - In the timer, an edit lasts until the timer stops, so a project picked before Start
    stays picked while it runs. The running timer saves a filled project with its
    description, on Enter or when the field is left.
  - In the entry popover, an edit lasts while it is open. A new entry's kept draft carries
    whether its project was picked and the project the fill replaced, so typing on after
    reopening it puts back the same project.
- **Not offered** in the list's inline rows and the Wide table, which keep a plain
  `DescriptionField`: picking there would change an existing entry's project too. They
  get suggestions once someone asks for them. Subtask 097.03 is to suggest a meeting's
  project from the same answer.
