# Changelog

Official downloads: https://github.com/ARJ-CODEX/taskforge/releases

## 1.0.5 - 2026-12-27

- Labels/tags across projects with filter chips, counts, rename/delete
  with undo, and `@label` quick-add syntax.
- Smart lists: built-in Today / Overdue / Upcoming / No date / Urgent
  plus saved custom filters that stay live.
- Month calendar view with drag-to-reschedule (and tap-to-select,
  tap-a-day), including a whole-series prompt for recurring tasks and
  undo for every move.
- Real Android home-screen widget with today's tasks, overdue count,
  and quick-add; it never presents a stale day as today.
- No Pro checkout is configured in this release, and no payment is taken in the app. To support A.R.J, use the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. The free version is complete.

## 1.0.4 - 2026-12-27

- Removed the standalone credit text from the app interface; the © A.R.J line under the A.R.J link icons remains.
- No Pro checkout is configured in this release, and no payment is taken in the app. To support A.R.J, use the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. The free version is complete.

## 1.0.3 - 2026-12-26

- A.R.J link icons update: the three circular icons (GitHub, apps home, and coffee donate) now use the updated padded apps-home artwork so the whole A/J mark stays inside the circle, with © A.R.J and no year.
- No Pro checkout is configured in this release, and no payment is taken in the app. To support A.R.J, use the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. The free version is complete.

## 1.0.2 - 2026-12-24

- Back law: pressing Back on the main screen now asks Stay/Exit before closing; unsaved form edits ask Discard/Keep editing instead of being lost silently. Ordinary internal Back stays immediate.
- Storage-full saves roll back and show a persistent warning instead of a success message, and corrupt stored data is preserved with a restore option instead of being overwritten at startup.
- Deleting, archiving, or duplicating from the editor no longer discards unsaved edits, and subtask edits count as unsaved changes.
- Reminder notifications are re-armed after a reboot, cancelled reminders leave no ghost alarms, and tapping a notification reuses the running app.
- Backup import keeps a safety copy, reports anything dropped by limits, and export/import share one size ceiling; the Android build derives versionCode from the version and verifies shipped assets match the current source.

## 1.0.1

- Back law: pressing Back on the main screen now asks Stay/Exit before closing; unsaved form edits (and running work where applicable) ask Discard/Keep editing instead of being lost silently. Ordinary internal Back stays immediate.

## 1.0.0 — 2026-12-16

- Initial TaskForge release for Android © A.R.J.
- Tasks, projects, priorities, due dates/times (en-US), recurrence,
  subtasks, archive, quick-add parsing.
- List, Kanban board, 14-day agenda, and stats/streak views.
- Native Android reminder notifications with in-app fallback.
- Hostile-import-safe JSON backup export/import.
- Complete in-app guide and GUIDE.md; proprietary A.R.J license.
- Heavy-test hardening (same version, pre-release): render caps keep
  5,000-task lists/agendas fluid; recurring re-complete no longer
  duplicates the next occurrence or double-counts completions; editor
  status changes share completion logic; native reminders are diff-synced
  (no ghost alarms after delete/import, no bridge spam on unrelated
  saves); backup export uses the Android save picker; Back closes the
  drawer/sheets with one shared history entry; sheet focus trap; closed
  drawer is inert; 44 px touch targets; prototype-named IDs, surrogate
  truncation, and year-9999 recurrence edges fixed; quick add understands
  am/pm times.
