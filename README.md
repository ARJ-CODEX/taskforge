# TaskForge

A complete task manager for Android by A.R.J (FORGE brand). Fully offline,
no account, no tracking. Source and releases: https://github.com/ARJ-CODEX/taskforge

## Features

- Tasks with notes, projects/lists, priorities (Urgent to Low), due dates
  and times always rendered in English (en-US), recurrence (daily, weekly,
  monthly, yearly, every 1–365 steps), subtasks with progress, archive,
  duplicate, and delete with confirmation.
- Quick add in plain English: `Pay rent tomorrow 09:00 p1 #Home every month`.
- Four views: grouped List, Kanban Board (To do / Doing / Done), 14-day
  Agenda including recurring occurrences, and Stats with completion
  percentage, day streak, and last-7-days chart.
- Search across titles, notes, and subtasks; due/priority filters;
  Smart, due, priority, title, and newest sorting.
- Reminders through a native Android bridge (AlarmManager + system
  notifications) with an in-app fallback. Inexact scheduling is used
  deliberately; see the guide for honest limits.
- Backup export through the Android system save picker and import as one JSON file. Imports are hostile-input safe:
  whitelisted fields only, size caps, duplicate-ID and prototype-pollution
  guards, and rejection of non-TaskForge files without touching data.
- Polished FORGE design (glossy black dominant, gold, vivid red accent),
  smooth animations with reduced-motion support, readable type, no
  overflow, clear menus and back/close navigation.
- The free version is complete. Pro/sponsor architecture exists as an
  entitlement placeholder only; no checkout, sponsor page, or crypto
  payment is configured, and none is faked.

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
