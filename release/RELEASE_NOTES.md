# TaskForge 1.0.2 for Android

A complete offline task manager by A.R.J (FORGE brand).

- Tasks with projects, priorities, due dates/times in English (en-US), recurrence, subtasks, archive, and plain-English quick add.
- List, Kanban board, 14-day agenda, and stats/streak views; search, filters, and sorting.
- Native Android reminder notifications with in-app fallback; inexact scheduling, no exact-alarm permission.
- Hostile-import-safe JSON backup export (Android save picker) and import; no account, no INTERNET permission, data stays on the phone.
- Complete in-app user guide, polished FORGE design, reduced-motion support, animated hamburger drawer.
- Hardened Android shell: predictive back, WebView lifecycle teardown, file-chooser callback cleanup, state-restore fallback, recursive dex completeness, and runtime-only asset whitelist.
- Heavy-test hardened: capped rendering for very large lists, diff-synced reminders with no ghost alarms, focus-trapped sheets, inert closed drawer, 44 px touch targets.
- Back law: Back on the main screen asks Stay/Exit; unsaved edits ask Discard/Keep editing instead of being lost silently.
- Hardening: storage-full rollback with a persistent warning, corrupt-data preservation, editor edits kept through delete/archive/duplicate, reboot-safe reminders, and build-time asset verification.
- Signed with the A.R.J Android release key. Android only.
- Reminders are re-armed after a reboot; battery savers can still delay them, and a force-stopped app stays silent until it is opened again.
