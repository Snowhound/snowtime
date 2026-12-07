# 099: Recent work from 90 days

Status: done

The description fields suggest work the user did in the last 90 days, not only in the
entries the timer has loaded, and typing a description they used before fills in its
project. A user asked on 2026-12-02 for "an earlier description with its project": outside
meetings she logs mostly by description, and wants the project to follow.

The suggestions exist already: `DescriptionCombobox` lists "Recent entries" in the timer bar
and the entry popover, and picking one sets the description, ticket, and project
(`docs/architecture/timer.md`). It reads only the loaded entries, 14 days until "Show earlier
entries" adds more (`RECENT_DAYS`), so work from last month isn't offered. A description
typed in full without picking keeps the project field as it was.

## Initial ideas

- **The call.** A read in the entries domain that answers the user's distinct work in the
  organization over the last 90 days: description, ticket, project, and when it was last
  used, newest first, capped (about 200). Entries with neither a description nor a ticket
  are left out, as `recentWork` does. The client caches it per organization and reads it
  again after a create or an edit, so new work shows at once.
- **Merging.** The combobox merges the call's answer with the loaded entries, which are
  fresher, and keeps `suggestWork`'s rules: newest first, work whose project is archived or
  gone left out, and the work already in the fields not offered again.
- **Filling the project.** When the typed description matches recent work exactly (trimmed,
  case ignored) and the user hasn't picked a project in this edit, the project becomes that
  work's latest one. A project the user picked, "No project" included, is never replaced.
  The timer's project draft (`docs/architecture/timer.md`, "Timer project draft") counts as
  not picked, so the match wins over it.
- **Meetings.** Subtask 097.03 suggests a meeting's project from the same answer, in place
  of the loaded entries `suggestProject` reads now.
- Open: suggestions in the list's inline rows and the Wide table, which use a plain
  `DescriptionField`. Picking there would change an existing entry's project too.
  Recommendation: leave them out here, and add them once someone asks. Task 099 left them
  out on 2026-12-07; the question stays open.

## Acceptance criteria

- [x] A route, client function, schemas, and conformance tests for the recent-work read,
      per `AGENTS.md`
- [x] The timer bar's and the entry popover's suggestions include work from 90 days back,
      with the loaded entries first when both have it
- [x] Typing a used description in full fills its project unless the user picked one in
      this edit
- [x] Archived and deleted projects' work isn't suggested or filled in
- [x] `docs/architecture/timer.md` describes the 90 days and the fill, and `docs/api.md` the
      call
- [x] Tests cover the merge, the cap, the exact match, and a picked project left alone

## Outcome

Built on 2026-12-07; the design is in `docs/architecture/timer.md`, "Recent work". The call
is `GET .../entries/recent-work`, open to `read` API keys, since `docs/api.md` documents
only the calls a key reaches. It reads the 90 days up to now, so an entry dated in the
future isn't recent work. On the company seed it answers a user's 149 pieces of work in a
median 0.6 ms and needs no index.
