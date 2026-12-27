/* TaskForge in-app guide. Copyright (c) A.R.J. All rights reserved. */
(function (root) {
  "use strict";
  root.TaskForgeGuide = [
    { title: "Download", body: ["Current version: 1.0.5 (2026-12-27)", "Official downloads: GitHub Releases: https://github.com/ARJ-CODEX/taskforge/releases (tag v1.0.5)", "Version 1.0.5 is a native Android release. Download TaskForge-1.0.5-android.apk from the official GitHub Releases page above; it is signed with the A.R.J Android release key. There is no Web/PWA release.", "Verify before installing", "Download only from the official GitHub Releases page above. Verify the SHA-256 checksum of every downloaded asset against SHA256SUMS published with this release before installing; checksum verification does not replace code signing. No Pro checkout is configured in this release, and no payment is taken in the app. To support A.R.J, use the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. The free version is complete. See CHANGELOG.md for version history and update notes. Back up or export your data before updating when the app provides an export option."] },
    { title: "Start in one minute", body: [
      "Type a task in the box at the bottom and tap Add. That is all you need for your first task.",
      "Quick add understands plain English: 'Pay rent tomorrow 09:00 p1 #Home @bills every month' sets the date, time, urgent priority, the Home project, the bills label, and monthly recurrence in one line.",
      "Supported quick-add words: today, tomorrow, a date like 2026-12-31, a time like 09:00 or 2:30 pm, p1 (urgent) to p4 (low), #ProjectName, @label (several allowed), and every day / week / month / year (or every 2 weeks). Anything not understood stays in the title." ] },
    { title: "Tasks", body: [
      "Tap a task to edit everything: title, notes, project, status, priority, due date and time, recurrence, reminder, and subtasks.",
      "Tap the circle to complete a task. Tap it again to reopen. Completing a recurring task automatically creates the next occurrence.",
      "In the editor you can duplicate, archive, or delete a task. Deleting asks for confirmation; archiving keeps the task in the Archive (menu) where it can be restored." ] },
    { title: "Projects", body: [
      "Projects are lists such as Home, Work, or Study. Open the menu (☰) to switch projects or create a new one with its own color.",
      "Deleting a project never deletes its tasks: they move to Inbox. Inbox itself cannot be deleted.",
      "Use All projects to see everything together." ] },
    { title: "Labels", body: [
      "Labels (tags) cut across projects: one task can be in the Home project and carry @bills and @urgent. Add labels in the task editor as a comma-separated list, or with @label in quick add; new labels are created for you.",
      "Label chips above the list filter every view. Tap several chips to see only tasks carrying all of them; tap again to remove one, or Clear labels to reset. The menu shows each label with its open-task count. Menu, New / manage labels creates, renames, and deletes labels; deleting removes the label from every task and can be undone. Limits: 100 labels, 10 per task." ] },
    { title: "Smart lists (saved filters)", body: [
      "The menu has built-in smart lists: Today, Overdue, Upcoming, No date, Urgent, each with a live count. To save your own, set search, project, due, priority, and label filters the way you want, tap the search icon, then Save as smart list and name it. Saved smart lists stay live: matching tasks appear automatically. Delete one with its cross in the menu; deletion can be undone. Limit: 50 saved smart lists." ] },
    { title: "Views: List, Board, Agenda, Month, Stats", body: [
      "List groups tasks into Overdue, Today, Upcoming, No date, and Done.",
      "Board is a Kanban view with To do, Doing, and Done columns. Swipe sideways between columns and use the move buttons on a card to change its status.",
      "Agenda shows the next 14 days day by day, including future occurrences of recurring tasks. Very long lists show the first entries with an exact count (for example 'Showing 30 of 2000'); search or filter to narrow them down. TaskForge holds up to 5,000 tasks and 200 projects.",
      "Month shows a full calendar month, including recurring occurrences. Drag a task to another day to reschedule it, or tap a task to select it and then tap the target day; tap a selected task again to edit it. Moving a recurring occurrence asks first, because it shifts the whole series. Every move can be undone. Days show up to four tasks plus an exact more count.",
      "Stats shows open, done, overdue, and due-today counts, your completion percentage, a daily completion streak, and the last 7 days." ] },
    { title: "Home-screen widget", body: [
      "Long-press your home screen, choose Widgets, and add the TaskForge Today widget. It shows today's open tasks (up to five, with the exact total), the overdue count, and a + Add button that opens TaskForge with the quick-add box ready. Tapping a task in the widget opens that task.",
      "The widget shows the summary TaskForge last synced when you used the app. If a new day starts before you open TaskForge, the widget says Open TaskForge to refresh instead of showing yesterday's tasks as today's." ] },
    { title: "Priorities, dates, and recurrence", body: [
      "Priorities run from Urgent (red) through High, Medium, and Low to None. Smart sort puts overdue and urgent work first.",
      "Dates and times are always shown in English (en-US) format, whatever your phone language is.",
      "Recurrence can repeat daily, weekly, monthly, or yearly, every 1 to 365 steps. Monthly tasks on the 31st move to the last day of shorter months." ] },
    { title: "Subtasks", body: [
      "Break a task into steps in the editor. Tick steps off there; the card shows progress such as 2/5 with a gold progress bar.",
      "Search also matches subtask titles." ] },
    { title: "Reminders", body: [
      "In the editor, choose a reminder: at the due time, or 5, 10, 15, 30, or 60 minutes before, or 1 day before. A task needs a due date; without a time, 09:00 is used.",
      "On Android, TaskForge schedules a real system notification through its native bridge, so reminders can arrive while the app is closed. Android may ask for notification permission the first time; allow it for reminders to appear.",
      "Reminders are restored automatically after your phone restarts, and tapping a reminder opens that task. Honest limits: Android battery savers can delay notifications, reminders use inexact scheduling to avoid special exact-alarm permission so one can arrive a few minutes late, and if you force-stop TaskForge in Android settings its reminders stay silent until you open the app again. If notifications are blocked, TaskForge still shows due and overdue tasks when you open it." ] },
    { title: "Search, filters, and sorting", body: [
      "Tap the search icon (⌕) to search titles, notes, subtasks, and label names, and to filter by due date and priority. Label chips above the list filter by label; Clear filters resets everything, and Save as smart list keeps the current combination.",
      "Sort by Smart, Due date, Priority, Title, or Newest. Your sort choice is remembered." ] },
    { title: "Backup and restore", body: [
      "Menu → Backup & restore exports one JSON file with all projects, labels, smart lists, tasks, and your streak history. Android opens the system save picker so you choose where the file goes. Keep it somewhere safe.",
      "Import replaces the current data after confirmation and keeps a safety copy of the data it replaced, so you can undo the import from the message that appears or later in Backup & restore. Imported files are checked field by field: unknown or unsafe content is dropped, sizes are capped, TaskForge tells you how much could not be kept, and a file that is not a TaskForge backup is rejected without touching your data. Deleting a task can also be undone from the message that appears.",
      "If saved data ever cannot be loaded completely, TaskForge preserves the original copy instead of overwriting it; restore, export, or discard it in Backup & restore. If storage fills up, a red banner stays on screen and the change is not saved until you export a backup and remove old tasks.",
      "Deleting the app deletes its data. Export a backup first if you want to keep it." ] },
    { title: "Your data and privacy", body: [
      "TaskForge works fully offline and has no account. Tasks are stored only in this app's private storage on your phone and are never sent anywhere.",
      "The only network-free exception is you: a backup file goes wherever you choose to save or share it." ] },
    { title: "Accessibility and comfort", body: [
      "Turn on Reduce motion in the menu to calm animations; TaskForge also respects your system reduced-motion setting.",
      "All controls are at least 44 px tall, text stays readable, and long titles wrap instead of overflowing." ] },
    { title: "Troubleshooting", body: [
      "A reminder did not appear: check Android Settings → Apps → TaskForge → Notifications, and exclude TaskForge from aggressive battery saving if your phone offers that.",
      "A task seems missing: check the selected project, clear search and filters, and look in Archive.",
      "Import failed: make sure the file is an unedited TaskForge backup and under 20 MB.",
      "Dates look wrong: confirm the due date and time in the task editor; TaskForge always displays English dates." ] },
    { title: "About, Pro, and contributors", body: [
      "TaskForge is a FORGE app. The free version is the complete task manager described in this guide.",
      "No Pro checkout is configured yet, so the app does not pretend one exists. To support A.R.J, tap the coffee icon — it opens the official donate page.",
      "Verified bug reporters may opt in to be credited by name and GitHub profile as development contributors. A.R.J remains the owner; no credit is added without consent and verification." ] },
    { title: "Back button", body: [
      "Pressing Android Back on the main screen asks Stay or Exit before TaskForge closes.",
      "Inside the app, Back closes the open panel or returns to the previous screen immediately. The task editor and other sheets ask before discarding unsaved edits." ] }
  ];
})(typeof self !== "undefined" ? self : this);
