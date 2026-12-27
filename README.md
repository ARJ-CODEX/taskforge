# TaskForge

A complete task manager for Android (FORGE brand). Fully offline,
no account, no tracking.

<!-- download-status:start -->
## Download

**Current version:** 1.0.5 (2026-12-27)

**Official downloads:** [GitHub Releases](https://github.com/ARJ-CODEX/taskforge/releases) (tag `v1.0.5`)

Version 1.0.5 is a native Android release. Download `TaskForge-1.0.5-android.apk` from the official GitHub Releases page above; it is signed with the A.R.J Android release key. There is no Web/PWA release.

### Verify before installing

- Download only from the official GitHub Releases page above.
- Verify the SHA-256 checksum of every downloaded asset against `SHA256SUMS` published with this release before installing or running it; checksum verification does not replace code signing.
- No Pro checkout is configured in this release, and no payment is taken in the app. To support A.R.J, use the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. The free version is complete.
- See [CHANGELOG.md](CHANGELOG.md) for version history and update notes. Back up or export your data before updating when the app provides an export option.
<!-- download-status:end -->

## Back button and exiting

Back inside TaskForge works immediately: it closes the open panel, sheet, or view and returns to the previous screen. Back on the main (root) screen does not exit silently; it asks **Stay** or **Exit** first. If unsaved changes or a running operation would be lost, the prompt says so clearly, and unsaved edits ask **Discard** or **Keep editing** instead of being lost silently.

## Features

- Tasks with notes, projects/lists, priorities (Urgent to Low), due dates
  and times always rendered in English (en-US), recurrence (daily, weekly,
  monthly, yearly, every 1–365 steps), subtasks with progress, archive,
  duplicate, and delete with confirmation.
- Quick add in plain English: `Pay rent tomorrow 09:00 p1 #Home @bills every month`.
- Labels/tags that cut across projects, with filter chips above the list
  (select several to require all of them), label counts, rename/delete
  with undo, and `@label` quick-add syntax.
- Smart lists: built-in Today / Overdue / Upcoming / No date / Urgent,
  plus your own saved filters (search, project, due, priority, status,
  labels, sort) that stay live in the menu.
- Five views: grouped List, Kanban Board (To do / Doing / Done), 14-day
  Agenda including recurring occurrences, a month Calendar with
  drag-to-reschedule (or tap-to-select, tap-a-day), and Stats with
  completion percentage, day streak, and last-7-days chart.
- A real Android home-screen widget: today's open tasks, overdue count,
  and a quick-add button that opens TaskForge ready to type. It shows
  only the summary the app last synced and says so when that is stale.
- Search across titles, notes, subtasks, and label names; due/priority/
  label filters; Smart, due, priority, title, and newest sorting.
- Reminders through a native Android bridge (AlarmManager + system
  notifications) with an in-app fallback. Inexact scheduling is used
  deliberately; see the guide for honest limits.
- Backup export through the Android system save picker and import as one JSON file. Imports are hostile-input safe:
  whitelisted fields only, size caps, duplicate-ID and prototype-pollution
  guards, and rejection of non-TaskForge files without touching data.
- Polished FORGE design (glossy black dominant, gold, vivid red accent),
  smooth animations with reduced-motion support, readable type, no
  overflow, clear menus and back/close navigation.
- The free version is complete. Pro architecture exists as an entitlement
  placeholder only; no Pro checkout is configured, and none is faked.
  To support A.R.J, use the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev.

## Privacy and security

- No INTERNET permission; tasks never leave the phone except in a backup
  file you export yourself.
- Strict Content Security Policy (`connect-src 'none'`), all user text
  HTML-escaped, runtime-only assets in the APK.
- Signed with the stable A.R.J Android release key; SHA-256 checksums are
  published with each release.

## Documentation

- [GUIDE.md](GUIDE.md) — complete user guide (also inside the app).
- [docs/RESEARCH.md](docs/RESEARCH.md) — standards and category research.
- [docs/RUST_ASSESSMENT.md](docs/RUST_ASSESSMENT.md) — measured Rust decision.
- [docs/LESSONS.md](docs/LESSONS.md) — build and release lessons.
- [CHANGELOG.md](CHANGELOG.md)

## Development

```sh
node --test "tests/*.test.mjs"   # unit tests
node tests/browser-check.mjs     # Chromium smoke test + screenshots
node tests/heavy-journey.mjs     # heavy real-usage journeys + stress caps
python3 tools/make_icons.py      # regenerate icons
python3 tools/icon_framing_test.py
python3 android/build.py         # signed APK + release notes + checksums
```

## License

Proprietary A.R.J license. See [LICENSE](LICENSE).
Copyright (c) A.R.J. All rights reserved.
