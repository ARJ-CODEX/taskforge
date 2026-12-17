# Lessons — TaskForge

By A.R.J. Recorded for reuse in later apps.

## Android shell (from the 2026-12-16 crash lesson)

- Never hand-list class files for `d8`; glob recursively
  (`rglob("*.class")`) and assert compiled classes ⊆ dex classes with
  only synthetic (`$$`) extras. TaskForge has more classes than the
  minimal shell (reminder receiver, native bridge, back callback), so
  the assertion matters more, not less.
- Static verification (aapt2/apksigner/zipalign) is not a launch test.
  Real-device install + launch + back + file-chooser + reminder
  notification test is still required before claiming completeness.
- Predictive back: manifest flag + `OnBackInvokedCallback` on API 33+;
  `onKeyDown` back only below API 33. Sheets push history state so back
  closes the sheet first.
- WebView teardown: close the file-chooser callback exactly once
  (new request, launch failure, result, destroy), unregister the back
  callback, remove the view, stop loading, clear clients/history,
  destroy. `restoreState()` failure must fall back to the start page.
- Runtime-only asset whitelist in the APK; README/CHANGELOG/tests/tools
  never ship. GUIDE.md and LICENSE ship for the in-app guide/license.

## Reminders

- Re-sync native alarms from the single source of truth (the task list)
  on every launch and save; a separate native store drifts.
- Inexact alarms avoid the exact-alarm permission and battery cost;
  document the possible delay honestly instead of promising precision.
- One in-app fallback timer, always cleared before rescheduling and on
  `pagehide`; no polling loops, no zombie timers/workers.
- No boot receiver: alarms do not survive a reboot until the app is
  opened again (which re-syncs them). Stated honestly in the guide
  limits rather than silently promised.

## Data safety

- Hostile imports: rebuild state from whitelisted fields, never merge
  raw objects. Caps on file size, counts, and text lengths; enum and ID
  validation; duplicate IDs dropped; `__proto__` cannot leak.
- Completing a recurring task spawns the next occurrence with fresh IDs
  and reset subtasks; the completed occurrence stays as history.
- Monthly recurrence clamps to month end and then continues from the
  clamped day (Jan 31 → Feb 28 → Mar 28). Documented, predictable.

## Performance

- Agenda: expand each task once over the window and bucket by day;
  arithmetic skip-ahead for old recurring series. Measured in
  `RUST_ASSESSMENT.md` (5,000 tasks ≈ 34 ms; realistic lists sub-frame).
- English forcing: `lang=en dir=ltr`, explicit `en-US` date formatting,
  Persian/Arabic digit normalization; never trust device locale.

## Icon

- Flat 2D, no white/off-white, transparent outside the frame, glossy
  black only inside, ~9% safe-zone inset. Verified under circle,
  squircle, and rounded-square masks at 48–192 px plus small-size
  renders; contact sheet kept as evidence.

## Heavy-test round (2026-12-16)

- **DOM is the bottleneck, not the math.** 500 daily tasks rendered 7,000
  agenda cards and froze the WebView; 2,000 timed out. Cap rendered cards
  per view (list 300, board 100/column, agenda 30/day) with exact counts
  and a "Showing X of Y" note; keep expansion/counting exact. Removing
  the per-card entrance animation matters at the same scale.
- **Reopen + re-complete is a state machine.** Completing a recurring
  task, reopening it, and completing again spawned a duplicate next
  occurrence and double-counted the completion. Persist
  `nextSpawnedFor` on the task, undo the completion record on reopen,
  and route every status path (card, board, editor field) through one
  shared transition function.
- **Reminder sync must diff, not blast.** Scheduling/cancelling every
  task on every save spammed the native bridge, and deleted or
  imported-away tasks kept ghost alarms because sync only iterated
  surviving tasks. Keep an id -> "at|title" cache; cancel cached ids no
  longer desired; schedule only new/changed. A capped setTimeout
  (~24.8 days) must re-check the clock before toasting.
- **WebView cannot download blob: URLs.** Backup export silently did
  nothing on Android without a native path. Hand the JSON to a bridge
  method that opens ACTION_CREATE_DOCUMENT and writes via
  ContentResolver; report the result back into the page.
- **One overlay = one history entry.** Sheets pushed a history entry per
  open (editor -> confirm left a dead entry Back had to burn), and the
  drawer pushed none (Back exited the app). Share one entry across
  drawer/sheet, replace sheets in place, and consume the popstate from
  programmatic closes. `aria-modal` needs a real focus trap; a closed
  off-canvas drawer needs `inert` + `visibility:hidden`, or keyboard
  users tab into invisible controls.
- **Prototype-named IDs are legal IDs.** `__proto__`/`constructor`
  project/task ids resolved through Object.prototype in plain-object
  maps, dropping projects and leaving dangling projectIds. Use
  null-prototype maps and hasOwnProperty checks wherever keys are
  user-controlled. Same class: slice() splitting surrogate pairs, and
  recurrence minting year 10000 that the sanitizer later rejects.
- **PendingIntent identity ignores extras.** Reminder alarms keyed only
  by `id.hashCode()` can overwrite/cancel each other on collision; put
  the task id in the intent data URI. Notifications: use the id as the
  notify tag. Ask for notification permission when first scheduling,
  not on every launch.
- **Grid tracks need minmax(0,1fr).** At 280 px with 200% font, the
  bottom nav's `repeat(4,1fr)` min-content sizing overflowed the
  viewport; sticky headers need `scroll-margin-top` on scrolled views.

- Icon framing lesson (2026-12-16): legacy launcher icons that fill 84-95% of the canvas get their frame cropped by circle/squircle launcher masks, and a missing roundIcon leaves round launchers to guess. Fix: inset launcher artwork to 75% of the 192px canvas with transparent padding, ship ic_launcher_round, declare android:roundIcon, and verify with a mask/size contact sheet (circle/squircle/rounded, 96/64/48/32) before release. Maskable icons must also be inset, not identical to the unmasked icon.

- **Back law (2026-12-17).** Root Back must ask Stay/Exit; internal Back is immediate unless unsaved data or a running operation would be lost, then Discard/Keep editing. The Android shell asks the page (`window.__arjBack()`) before any WebView history step, because history-first Back silently discarded dirty sheets in TaskForge. The page tracks form edits against their focus-time values (autosave/search/composer surfaces excluded per app) and exits only through the native `exitApp` bridge after the user chooses Exit; if the page cannot answer, the shell shows a native Stay/Exit dialog instead of finishing silently.

## Permanent-test audit group B (2026-12-17)

- Verified: backup export/import round-trip, 5,000-task cap, hostile backup rejected without prototype pollution; staged APK dex includes anonymous inner classes and round icon at 75% inset.
- Maskable icon regenerated opaque full-bleed (glossy black) with artwork fitted to the 66/108 safe-circle width; previously transparent corners and/or artwork beyond the safe circle (Canvas excepted, see its note).
- Permanent regression tests: `tests/permanent-tests.test.mjs` (CSP/no inline styles, maskable opacity/safe circle, back-law presence, staged-APK dex completeness incl. inner classes + round icon + launcher inset, adversarial core inputs). E1 static/unit; Chromium CSP/overflow/back-dialog checks were E2 in the audit; real-phone install/launch/icon/back remains E4-pending and untested.
- Root Back verified in Chromium: single `__arjBack()` opens Stay/Exit, Back while dialog = Stay (single dialog, no stacking).
