# 097.08: A Tasks switch

Status: done

A Tasks switch, off by default, keeps tasks with a time out of the Timer page. A user asked
on 2026-12-02 for her Google Tasks to stay out (task 097.07); 07 left open how to tell a task
from focus time the user booked, and live data settled it.

## Finding

On 2026-12-07, in the maintainer's Workspace calendar in production, a Google task with a
time came from `events.list` as `eventType: focusTime` with `transparency: transparent`
(free), and focus time the user booked came as `focusTime`, opaque (busy). Google's own
dialogs say "Free" for the task and "Busy" for the focus session.

Google's docs don't mention tasks: the `eventType` values are `birthday`, `default`,
`focusTime`, `fromGmail`, `outOfOffice`, and `workingLocation`, and the focus-time guide says
focus time is created opaque. So the signal is undocumented, and a user who marks their own
focus time free would see it counted as a task.

## Decisions

- **Kind.** The Google adapter maps free `focusTime` to a new provider-neutral kind `task`;
  busy `focusTime` stays `focus_time`.
- **Setting.** A fifth user setting, `show_tasks`, off by default: the request was to keep
  tasks out, and tasks are planned work, not time to log as meetings. Like Declined events,
  the default changes what users see.
- **Filters.** The Tasks switch sits in the shared `EventFilterFields`, so the calendar's
  Events popover and the list's View settings both have it, after Events without guests.
  Only the Tasks switch governs tasks; Events without guests no longer leaves them out.
  `leftOut` gets a `task` reason, which the button and badge counts and Log meetings' line
  ("20 tasks") follow.
- **Auto-track.** `skipReason` gives a task the `task` reason with the switch on or off, as
  it does focus time, so the rule for 097.04 never logs a task unattended. Log meetings
  lists a task unchecked while Tasks is on, as "Task, not a meeting".
- **Look.** A task's block has Lucide's `circle-check` icon in place of focus time's
  headphones, and its popover says "Task" in place of the answer or guests line, without
  "Shown as free".

## Outcome

Built on 2026-12-08. Migration `20261207215701_add_user_settings_show_tasks` adds
`show_tasks` to `user_settings`. `docs/architecture/calendar.md` ("Filters" and "Tasks")
describes the switch and the finding.

Checked on 2026-12-08 in Chrome (Playwright) against the dev app as Mia Engineer with a fake
calendar of four daily tasks and booked focus time, at 1440 px light and dark and 390 px
light: tasks hidden by default, Tasks on draws them with the icon and the popover says
"Task", Events without guests off hides the focus sessions but not the tasks, the list's
View settings has the switch, and Log meetings' line counts tasks, with no browser errors
and no sideways scrolling.

## Acceptance criteria

- [x] The adapter maps free focus time to `task` and busy focus time to `focus_time`, with a
      test of each
- [x] A migration adds `show_tasks`, off by default, and the schemas, conformance, and
      datamodel show it
- [x] The Tasks switch in the Events popover and View settings leaves out only tasks, and
      Events without guests no longer leaves them out
- [x] The counts, Log meetings' line, and `skipReason` name tasks
- [x] A task shows its icon in the calendar and "Task" in its popover
- [x] `docs/architecture/calendar.md` records the kind, the finding with its caveats, and the
      switch's default; 07's open item points here
