# Research summary — TaskForge

By A.R.J. Category and standards research, summarized generically.
No external text, code, or branding is copied; the implementation is
original. Findings were applied as noted.

## What leading task managers do well (category patterns)

- **Fast capture first.** The strongest tools parse dates, times,
  priorities, projects, and recurrence from one typed line, so adding a
  task never requires opening a form. Applied: TaskForge quick add parses
  `today`, `tomorrow`, ISO dates, times, `p1`–`p4`, `#Project`, and
  `every N days/weeks/months/years`, with unparsed text kept in the title
  (predictable, never destructive).
- **Structure without rigidity.** Projects/lists, sections or statuses,
  subtasks, labels/priorities, and archive are table stakes. Applied:
  projects with colors, To do/Doing/Done statuses, subtasks with
  progress, priorities, archive/restore.
- **Multiple views of the same data.** List, Kanban board, calendar/agenda,
  and statistics/streaks serve different moments (capture, flow,
  planning, reflection). Applied: all four views over one task store;
  the agenda expands recurring occurrences for 14 days.
- **Recurrence depth matters.** Monthly month-end clamping, multi-step
  intervals, and completing one occurrence spawning the next are where
  weak tools break trust. Applied: daily/weekly/monthly/yearly with
  1–365 intervals, month-end clamping (Jan 31 → Feb 28/29), and
  next-occurrence creation on completion.
- **Reminders must survive the app closing.** Applied: native
  AlarmManager scheduling plus system notifications, re-synced from the
  task list on every launch/save; in-app fallback timer (single timer,
  cleared on page hide — no zombie timers).
- **Free tiers that cripple basics frustrate users.** Applied: the free
  version is complete; Pro/sponsor is an entitlement placeholder with no
  fake checkout and no invented payment details.
- **Distinct from sibling apps.** A focus timer app and a habit tracker
  cover timing and daily habits; TaskForge deliberately covers planning
  and execution (projects, board, agenda) instead of duplicating them.

## Standards and platform guidance applied

- **Android notifications (API 33+):** runtime `POST_NOTIFICATIONS`
  permission requested once; a named notification channel with a clear
  description; immutable `PendingIntent`s; a non-exported receiver.
- **Alarms:** inexact `setAndAllowWhileIdle` instead of exact alarms —
  no special exact-alarm permission, battery-friendly, with the honest
  trade-off (possible few-minute delay) documented in the guide.
- **Predictive back (Android 13/15):** `enableOnBackInvokedCallback`
  plus `OnBackInvokedCallback`; legacy key handling only below API 33.
  Sheets push history state so back closes the sheet before exiting.
- **WebView hardening:** lifecycle forwarding and full teardown on
  destroy, file-chooser callback closed exactly once, state-restore
  fallback to the start page, external links handed to the system.
- **Web security:** strict CSP (`default-src 'self'`, `connect-src
  'none'` — the app is offline), no inline scripts, all user text
  HTML-escaped before rendering, no `eval`.
- **Hostile import handling:** backups are rebuilt from whitelisted
  fields only (never merged), with caps on file size (20 MB), task and
  project counts, text lengths, enum validation, duplicate-ID removal,
  and prototype-pollution immunity. Invalid files are rejected without
  touching current data.
- **Accessibility:** touch targets 42–60 px, visible focus rings, skip
  link, ARIA labels on icon buttons and dialogs, `prefers-reduced-motion`
  respected plus an in-app toggle, readable 16 px base type, wrapping
  instead of overflow for long titles.
- **Internationalization discipline:** UI and dates forced to English
  (`lang=en`, `dir=ltr`, explicit `en-US` formatting, Persian/Arabic
  digit normalization on numeric input) so device locale cannot corrupt
  dates or numbers.
- **Efficiency:** pure, allocation-light core logic; agenda expansion
  buckets each task once over the window with arithmetic skip-ahead for
  old recurring series; rendering is one innerHTML build per view;
  no background workers, no polling. Measurements are in
  `RUST_ASSESSMENT.md`.
- **Icon framing:** flat 2D artwork, transparent outside the frame,
  glossy black only inside, safe-zone inset, verified under circle,
  squircle, and rounded-square masks at small sizes with a contact
  sheet (`icon-contact-sheet.png`, `tools/icon_framing_test.py`).
