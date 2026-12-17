# Changelog

Official downloads: https://github.com/ARJ-CODEX/taskforge/releases

## 1.0.1

- Back law: pressing Back on the main screen now asks Stay/Exit before closing; unsaved form edits (and running work where applicable) ask Discard/Keep editing instead of being lost silently. Ordinary internal Back stays immediate.

## 1.0.0 — 2026-12-16

- Initial TaskForge release for Android by A.R.J.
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
