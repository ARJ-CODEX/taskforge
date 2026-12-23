/* TaskForge app by A.R.J. FORGE brand. Copyright (c) A.R.J. All rights reserved. */
(function () {
  "use strict";
  var Core = window.TaskForgeCore;
  var KEY = "taskforge.v1";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var PRESERVED_KEY = KEY + ".preserved";
  var CORRUPT_KEY = KEY + ".corrupt";
  var PREIMPORT_KEY = KEY + ".preimport";
  /* Boot never overwrites stored data. If sanitizing dropped or
     shortened anything, or the stored JSON is unreadable, the original
     text is preserved under a side key and can be restored or exported
     from Backup & restore; the cleaned state is only written on the
     next real change (C3). */
  function load() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { /* unavailable */ }
    if (raw) {
      try {
        var report = Core.emptyReport();
        var loaded = Core.sanitizeState(JSON.parse(raw), report);
        var dropped = report.tasksDropped + report.projectsDropped +
          report.subtasksDropped + report.completionsDropped + report.truncated;
        if (dropped > 0) {
          try {
            if (localStorage.getItem(PRESERVED_KEY) !== raw)
              localStorage.setItem(PRESERVED_KEY, raw);
          } catch (e) { /* preserve best-effort */ }
          return { state: loaded, fresh: false,
            notice: "Some saved items could not be loaded (" +
              Core.reportSummary(report) + "). The original data is " +
              "preserved in Backup & restore." };
        }
        return { state: loaded, fresh: false, notice: "" };
      } catch (e) {
        try {
          if (!localStorage.getItem(CORRUPT_KEY))
            localStorage.setItem(CORRUPT_KEY, raw);
          if (localStorage.getItem(PRESERVED_KEY) !== raw)
            localStorage.setItem(PRESERVED_KEY, raw);
        } catch (err) { /* storage unavailable */ }
        return { state: Core.defaultState(), fresh: false,
          notice: "Saved data could not be read, so TaskForge started " +
            "empty. The unreadable copy is preserved in Backup & restore." };
      }
    }
    var state = Core.defaultState();
    var today = Core.dateKey(new Date());
    state.projects.push({ id: "home", name: "Home", color: "red", archived: false });
    state.projects.push({ id: "work", name: "Work", color: "gold", archived: false });
    state.tasks = [
      Core.sanitizeTask({ id: "welcome-1", title: "Welcome to TaskForge — tap me to edit",
        notes: "Set a priority, due date, recurrence, reminder, and subtasks here.",
        projectId: "inbox", priority: "high", due: today, time: "09:00",
        subtasks: [{ id: "w1", title: "Try the Board view", done: false },
                   { id: "w2", title: "Open the user guide", done: false }] }, { inbox: 1 }),
      Core.sanitizeTask({ id: "welcome-2", title: "Plan the week",
        projectId: "work", priority: "medium", due: Core.dateKey(Core.addDays(new Date(), 1)),
        recurrence: "weekly" }, { work: 1 }),
      Core.sanitizeTask({ id: "welcome-3", title: "Water the plants",
        projectId: "home", priority: "low", due: today, recurrence: "daily", interval: 2 }, { home: 1 })
    ];
    return { state: state, fresh: true, notice: "" };
  }
  var boot = load();
  var state = boot.state;
  var ui = { view: "list", projectId: "all", query: "", due: "all",
             priority: "all", sort: state.settings.sort || "smart", archive: false };
  var reminderTimer = null;
  var toastTimer = null;
  var searchTimer = null;
  var sheetToken = 0;
  /* Native reminder diff cache: id -> "at|title" currently scheduled with
     Android. Diffing means unrelated saves make zero bridge calls, and
     deleted/imported-away tasks get their alarms cancelled (no ghosts). */
  var scheduledReminders = Object.create(null);
  /* One shared history entry represents "an overlay (drawer or sheet) is
     open", so Back closes the overlay instead of leaving the app, and
     replacing a sheet (editor -> confirm) never stacks dead entries. */
  var overlayHistory = false;
  var ignoreNextPop = false;
  var sheetOpen = false;
  var confirmOpen = false;
  var activeFormDirty = null; /* () => bool, set by the task editor (H4) */
  var pendingExternalRaw = null; /* storage event queued behind a sheet (M8) */
  /* CSS uses @media (min-width:900px); ask the same engine instead of
     innerWidth so JS and CSS can never disagree at exactly 900px (M10). */
  function isDesktop() {
    return window.matchMedia
      ? window.matchMedia("(min-width: 900px)").matches
      : isDesktop();
  }
  var drawerOpen = false;
  var lastFocus = null;

  /* localStorage in Android WebView is finite (~5 MB). Refuse before
     writing past a safe budget instead of failing mid-mutation with
     a success toast on top (C2). */
  var STORAGE_LIMIT = 4000000;
  function showStorageBanner(msg) {
    var el = $("#storageBanner");
    if (!el) return;
    $("#storageBannerText").textContent = msg;
    el.hidden = false;
  }
  function hideStorageBanner() {
    var el = $("#storageBanner");
    if (el) el.hidden = true;
  }
  /* Returns true only when the state really reached storage. A
     persistent banner (never overwritten by toasts) reports failure;
     callers must not show success when this returns false. */
  function save() {
    var text;
    try { text = JSON.stringify(state); } catch (e) { text = null; }
    if (!text || text.length > STORAGE_LIMIT) {
      showStorageBanner("Storage is full: your latest change was NOT saved. " +
        "Export a backup and remove old tasks, then try again.");
      return false;
    }
    try {
      localStorage.setItem(KEY, text);
    } catch (e) {
      showStorageBanner("Storage is full: your latest change was NOT saved. " +
        "Export a backup and remove old tasks, then try again.");
      return false;
    }
    hideStorageBanner();
    syncReminders();
    return true;
  }
  function snapshot() { return JSON.stringify(state); }
  /* Save, or roll the in-memory state back to `prev` so memory and
     storage never silently diverge. Success toast only on real save. */
  function commit(prev, successMsg, actionLabel, actionFn) {
    if (save()) {
      if (successMsg) toast(successMsg, actionLabel, actionFn);
      return true;
    }
    if (prev) {
      state = JSON.parse(prev);
      ui.sort = state.settings.sort || "smart";
      var sel = $("#sortSelect"); if (sel) sel.value = ui.sort;
      applyMotion();
      syncReminders();
      render();
    }
    return false;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(msg, actionLabel, actionFn) {
    var el = $("#toast");
    el.textContent = "";
    var span = document.createElement("span");
    span.textContent = msg;
    el.appendChild(span);
    if (actionLabel && actionFn) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-action";
      btn.textContent = actionLabel;
      btn.addEventListener("click", function () {
        el.hidden = true;
        if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
        actionFn();
      });
      el.appendChild(btn);
    }
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; toastTimer = null; },
      actionLabel ? 9000 : 3400);
  }
  function projectById(id) {
    return state.projects.filter(function (p) { return p.id === id; })[0] || state.projects[0];
  }
  function todayKey() { return Core.dateKey(new Date()); }
  function visibleTasks() {
    var list = Core.filterTasks(state.tasks, { archived: ui.archive,
      projectId: ui.projectId, query: ui.query, due: ui.due,
      priority: ui.priority, todayKey: todayKey() });
    return list.sort(function (a, b) { return Core.compareTasks(a, b, ui.sort, todayKey()); });
  }

  /* ---------- Reminders: native bridge + one in-app timer (no zombies) ---------- */
  function syncReminders() {
    if (reminderTimer) { clearTimeout(reminderTimer); reminderTimer = null; }
    var now = Date.now(), next = null;
    var desired = Object.create(null);
    state.tasks.forEach(function (t) {
      var at = Core.reminderAt(t);
      if (at > now) {
        desired[t.id] = at + "|" + t.title;
        if (!next || at < next.at) next = { at: at, task: t };
      }
    });
    if (window.TaskForgeNative && window.TaskForgeNative.schedule) {
      /* Cache only what the bridge confirms (schedule/cancel return
         booleans); a failed call is retried on the next sync instead
         of being remembered as done (M5). */
      Object.keys(scheduledReminders).forEach(function (id) {
        if (!desired[id]) {
          try {
            if (window.TaskForgeNative.cancel(id) === true)
              delete scheduledReminders[id];
          } catch (e) { /* keep cache; retry later */ }
        }
      });
      Object.keys(desired).forEach(function (id) {
        if (scheduledReminders[id] !== desired[id]) {
          var t = state.tasks.filter(function (x) { return x.id === id; })[0];
          try {
            if (t && window.TaskForgeNative.schedule(id, Core.reminderAt(t), t.title) === true)
              scheduledReminders[id] = desired[id];
          } catch (e) { /* not cached; retry later */ }
        }
      });
    }
    if (next) {
      /* setTimeout overflows past ~24.8 days; the callback re-checks the
         clock and re-arms instead of toasting a far-future reminder early. */
      var delay = Math.min(next.at - now, 2147483647);
      reminderTimer = setTimeout(function () {
        reminderTimer = null;
        if (next.at > Date.now() + 1000) { syncReminders(); return; }
        toast("Reminder: " + next.task.title);
        syncReminders();
      }, delay);
    }
  }
  /* Cancel alarm AND any already-posted notification for a task, even
     when this session never scheduled it (M4 ghost notifications). */
  function cancelNative(id) {
    if (window.TaskForgeNative && window.TaskForgeNative.cancel) {
      try {
        if (window.TaskForgeNative.cancel(id) === true)
          delete scheduledReminders[id];
      } catch (e) { /* bridge unavailable */ }
    }
  }
  window.addEventListener("pagehide", function () {
    if (reminderTimer) { clearTimeout(reminderTimer); reminderTimer = null; }
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
  });

  /* ---------- Rendering ---------- */
  function priLabel(p) {
    return { urgent: "Urgent", high: "High", medium: "Medium", low: "Low", none: "" }[p];
  }
  function taskCard(t, board) {
    var doneSubs = t.subtasks.filter(function (s) { return s.done; }).length;
    var overdue = t.due && t.due < todayKey() && t.status !== "done";
    var chips = "";
    if (t.due) chips += '<span class="chip' + (overdue ? " overdue" : "") + '">◷ ' +
      esc(Core.formatDue(t)) + (overdue ? " · Overdue" : "") + "</span>";
    if (t.recurrence !== "none") chips += '<span class="chip">↻ Every ' +
      (t.interval > 1 ? t.interval + " " : "") +
      { daily: "day", weekly: "week", monthly: "month", yearly: "year" }[t.recurrence] +
      (t.interval > 1 ? "s" : "") + "</span>";
    if (t.priority !== "none") chips += '<span class="chip pri-' + t.priority + '">⚑ ' +
      priLabel(t.priority) + "</span>";
    chips += '<span class="chip"><span class="dot dot-' + projectById(t.projectId).color +
      ' dot-sm"></span> ' +
      esc(projectById(t.projectId).name) + "</span>";
    if (t.reminderMin >= 0) chips += '<span class="chip">🔔 Reminder</span>';
    var progress = t.subtasks.length
      ? '<div class="progress" aria-hidden="true"><i data-w="' +
        Math.round(doneSubs * 100 / t.subtasks.length) + '"></i></div>' +
        '<span class="chip">Subtasks ' + doneSubs + "/" + t.subtasks.length + "</span>"
      : "";
    var move = "";
    if (board) {
      move = '<div class="move-row">' + Core.STATUSES.filter(function (s) { return s !== t.status; })
        .map(function (s) {
          return '<button type="button" class="small-btn" data-move="' + s + '" data-id="' + t.id +
            '">Move to ' + { todo: "To do", doing: "Doing", done: "Done" }[s] + "</button>";
        }).join("") + "</div>";
    }
    if (ui.archive) {
      move = '<div class="move-row"><button type="button" class="small-btn" data-restore="' +
        t.id + '">Restore</button><button type="button" class="small-btn" data-delete="' +
        t.id + '">Delete</button></div>';
    }
    return '<article class="task-card pri-' + t.priority + (t.status === "done" ? " done" : "") +
      '" data-card="' + t.id + '">' +
      '<button type="button" class="check-btn" data-toggle="' + t.id + '" aria-label="' +
      (t.status === "done" ? "Reopen task" : "Complete task") + ': ' + esc(t.title) + '">' +
      '<span aria-hidden="true">' + (t.status === "done" ? "✓" : "") + "</span></button>" +
      '<button type="button" class="task-body" data-edit="' + t.id + '">' +
      '<span class="task-title">' + esc(t.title) + "</span>" +
      (chips ? '<span class="task-meta">' + chips + "</span>" : "") + progress +
      "</button>" + move + "</article>";
  }
  function emptyState(glyph, title, body) {
    return '<div class="empty"><span class="glyph" aria-hidden="true">' + glyph +
      "</span><strong>" + esc(title) + "</strong>" + esc(body) + "</div>";
  }
  /* DOM caps keep a 5,000-task list fluid: rendering every card (or every
     agenda occurrence) freezes the WebView. Counts stay exact; a note
     says how to narrow down. */
  var LIST_CAP = 300, BOARD_CAP = 100, AGENDA_DAY_CAP = 30;
  function moreNote(shown, total) {
    return shown < total
      ? '<p class="foot-note">Showing ' + shown + " of " + total +
        ". Search or filter to narrow the list.</p>" : "";
  }
  function renderList(tasks) {
    if (!tasks.length) return emptyState("◆",
      ui.archive ? "Archive is empty" : "Nothing here yet",
      ui.archive ? "Archived tasks will appear here and can be restored."
        : "Add your first task below — try: Call the bank tomorrow 10:00 p2");
    if (ui.archive) return '<div class="task-list">' +
      tasks.slice(0, LIST_CAP).map(function (t) { return taskCard(t); }).join("") +
      "</div>" + moreNote(Math.min(tasks.length, LIST_CAP), tasks.length);
    var groups = [
      ["Overdue", tasks.filter(function (t) { return t.due && t.due < todayKey() && t.status !== "done"; })],
      ["Today", tasks.filter(function (t) { return t.due === todayKey() && t.status !== "done"; })],
      ["Upcoming", tasks.filter(function (t) { return t.due && t.due > todayKey() && t.status !== "done"; })],
      ["No date", tasks.filter(function (t) { return !t.due && t.status !== "done"; })],
      ["Done", tasks.filter(function (t) { return t.status === "done"; })]
    ];
    var budget = LIST_CAP, shown = 0;
    var html = groups.filter(function (g) { return g[1].length; }).map(function (g) {
      var slice = g[1].slice(0, Math.max(0, budget));
      budget -= slice.length; shown += slice.length;
      if (!slice.length) return "";
      return '<div class="section-h"><h2>' + g[0] + "</h2><span>" + g[1].length +
        '</span></div><div class="task-list">' +
        slice.map(function (t) { return taskCard(t); }).join("") + "</div>";
    }).join("");
    return html + moreNote(shown, tasks.length);
  }
  function renderBoard(tasks) {
    var cols = [["todo", "To do"], ["doing", "Doing"], ["done", "Done"]];
    return '<div class="board">' + cols.map(function (c) {
      var items = tasks.filter(function (t) { return t.status === c[0]; });
      return '<section class="board-col" aria-label="' + c[1] + '"><h2>' + c[1] +
        "<span>" + items.length + "</span></h2>" +
        (items.length
          ? items.slice(0, BOARD_CAP).map(function (t) { return taskCard(t, true); }).join("") +
            moreNote(Math.min(items.length, BOARD_CAP), items.length)
          : emptyState("▦", "Empty column", "Move a task here from another column.")) +
        "</section>";
    }).join("") + "</div>";
  }
  function renderAgenda(tasks) {
    var start = new Date(), html = "", any = false;
    /* Expand each task once over the whole window, then bucket by day. */
    var startKey = Core.dateKey(start);
    var endKey = Core.dateKey(Core.addDays(start, 13));
    var byDay = {}, dayCounts = {};
    tasks.forEach(function (t) {
      if (t.status === "done" || !t.due) return;
      Core.expandRecurrence(t.due, t.recurrence, t.interval, startKey, endKey, 14)
        .forEach(function (key) {
          dayCounts[key] = (dayCounts[key] || 0) + 1;
          var bucket = byDay[key] || (byDay[key] = []);
          if (bucket.length < AGENDA_DAY_CAP) bucket.push(t);
        });
    });
    for (var i = 0; i < 14; i++) {
      var day = Core.addDays(start, i), key = Core.dateKey(day);
      var items = byDay[key] || [];
      var label = i === 0 ? "Today" : i === 1 ? "Tomorrow"
        : day.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
      html += '<div class="section-h"><h2>' + esc(label) + "</h2><span>" +
        esc(day.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })) +
        '</span></div>';
      html += items.length
        ? '<div class="task-list">' + items.map(function (t) { return taskCard(t); }).join("") +
          "</div>" + moreNote(items.length, dayCounts[key] || items.length)
        : '<p class="foot-note">No tasks scheduled.</p>';
      if (items.length) any = true;
    }
    return (any ? "" : emptyState("▤", "A clear two weeks",
      "Give a task a due date and it will appear in the agenda.")) + html;
  }
  function renderStats() {
    var s = Core.computeStats(state, new Date());
    var circ = 2 * Math.PI * 52;
    var max = Math.max.apply(null, s.last7.map(function (d) { return d.count; }).concat([1]));
    return '<div class="ring-wrap"><svg class="ring" width="150" height="150" viewBox="0 0 150 150" role="img" aria-label="' +
      s.percent + ' percent complete"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#e01e2b"/><stop offset="1" stop-color="#f5c542"/></linearGradient></defs>' +
      '<circle class="track" cx="75" cy="75" r="52"/><circle class="bar" cx="75" cy="75" r="52" ' +
      'stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' +
      (circ * (1 - s.percent / 100)).toFixed(1) + '"/></svg></div>' +
      '<p class="center-note"><strong class="big-pct">' +
      s.percent + "%</strong> complete</p>" +
      '<div class="stat-grid">' +
      [["Open", s.open], ["Done", s.done], ["Due today", s.dueToday],
       ["Overdue", s.overdue], ["Day streak 🔥", s.streak], ["Total", s.total]]
        .map(function (x) { return '<div class="stat-card"><b>' + x[1] + "</b><span>" + x[0] + "</span></div>"; }).join("") +
      '</div><div class="section-h"><h2>Last 7 days</h2><span>completions per day</span></div>' +
      '<div class="bars">' + s.last7.map(function (d) {
        var day = Core.parseDateKey(d.key);
        return '<div class="bar-col"><small>' + d.count + '</small><i data-h="' +
          Math.max(4, Math.round(d.count * 74 / max)) + '"></i><small>' +
          day.toLocaleDateString("en-US", { weekday: "narrow" }) + "</small></div>";
      }).join("") + "</div>";
  }
  function renderProjects() {
    var counts = Object.create(null);
    state.tasks.forEach(function (t) {
      if (!t.archived && t.status !== "done") counts[t.projectId] = (counts[t.projectId] || 0) + 1;
    });
    var all = [{ id: "all", name: "All projects", color: "gold" }].concat(state.projects);
    $("#projectList").innerHTML = all.map(function (p) {
      var n = p.id === "all"
        ? Object.keys(counts).reduce(function (a, k) { return a + counts[k]; }, 0)
        : (counts[p.id] || 0);
      return '<button type="button" class="project-btn' + (ui.projectId === p.id && !ui.archive ? " active" : "") +
        '" data-project="' + p.id + '" aria-pressed="' +
        (ui.projectId === p.id && !ui.archive) + '"><span class="dot dot-' + p.color + '"></span>' +
        esc(p.name) + '<span class="count">' + n + "</span></button>";
    }).join("");
  }
  function render() {
    var tasks = visibleTasks();
    var titles = { list: "List", board: "Board", agenda: "Agenda", stats: "Stats" };
    $("#viewTitle").textContent = ui.archive ? "Archive"
      : (ui.projectId === "all" ? titles[ui.view] : projectById(ui.projectId).name);
    var stats = Core.computeStats(state, new Date());
    $("#viewSub").textContent = stats.dueToday + " due today · " + stats.overdue +
      " overdue · " + stats.streak + "-day streak";
    $$("#bottomNav .nav-btn").forEach(function (b) {
      var active = b.dataset.view === ui.view && !ui.archive;
      b.classList.toggle("active", active);
      if (active) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    var html = ui.archive ? renderList(tasks)
      : ui.view === "board" ? renderBoard(tasks)
      : ui.view === "agenda" ? renderAgenda(tasks)
      : ui.view === "stats" ? renderStats()
      : renderList(tasks);
    var view = $("#view");
    view.innerHTML = '<div class="view-anim">' + html + "</div>";
    $$("[data-w]", view).forEach(function (el) { el.style.width = el.dataset.w + "%"; });
    $$("[data-h]", view).forEach(function (el) { el.style.height = el.dataset.h + "px"; });
    renderProjects();
  }

  /* ---------- Sheets (editor / guide / backup / about / confirm) ---------- */
  function ensureOverlayHistory() {
    if (overlayHistory) return;
    try {
      history.pushState({ taskforgeOverlay: true }, "");
      overlayHistory = true;
    } catch (e) { /* history unavailable; overlays still work visually */ }
  }
  function releaseOverlayHistory() {
    if (!overlayHistory || sheetOpen || drawerOpen) return;
    overlayHistory = false;
    ignoreNextPop = true;
    try { history.back(); } catch (e) { ignoreNextPop = false; }
  }
  function restoreFocus() {
    if (lastFocus && document.contains(lastFocus)) {
      if (!isDesktop() && $("#drawer").contains(lastFocus))
        $("#menuBtn").focus();
      else lastFocus.focus();
    }
    lastFocus = null;
  }
  function openSheet(title, bodyHtml) {
    if (!sheetOpen) lastFocus = document.activeElement;
    sheetOpen = true;
    var token = ++sheetToken;
    $("#sheetRoot").innerHTML =
      '<div class="sheet-scrim" data-close></div>' +
      '<section class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<div class="sheet-head"><h2>' + esc(title) + '</h2>' +
      '<button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div>' +
      bodyHtml + "</section>";
    ensureOverlayHistory();
    var first = $(".sheet input, .sheet textarea, .sheet select, .sheet button:not([data-close])");
    if (first) setTimeout(function () { if (token === sheetToken) first.focus(); }, 60);
    return $(".sheet");
  }
  function closeSheet() {
    if (!sheetOpen) return;
    sheetOpen = false;
    activeFormDirty = null;
    sheetToken++;
    $("#sheetRoot").innerHTML = "";
    restoreFocus();
    releaseOverlayHistory();
    applyPendingExternal();
  }
  window.addEventListener("popstate", function () {
    if (ignoreNextPop) { ignoreNextPop = false; return; }
    overlayHistory = false;
    if (confirmOpen) { closeConfirm(false); return; }
    if (sheetOpen) {
      sheetOpen = false;
      activeFormDirty = null;
      sheetToken++;
      $("#sheetRoot").innerHTML = "";
      if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
      lastFocus = null;
      applyPendingExternal();
    } else if (drawerOpen) {
      closeDrawerVisual();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (confirmOpen) { closeConfirm(true); return; }
      closeSheet(); closeDrawer(); return;
    }
    if (e.key === "Tab" && sheetOpen) {
      /* Focus trap: aria-modal must be real, not decorative. */
      var scope = confirmOpen ? ".confirm-card" : ".sheet";
      var focusables = $$(scope + " button, " + scope + " input, " + scope +
        " select, " + scope + " textarea, " + scope + " [tabindex]")
        .filter(function (el) {
          return !el.disabled && el.offsetParent !== null;
        });
      if (!focusables.length) return;
      var firstEl = focusables[0], lastEl = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === firstEl ||
          !$(scope).contains(document.activeElement))) {
        e.preventDefault(); lastEl.focus();
      } else if (!e.shiftKey && (document.activeElement === lastEl ||
          !$(scope).contains(document.activeElement))) {
        e.preventDefault(); firstEl.focus();
      }
    }
  });

  /* Confirm is a nested overlay above the sheet: cancelling it returns
     to the editor with every unsaved edit intact (H2). It never
     replaces the sheet DOM. */
  var confirmReturnFocus = null;
  function closeConfirm(cancelled) {
    if (!confirmOpen) return;
    confirmOpen = false;
    var root = $("#confirmRoot");
    var onCancel = root._onCancel;
    root._onCancel = null;
    root.innerHTML = "";
    if (confirmReturnFocus && document.contains(confirmReturnFocus))
      confirmReturnFocus.focus();
    confirmReturnFocus = null;
    if (cancelled && onCancel) onCancel();
    applyPendingExternal();
  }
  function confirmSheet(title, body, confirmLabel, onConfirm, opts) {
    opts = opts || {};
    confirmReturnFocus = document.activeElement;
    confirmOpen = true;
    var root = $("#confirmRoot");
    root._onCancel = opts.onCancel || null;
    root.innerHTML =
      '<div class="confirm-scrim"></div>' +
      '<section class="confirm-card" role="alertdialog" aria-modal="true" aria-label="' +
      esc(title) + '"><h2>' + esc(title) + "</h2><p>" + esc(body) + "</p>" +
      '<div class="sheet-actions">' +
      '<button type="button" class="ghost-btn" id="confirmCancel">' +
      esc(opts.cancelLabel || "Cancel") + "</button>" +
      (opts.altLabel
        ? '<button type="button" class="ghost-btn" id="confirmAlt">' +
          esc(opts.altLabel) + "</button>" : "") +
      '<button type="button" class="danger-btn" id="confirmYes">' +
      esc(confirmLabel) + "</button></div></section>";
    ensureOverlayHistory();
    $("#confirmCancel", root).addEventListener("click", function () { closeConfirm(true); });
    $(".confirm-scrim", root).addEventListener("click", function () { closeConfirm(true); });
    if (opts.altLabel) $("#confirmAlt", root).addEventListener("click", function () {
      closeConfirm(false); if (opts.onAlt) opts.onAlt();
    });
    $("#confirmYes", root).addEventListener("click", function () {
      closeConfirm(false); onConfirm();
    });
    $("#confirmCancel", root).focus();
  }

  function taskEditor(task) {
    var isNew = !task;
    var t = task || Core.sanitizeTask({ title: "New task",
      projectId: ui.projectId !== "all" ? ui.projectId : "inbox" }, { inbox: 1 });
    if (isNew) t.title = "";
    var subs = t.subtasks.map(function (s) { return { id: s.id, title: s.title, done: s.done }; });
    function subRows() {
      return subs.map(function (s, i) {
        return '<div class="sub-row' + (s.done ? " done" : "") + '">' +
          '<input type="checkbox" data-sub-done="' + i + '"' + (s.done ? " checked" : "") +
          ' aria-label="Subtask done: ' + esc(s.title) + '"><span>' + esc(s.title) + "</span>" +
          '<button type="button" class="small-btn" data-sub-del="' + i + '" aria-label="Delete subtask">✕</button></div>';
      }).join("") || '<p class="foot-note">No subtasks yet.</p>';
    }
    var sheet = openSheet(isNew ? "New task" : "Edit task",
      '<label class="field">Title<input id="fTitle" maxlength="300" value="' + esc(t.title) +
        '" placeholder="What needs doing?"></label>' +
      '<label class="field">Notes<textarea id="fNotes" maxlength="10000" placeholder="Details, links, context…">' +
        esc(t.notes) + "</textarea></label>" +
      '<div class="field-row"><label class="field">Project<select id="fProject">' +
        state.projects.map(function (p) {
          return '<option value="' + p.id + '"' + (p.id === t.projectId ? " selected" : "") + ">" + esc(p.name) + "</option>";
        }).join("") + "</select></label>" +
      '<label class="field">Status<select id="fStatus">' +
        [["todo", "To do"], ["doing", "Doing"], ["done", "Done"]].map(function (o) {
          return '<option value="' + o[0] + '"' + (o[0] === t.status ? " selected" : "") + ">" + o[1] + "</option>";
        }).join("") + "</select></label></div>" +
      '<div class="field-row"><label class="field">Priority<select id="fPriority">' +
        [["none", "None"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["urgent", "Urgent"]]
          .map(function (o) {
            return '<option value="' + o[0] + '"' + (o[0] === t.priority ? " selected" : "") + ">" + o[1] + "</option>";
          }).join("") + "</select></label>" +
      '<label class="field">Reminder<select id="fReminder">' +
        [[-1, "No reminder"], [0, "At due time"], [5, "5 minutes before"], [10, "10 minutes before"],
         [15, "15 minutes before"], [30, "30 minutes before"], [60, "1 hour before"], [1440, "1 day before"]]
          .map(function (o) {
            return '<option value="' + o[0] + '"' + (o[0] === t.reminderMin ? " selected" : "") + ">" + o[1] + "</option>";
          }).join("") + "</select></label></div>" +
      '<div class="field-row"><label class="field">Due date<input id="fDue" type="date" lang="en" value="' + esc(t.due) + '"></label>' +
      '<label class="field">Due time<input id="fTime" type="time" lang="en" value="' + esc(t.time) + '"></label></div>' +
      '<div class="field-row"><label class="field">Repeat<select id="fRecurrence">' +
        [["none", "Never"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["yearly", "Yearly"]]
          .map(function (o) {
            return '<option value="' + o[0] + '"' + (o[0] === t.recurrence ? " selected" : "") + ">" + o[1] + "</option>";
          }).join("") + "</select></label>" +
      '<label class="field">Every (steps)<input id="fInterval" type="number" inputmode="numeric" min="1" max="365" value="' +
        t.interval + '"></label></div>' +
      '<h3 class="gold-h">Subtasks</h3><div id="subList">' + subRows() + "</div>" +
      '<div class="field-row"><label class="field">New subtask<input id="fSub" maxlength="300" placeholder="Add a step"></label>' +
      '<div class="field"><span>&nbsp;</span><button type="button" class="ghost-btn" id="addSub">+ Add subtask</button></div></div>' +
      '<p class="foot-note" id="dirtyNote" hidden>Unsaved changes</p>' +
      '<div class="sheet-actions"><button type="button" class="ghost-btn" data-close>Cancel</button>' +
      '<button type="button" class="primary-btn" id="saveTask">' + (isNew ? "Add task" : "Save task") + "</button></div>" +
      (isNew ? "" : '<div class="sheet-actions">' +
        '<button type="button" class="small-btn" id="dupTask">Duplicate</button>' +
        '<button type="button" class="small-btn" id="archiveTask">' + (t.archived ? "Restore" : "Archive") + "</button>" +
        '<button type="button" class="danger-btn" id="deleteTask">Delete</button></div>'));

    /* Dirty tracking covers subtask add/toggle/delete too, which the
       generic input tracker cannot see because rows are re-rendered
       (H4). Back/close prompts consult activeFormDirty. */
    function formSnapshot() {
      return JSON.stringify([$("#fTitle", sheet).value, $("#fNotes", sheet).value,
        $("#fProject", sheet).value, $("#fStatus", sheet).value,
        $("#fPriority", sheet).value, $("#fReminder", sheet).value,
        $("#fDue", sheet).value, $("#fTime", sheet).value,
        $("#fRecurrence", sheet).value, $("#fInterval", sheet).value,
        $("#fSub", sheet).value, subs]);
    }
    var initialForm = formSnapshot();
    function formDirty() {
      return document.contains(sheet) && formSnapshot() !== initialForm;
    }
    activeFormDirty = formDirty;
    function refreshDirtyNote() {
      var note = $("#dirtyNote", sheet);
      if (note) note.hidden = !formDirty();
    }
    sheet.addEventListener("input", refreshDirtyNote);
    sheet.addEventListener("change", refreshDirtyNote);
    function refreshSubs() {
      $("#subList", sheet).innerHTML = subRows(); bindSubs(); refreshDirtyNote();
    }
    function bindSubs() {
      $$("[data-sub-done]", sheet).forEach(function (cb) {
        cb.addEventListener("change", function () {
          subs[+cb.dataset.subDone].done = cb.checked; refreshSubs();
        });
      });
      $$("[data-sub-del]", sheet).forEach(function (btn) {
        btn.addEventListener("click", function () {
          subs.splice(+btn.dataset.subDel, 1); refreshSubs();
        });
      });
    }
    bindSubs();
    $("#addSub", sheet).addEventListener("click", function () {
      var v = $("#fSub", sheet).value.trim();
      if (!v) { toast("Type a subtask first."); return; }
      if (subs.length >= 100) { toast("Subtask limit reached (100)."); return; }
      subs.push({ id: Core.uid("sub"), title: v, done: false });
      $("#fSub", sheet).value = ""; refreshSubs();
    });
    function collect() {
      var title = $("#fTitle", sheet).value.trim();
      if (!title) { toast("Give the task a title."); $("#fTitle", sheet).focus(); return null; }
      var reminderMin = parseInt($("#fReminder", sheet).value, 10);
      if (reminderMin >= 0 && !$("#fDue", sheet).value) {
        toast("Reminders need a due date."); return null;
      }
      var ids = Object.create(null);
      state.projects.forEach(function (p) { ids[p.id] = true; });
      var clean = Core.sanitizeTask({
        id: isNew ? Core.uid("task") : t.id, title: title,
        notes: $("#fNotes", sheet).value, projectId: $("#fProject", sheet).value,
        status: $("#fStatus", sheet).value, priority: $("#fPriority", sheet).value,
        due: $("#fDue", sheet).value, time: $("#fTime", sheet).value,
        recurrence: $("#fRecurrence", sheet).value,
        interval: parseInt(Core.normalizeDigits($("#fInterval", sheet).value), 10),
        reminderMin: reminderMin,
        subtasks: subs, archived: t.archived,
        nextSpawnedFor: t.nextSpawnedFor || "",
        spawnedFrom: t.spawnedFrom || "",
        createdAt: t.createdAt, completedAt: t.completedAt, order: t.order
      }, ids);
      /* Changing the recurrence rule re-arms next-occurrence spawning. */
      if (!isNew && (clean.due !== t.due || clean.recurrence !== t.recurrence ||
          clean.interval !== t.interval)) clean.nextSpawnedFor = "";
      return clean;
    }
    $("#saveTask", sheet).addEventListener("click", function () {
      if (isNew && state.tasks.length >= Core.MAX_TASKS) {
        toast("Task limit reached (" + Core.MAX_TASKS + "). Archive or delete old tasks first.");
        return;
      }
      var clean = collect();
      if (!clean) return;
      var prev = snapshot();
      var was = isNew ? "todo" : t.status;
      if (isNew) state.tasks.push(clean);
      else state.tasks = state.tasks.map(function (x) { return x.id === t.id ? clean : x; });
      var msg = clean.status !== was
        ? applyStatusChange(clean, was)
        : (isNew ? "Task added." : "Task saved.");
      /* On storage failure the editor stays open with edits intact and
         state rolls back; no success toast (C2). */
      if (commit(prev, msg)) { closeSheet(); render(); }
    });
    if (!isNew) {
      /* Archive/duplicate must not silently discard editor edits (H3):
         ask, with save-first as the primary choice. */
      function withFormChoice(actionLabel, fn) {
        if (!formDirty()) { fn(null); return; }
        confirmSheet("Unsaved changes",
          "This editor has unsaved changes. Save them first, or " +
          actionLabel.toLowerCase() + " the last saved version?",
          "Save and " + actionLabel.toLowerCase(),
          function () { var clean = collect(); if (clean) fn(clean); },
          { altLabel: actionLabel + " without saving",
            onAlt: function () { fn(null); } });
      }
      function applyClean(clean) {
        if (!clean) return t;
        var was = t.status;
        state.tasks = state.tasks.map(function (x) { return x.id === t.id ? clean : x; });
        if (clean.status !== was) applyStatusChange(clean, was);
        return clean;
      }
      $("#dupTask", sheet).addEventListener("click", function () {
        withFormChoice("Duplicate", function (clean) {
          if (state.tasks.length >= Core.MAX_TASKS) {
            toast("Task limit reached (" + Core.MAX_TASKS + ")."); return;
          }
          var prev = snapshot();
          var base = applyClean(clean);
          var copy = JSON.parse(JSON.stringify(base));
          copy.id = Core.uid("task");
          copy.title = Core.cleanText(base.title + " (copy)", 300);
          copy.status = "todo"; copy.completedAt = 0; copy.nextSpawnedFor = "";
          copy.spawnedFrom = "";
          copy.subtasks = copy.subtasks.map(function (x) { x.id = Core.uid("sub"); return x; });
          state.tasks.push(copy);
          if (commit(prev, "Task duplicated.")) { closeSheet(); render(); }
        });
      });
      $("#archiveTask", sheet).addEventListener("click", function () {
        withFormChoice(t.archived ? "Restore" : "Archive", function (clean) {
          var prev = snapshot();
          var base = applyClean(clean);
          base.archived = !t.archived;
          var msg = base.archived ? "Task archived." : "Task restored.";
          if (commit(prev, msg)) {
            if (base.archived) cancelNative(base.id);
            closeSheet(); render();
          }
        });
      });
      $("#deleteTask", sheet).addEventListener("click", function () {
        confirmSheet("Delete task?", "\u201c" + t.title + "\u201d will be deleted.",
          "Delete", function () {
            if (deleteTaskWithUndo(t.id)) { closeSheet(); render(); }
          });
      });
    }
  }

  function projectEditor() {
    var sheet = openSheet("New project",
      '<label class="field">Name<input id="pName" maxlength="80" placeholder="e.g. Home, Work, Study"></label>' +
      '<label class="field">Color<select id="pColor">' +
      [["gold", "Gold"], ["red", "Vivid red"], ["amber", "Amber"], ["crimson", "Crimson"], ["bronze", "Bronze"]]
        .map(function (o) { return '<option value="' + o[0] + '">' + o[1] + "</option>"; }).join("") +
      '</select></label><div class="sheet-actions">' +
      '<button type="button" class="ghost-btn" data-close>Cancel</button>' +
      '<button type="button" class="primary-btn" id="saveProject">Create project</button></div>' +
      '<h3 class="gold-h">Manage projects</h3>' +
      state.projects.map(function (p) {
        return '<div class="sub-row"><span class="dot dot-' + p.color + '"></span><span>' + esc(p.name) + "</span>" +
          (p.id === "inbox" ? '<span class="chip">Default</span>'
            : '<button type="button" class="small-btn" data-del-project="' + p.id + '">Delete</button>') + "</div>";
      }).join("") +
      '<p class="foot-note">Deleting a project moves its tasks to Inbox.</p>');
    $("#saveProject", sheet).addEventListener("click", function () {
      var name = $("#pName", sheet).value.trim();
      if (!name) { toast("Give the project a name."); return; }
      if (state.projects.some(function (p) { return p.name.toLowerCase() === name.toLowerCase(); })) {
        toast("A project with that name already exists."); return;
      }
      if (state.projects.length >= Core.MAX_PROJECTS) {
        toast("Project limit reached (" + Core.MAX_PROJECTS + ")."); return;
      }
      var prev = snapshot();
      var p = { id: Core.uid("proj"), name: name, color: $("#pColor", sheet).value, archived: false };
      state.projects.push(p);
      if (commit(prev, "Project created.")) {
        ui.projectId = p.id; ui.archive = false;
        closeSheet(); closeDrawer(); render();
      }
    });
    $$("[data-del-project]", sheet).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = projectById(btn.dataset.delProject);
        confirmSheet("Delete project?", "“" + p.name + "” will be deleted. Its tasks move to Inbox.",
          "Delete project", function () {
            var prev = snapshot();
            var typedName = $("#pName", sheet).value;
            state.tasks.forEach(function (t) { if (t.projectId === p.id) t.projectId = "inbox"; });
            state.projects = state.projects.filter(function (x) { return x.id !== p.id; });
            if (ui.projectId === p.id) ui.projectId = "all";
            if (commit(prev, "Project deleted; tasks moved to Inbox.")) {
              render();
              projectEditor();
              $("#pName").value = typedName;
            }
          });
      });
    });
  }

  function guideSheet() {
    openSheet("User guide", window.TaskForgeGuide.map(function (sec) {
      return '<div class="guide-sec"><h3>' + esc(sec.title) + "</h3>" +
        sec.body.map(function (p) { return "<p>" + esc(p) + "</p>"; }).join("") + "</div>";
    }).join(""));
  }
  function aboutSheet() {
    openSheet("About & Pro",
      '<p><strong class="gold-h">TaskForge</strong> is a FORGE app by A.R.J — ' +
      "projects, board, agenda, recurrence, reminders, stats, and backup, fully offline.</p>" +
      "<p>The free version is complete: every feature in the user guide is included.</p>" +
      "<p>No Pro checkout, sponsor page, or crypto payment is configured yet, so TaskForge does not " +
      "pretend one exists. When A.R.J publishes those details they will appear here; no wallet " +
      "address is shown because none has been published.</p>" +
      '<p>Source and releases: github.com/ARJ-CODEX</p>' +
      '<p class="foot-note">Copyright (c) A.R.J. All rights reserved. Proprietary A.R.J license.</p>');
  }
  function storedCopy(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function exportText(text, name) {
    Core.saveTextFile({ window: window, document: document, URL: URL,
      Blob: Blob, setTimeout: setTimeout }, name, "application/json", text)
    .then(function (r) {
      if (r.ok) toast("Backup exported.");
      else if (r.cancelled && r.unconfirmed)
        toast("Export was cancelled or could not be confirmed, so nothing was marked saved.");
      else if (r.cancelled) toast("Export cancelled or failed. Nothing was saved.");
      else if (r.busy) toast("Finish the current save first.");
      else if (r.reason === "no-native-save")
        toast("Export is not available in this Android build, so nothing was saved. Update TaskForge and try again.");
      else if (r.reason === "too-large")
        toast("This backup is larger than the 20 MB limit, so nothing was saved. Remove old tasks first.");
      else toast("Export failed, so nothing was saved. Please try again.");
    });
  }
  function backupSheet() {
    var preserved = storedCopy(PRESERVED_KEY) || storedCopy(CORRUPT_KEY);
    var preimport = storedCopy(PREIMPORT_KEY);
    var sheet = openSheet("Backup & restore",
      "<p>Export one JSON file with all projects, tasks, and streak history. " +
      "Import replaces current data after confirmation, keeps a safety copy " +
      "of the data it replaces, and validates every field.</p>" +
      '<div class="sheet-actions"><button type="button" class="primary-btn" id="exportBtn">Export backup</button>' +
      '<button type="button" class="ghost-btn" id="importBtn">Import backup</button></div>' +
      (preserved
        ? '<h3 class="gold-h">Preserved original data</h3>' +
          "<p>TaskForge could not load everything from your saved data, so the " +
          "original copy was preserved instead of overwritten. Restore it, " +
          "export it as a file, or discard it.</p>" +
          '<div class="sheet-actions">' +
          '<button type="button" class="ghost-btn" id="restorePreservedBtn">Restore preserved copy</button>' +
          '<button type="button" class="ghost-btn" id="exportPreservedBtn">Export preserved copy</button>' +
          '<button type="button" class="danger-btn" id="discardPreservedBtn">Discard preserved copy</button></div>'
        : "") +
      (preimport
        ? '<h3 class="gold-h">Before last import</h3>' +
          "<p>A safety copy of the data replaced by the last import is kept here.</p>" +
          '<div class="sheet-actions">' +
          '<button type="button" class="ghost-btn" id="restorePreimportBtn">Restore pre-import data</button></div>'
        : "") +
      '<p class="foot-note">Backups contain your task text. Store them somewhere private.</p>');
    $("#exportBtn", sheet).addEventListener("click", function () {
      exportText(Core.makeBackup(state), Core.exportFileName(new Date()));
    });
    $("#importBtn", sheet).addEventListener("click", function () { $("#importFile").click(); });
    if (preserved) {
      $("#exportPreservedBtn", sheet).addEventListener("click", function () {
        exportText(preserved, Core.exportFileName(new Date()).replace(
          "taskforge-backup-", "taskforge-preserved-"));
      });
      $("#discardPreservedBtn", sheet).addEventListener("click", function () {
        confirmSheet("Discard preserved copy?",
          "The preserved original data will be permanently deleted. " +
          "Your current tasks are not affected.",
          "Discard", function () {
            try {
              localStorage.removeItem(PRESERVED_KEY);
              localStorage.removeItem(CORRUPT_KEY);
            } catch (e) { /* ignore */ }
            toast("Preserved copy discarded.");
            backupSheet();
          });
      });
      $("#restorePreservedBtn", sheet).addEventListener("click", function () {
        var parsed;
        try { parsed = JSON.parse(preserved); }
        catch (e) {
          toast("The preserved copy is unreadable JSON. Export it as a file instead.");
          return;
        }
        var rawState = parsed && parsed.app === "TaskForge" && parsed.state
          ? parsed.state : parsed;
        var report = Core.emptyReport();
        var restored = Core.sanitizeState(rawState, report);
        var summary = Core.reportSummary(report);
        confirmSheet("Restore preserved copy?",
          "This replaces current data with " + restored.tasks.length +
          " task(s) from the preserved copy." +
          (summary ? " Still not loadable: " + summary + "." : ""),
          "Restore", function () {
            var prev = snapshot();
            state = restored;
            ui.projectId = "all"; ui.archive = false; ui.sort = state.settings.sort;
            $("#sortSelect").value = ui.sort;
            if (commit(prev, "Preserved copy restored." +
                (summary ? " (" + summary + ")" : ""))) {
              if (!summary) {
                try {
                  localStorage.removeItem(PRESERVED_KEY);
                  localStorage.removeItem(CORRUPT_KEY);
                } catch (e) { /* ignore */ }
              }
              closeSheet(); render();
            }
          });
      });
    }
    if (preimport) {
      $("#restorePreimportBtn", sheet).addEventListener("click", function () {
        confirmSheet("Restore pre-import data?",
          "This replaces current data with the safety copy kept before the last import.",
          "Restore", function () { undoImport(preimport); });
      });
    }
  }
  /* Undo an import from its safety copy (H6). */
  function undoImport(safetyText) {
    var restored;
    try { restored = Core.sanitizeState(JSON.parse(safetyText)); }
    catch (e) { toast("The safety copy could not be read."); return false; }
    var prev = snapshot();
    state = restored;
    ui.projectId = "all"; ui.archive = false; ui.sort = state.settings.sort;
    $("#sortSelect").value = ui.sort;
    if (commit(prev, "Import undone. Previous data restored.")) {
      try { localStorage.removeItem(PREIMPORT_KEY); } catch (e) { /* ignore */ }
      closeSheet(); render();
      return true;
    }
    return false;
  }
  /* The Android shell reports the save-picker result through
     window.TaskForgeExportResult, installed per-export by
     Core.saveTextFile with an identity-checked settle. */
  $("#importFile").addEventListener("change", function (e) {
    var file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > Core.MAX_BACKUP) {
      toast("Backup file is too large (20 MB limit)."); return;
    }
    file.text().then(function (text) {
      var result;
      try { result = Core.parseBackupWithReport(text); }
      catch (err) { toast(err.message); return; }
      var imported = result.state;
      var summary = Core.reportSummary(result.report);
      confirmSheet("Replace all data?",
        "Importing replaces current projects and tasks with " + imported.tasks.length +
        " task(s) from the backup. A safety copy of your current data is kept " +
        "so the import can be undone." +
        (summary ? " Not everything in the file can be kept: " + summary + "." : ""),
        "Import and replace", function () {
          var prev = snapshot();
          var safetyKept = false;
          try {
            localStorage.setItem(PREIMPORT_KEY, prev);
            safetyKept = true;
          } catch (err) { /* undo stays available in-memory this session */ }
          var removedIds = state.tasks.filter(function (t) {
            return !imported.tasks.some(function (x) { return x.id === t.id; });
          }).map(function (t) { return t.id; });
          state = imported;
          ui.projectId = "all"; ui.archive = false; ui.sort = state.settings.sort;
          $("#sortSelect").value = ui.sort;
          var msg = "Backup imported." + (summary ? " (" + summary + ")" : "") +
            (safetyKept ? "" : " Safety copy could not be stored; undo works until the app closes.");
          if (commit(prev, msg, "Undo import", function () { undoImport(prev); })) {
            removedIds.forEach(cancelNative);
            closeSheet(); render();
          } else if (safetyKept) {
            try { localStorage.removeItem(PREIMPORT_KEY); } catch (err) { /* ignore */ }
          }
        });
    }).catch(function () { toast("Could not read that file."); });
  });

  /* ---------- Task actions ---------- */
  /* Shared by card toggle, board move, and the editor status field, so
     every path counts completions and spawns recurrence identically. */
  function applyStatusChange(t, was) {
    if (t.status === "done" && was !== "done") {
      t.completedAt = Date.now();
      state.completions.push(todayKey());
      if (state.completions.length > 3660)
        state.completions = state.completions.slice(-3660);
      if (t.recurrence !== "none" && t.due && !t.archived) {
        var nextDue = Core.nextOccurrence(t.due, t.recurrence, t.interval);
        if (nextDue && t.nextSpawnedFor !== nextDue) {
          if (state.tasks.length >= Core.MAX_TASKS) {
            return "Done. Task limit reached, so the next occurrence was not created.";
          }
          var next = JSON.parse(JSON.stringify(t));
          next.id = Core.uid("task"); next.due = nextDue; next.status = "todo";
          next.completedAt = 0; next.createdAt = Date.now();
          next.nextSpawnedFor = "";
          next.spawnedFrom = t.id;
          next.subtasks = next.subtasks.map(function (s) {
            return { id: Core.uid("sub"), title: s.title, done: false };
          });
          state.tasks.push(next);
          t.nextSpawnedFor = nextDue;
          return "Done. Next occurrence: " + Core.formatDue(next) + ".";
        }
      }
      return "Task completed. Well done.";
    } else if (t.status !== "done" && was === "done") {
      /* Reopening undoes the completion record (streak/last-7 stay honest)
         but keeps nextSpawnedFor, so re-completing cannot duplicate the
         already-spawned next occurrence. */
      if (t.completedAt) {
        var key = Core.dateKey(new Date(t.completedAt));
        var idx = state.completions.lastIndexOf(key);
        if (idx >= 0) state.completions.splice(idx, 1);
      }
      t.completedAt = 0;
    }
    return "";
  }
  /* Delete with Undo (M2). Deleting a recurrence spawn re-arms its
     parent so reopen + re-complete can spawn it again (M9); the
     posted notification is cancelled too (M4). */
  function deleteTaskWithUndo(id) {
    var index = -1;
    for (var i = 0; i < state.tasks.length; i++)
      if (state.tasks[i].id === id) { index = i; break; }
    if (index < 0) return false;
    var removed = state.tasks[index];
    var prev = snapshot();
    state.tasks.splice(index, 1);
    if (removed.spawnedFrom) {
      state.tasks.forEach(function (t) {
        if (t.id === removed.spawnedFrom && t.nextSpawnedFor === removed.due)
          t.nextSpawnedFor = "";
      });
    }
    var ok = commit(prev, "Task deleted.", "Undo", function () {
      var beforeUndo = snapshot();
      var at = Math.min(index, state.tasks.length);
      state.tasks.splice(at, 0, removed);
      if (removed.spawnedFrom) {
        state.tasks.forEach(function (t) {
          if (t.id === removed.spawnedFrom && !t.nextSpawnedFor)
            t.nextSpawnedFor = removed.due;
        });
      }
      if (commit(beforeUndo, "Task restored.")) render();
    });
    if (ok) cancelNative(id);
    return ok;
  }
  function setStatus(t, status) {
    var was = t.status;
    if (was === status) return;
    var prev = snapshot();
    t.status = status;
    var msg = applyStatusChange(t, was);
    if (commit(prev, msg)) {
      if (status === "done") cancelNative(t.id);
      render();
    }
  }
  $("#view").addEventListener("click", function (e) {
    var toggle = e.target.closest("[data-toggle]");
    var edit = e.target.closest("[data-edit]");
    var move = e.target.closest("[data-move]");
    var restore = e.target.closest("[data-restore]");
    var del = e.target.closest("[data-delete]");
    function find(id) { return state.tasks.filter(function (t) { return t.id === id; })[0]; }
    if (toggle) { var t1 = find(toggle.dataset.toggle);
      if (t1) setStatus(t1, t1.status === "done" ? "todo" : "done"); return; }
    if (move) { var t2 = find(move.dataset.id);
      if (t2) setStatus(t2, move.dataset.move); return; }
    if (restore) { var t3 = find(restore.dataset.restore);
      if (t3) {
        var prev = snapshot();
        t3.archived = false;
        if (commit(prev, "Task restored.")) render();
      } return; }
    if (del) { var t4 = find(del.dataset.delete);
      if (t4) confirmSheet("Delete task?", "\u201c" + t4.title + "\u201d will be deleted.",
        "Delete", function () {
          if (deleteTaskWithUndo(t4.id)) render();
        }); return; }
    if (edit) { var t5 = find(edit.dataset.edit); if (t5) taskEditor(t5); }
  });

  /* ---------- Drawer / nav / filters / quick add ---------- */
  function syncDrawerA11y() {
    var drawer = $("#drawer");
    var mobile = !isDesktop();
    var hidden = mobile && !drawerOpen;
    drawer.setAttribute("aria-hidden", hidden ? "true" : "false");
    /* A closed off-canvas drawer must not be keyboard/screen-reader
       reachable: inert removes it from tab order and the a11y tree. */
    if ("inert" in drawer) drawer.inert = hidden;
  }
  function openDrawer() {
    drawerOpen = true;
    $("#drawer").classList.add("open");
    $("#menuBtn").setAttribute("aria-expanded", "true");
    if (!isDesktop()) {
      $("#scrim").hidden = false;
      ensureOverlayHistory();
    }
    syncDrawerA11y();
  }
  function closeDrawerVisual() {
    var hadFocus = $("#drawer").contains(document.activeElement);
    drawerOpen = false;
    $("#drawer").classList.remove("open");
    $("#menuBtn").setAttribute("aria-expanded", "false");
    $("#scrim").hidden = true;
    syncDrawerA11y();
    if (hadFocus && !isDesktop()) $("#menuBtn").focus();
  }
  /* keepHistory: a sheet is about to open and reuses the overlay entry. */
  function closeDrawer(keepHistory) {
    if (!drawerOpen && isDesktop()) { syncDrawerA11y(); return; }
    closeDrawerVisual();
    if (!keepHistory) releaseOverlayHistory();
  }
  window.addEventListener("resize", syncDrawerA11y);
  $("#menuBtn").addEventListener("click", openDrawer);
  $("#drawerClose").addEventListener("click", closeDrawer);
  $("#scrim").addEventListener("click", closeDrawer);
  $("#projectList").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-project]");
    if (!btn) return;
    ui.projectId = btn.dataset.project; ui.archive = false;
    closeDrawer(); render();
  });
  $("#addProjectBtn").addEventListener("click", function () { closeDrawer(true); projectEditor(); });
  $("#newTaskBtn").addEventListener("click", function () { closeDrawer(true); taskEditor(null); });
  $("#archiveBtn").addEventListener("click", function () {
    ui.archive = true; closeDrawer(); render();
  });
  $("#backupBtn").addEventListener("click", function () { closeDrawer(true); backupSheet(); });
  $("#guideBtn").addEventListener("click", function () { closeDrawer(true); guideSheet(); });
  $("#aboutBtn").addEventListener("click", function () { closeDrawer(true); aboutSheet(); });
  $$("#bottomNav .nav-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ui.view = btn.dataset.view; ui.archive = false; render();
      $("#view").scrollIntoView({ block: "start" });
    });
  });
  $("#searchToggle").addEventListener("click", function () {
    var bar = $("#filterBar");
    bar.hidden = !bar.hidden;
    this.setAttribute("aria-expanded", String(!bar.hidden));
    if (!bar.hidden) $("#searchInput").focus();
  });
  $("#searchInput").addEventListener("input", function () {
    var value = this.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      searchTimer = null; ui.query = value; render();
    }, 120);
  });
  $("#dueFilter").addEventListener("change", function () { ui.due = this.value; render(); });
  $("#priFilter").addEventListener("change", function () { ui.priority = this.value; render(); });
  $("#sortSelect").addEventListener("change", function () {
    var prev = snapshot();
    ui.sort = this.value; state.settings.sort = ui.sort;
    if (commit(prev, "")) render();
  });
  function applyMotion() {
    document.documentElement.classList.toggle("reduced-motion", !!state.settings.reducedMotion);
    $("#motionToggle").checked = !!state.settings.reducedMotion;
  }
  $("#motionToggle").addEventListener("change", function () {
    var prev = snapshot();
    state.settings.reducedMotion = this.checked; applyMotion();
    commit(prev, "");
  });
  $("#quickAdd").addEventListener("submit", function (e) {
    e.preventDefault();
    var input = $("#quickInput");
    var parsed = Core.parseQuickAdd(input.value, new Date());
    if (!parsed.title) { toast("Type a task first."); input.focus(); return; }
    if (state.tasks.length >= Core.MAX_TASKS) {
      toast("Task limit reached (" + Core.MAX_TASKS + "). Archive or delete old tasks first.");
      return;
    }
    var prev = snapshot();
    var projectId = ui.projectId !== "all" ? ui.projectId : "inbox";
    var projectCapped = false;
    if (parsed.projectName) {
      var match = state.projects.filter(function (p) {
        return p.name.toLowerCase() === parsed.projectName.toLowerCase();
      })[0];
      if (match) projectId = match.id;
      else if (state.projects.length >= Core.MAX_PROJECTS) {
        projectId = "inbox"; projectCapped = true;
      } else {
        var p = { id: Core.uid("proj"),
                  name: Core.cleanText(parsed.projectName, 80),
                  color: "gold", archived: false };
        state.projects.push(p); projectId = p.id;
      }
    }
    var ids = Object.create(null);
    state.projects.forEach(function (p) { ids[p.id] = true; });
    state.tasks.push(Core.sanitizeTask({ id: Core.uid("task"), title: parsed.title,
      projectId: projectId, priority: parsed.priority, due: parsed.due,
      time: parsed.time, recurrence: parsed.recurrence, interval: parsed.interval,
      reminderMin: parsed.due && parsed.time ? 0 : -1 }, ids));
    if (commit(prev, projectCapped
        ? "Project limit reached; task added to Inbox." : "Task added.")) {
      input.value = "";
      render();
    }
  });
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-close]")) closeSheet();
  });

  $("#sortSelect").value = ui.sort;
  applyMotion();
  syncDrawerA11y();
  /* No unconditional boot save: stored data is only written on a real
     change, or once when seeding a fresh install (C3). Reminders are
     still re-synced from the loaded state on every launch. */
  if (boot.fresh) save(); else syncReminders();
  render();
  if (boot.notice) toast(boot.notice);
  var bannerBtn = $("#storageBannerExport");
  if (bannerBtn) bannerBtn.addEventListener("click", function () { backupSheet(); });

  /* Another tab/window changed the data (M8): reload it instead of
     overwriting it on the next save. Queued behind an open sheet so
     an editor is never clobbered mid-edit. */
  function applyPendingExternal() {
    if (pendingExternalRaw === null || sheetOpen || confirmOpen) return;
    var raw = pendingExternalRaw;
    pendingExternalRaw = null;
    try {
      state = raw ? Core.sanitizeState(JSON.parse(raw)) : Core.defaultState();
    } catch (e) {
      toast("Data changed in another window but could not be read.");
      return;
    }
    ui.projectId = "all"; ui.archive = false; ui.sort = state.settings.sort;
    $("#sortSelect").value = ui.sort;
    applyMotion();
    syncReminders();
    render();
    toast("Updated from another window.");
  }
  window.addEventListener("storage", function (e) {
    if (e.key !== KEY) return;
    pendingExternalRaw = e.newValue;
    if (sheetOpen || confirmOpen)
      toast("Data changed in another window. It will load when this panel closes.");
    else applyPendingExternal();
  });

  /* Notification tap navigation (H7): the native shell calls this
     with the reminder's task id, on cold start and via onNewIntent. */
  window.__taskforgeOpenTask = function (id) {
    var task = state.tasks.filter(function (t) { return t.id === id; })[0];
    if (!task) { toast("That task no longer exists."); return; }
    if (sheetOpen || confirmOpen) { toast("Reminder: " + task.title); return; }
    ui.archive = !!task.archived;
    ui.view = "list";
    render();
    taskEditor(task);
  };

  /* ---- Back law (2026-12-17) ----
     Root Back asks Stay/Exit; internal Back is immediate unless a form
     has unsaved edits or an operation is running, then it asks
     Discard/Keep editing. The Android shell calls window.__arjBack()
     before any WebView history step and only falls back to history when
     this returns "back". Exit goes through the native bridge so the
     activity finishes cleanly (no orphaned workers). */
  (function () {
    var CFG = { app: "TaskForge",
      layerSel: "#sheetRoot .sheet",
      layerOpen: function () { return confirmOpen || sheetOpen || drawerOpen; },
      closeLayer: function () {
        if (confirmOpen) closeConfirm(true);
        else if (sheetOpen) closeSheet();
        else closeDrawer();
      },
      nonRoot: function () { return ui.view !== "list" || ui.projectId !== "all" || ui.archive; },
      goRoot: function () { ui.view = "list"; ui.projectId = "all"; ui.archive = false; render(); } };
    var initial = new WeakMap(), dirty = new Set(), dialog = null;
    function excluded(el) {
      if (!el || !el.matches || !el.matches("input,textarea,select")) return true;
      var t = (el.type || "").toLowerCase();
      if (["search","file","hidden","range","color","button","submit","reset"].indexOf(t) >= 0) return true;
      if (/search/i.test(el.id || "") || /search/i.test(el.className || "")) return true;
      if (CFG.exclude && el.closest(CFG.exclude)) return true;
      return false;
    }
    function val(el) {
      return (el.type === "checkbox" || el.type === "radio") ? String(el.checked) : String(el.value);
    }
    document.addEventListener("focusin", function (e) {
      if (!excluded(e.target) && !initial.has(e.target)) initial.set(e.target, val(e.target));
    }, true);
    function track(e) {
      var el = e.target;
      if (excluded(el)) return;
      if (!initial.has(el)) initial.set(el, el.defaultValue !== undefined && el.type !== "checkbox" && el.type !== "radio" && el.tagName !== "SELECT" ? String(el.defaultValue) : val(el));
      if (val(el) !== initial.get(el)) dirty.add(el); else dirty.delete(el);
    }
    document.addEventListener("input", track, true);
    document.addEventListener("change", track, true);
    function formDirty() {
      return !!(activeFormDirty && activeFormDirty());
    }
    function dirtyEls() {
      var out = [];
      dirty.forEach(function (el) {
        if (el.isConnected && val(el) !== initial.get(el) && el.getClientRects().length) out.push(el);
      });
      return out;
    }
    function inLayer(el) { return !!(CFG.layerSel && el.closest(CFG.layerSel)); }
    function closeDialog() { if (dialog) { dialog.remove(); dialog = null; } }
    function showDialog(title, message, stayLabel, actLabel, onAct) {
      closeDialog();
      var wrap = document.createElement("div");
      wrap.className = "arj-back-dialog";
      wrap.setAttribute("role", "alertdialog");
      wrap.setAttribute("aria-modal", "true");
      wrap.setAttribute("aria-label", title);
      wrap.style.cssText = "position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(5,5,8,.72);box-sizing:border-box";
      var card = document.createElement("div");
      card.style.cssText = "max-width:420px;width:100%;box-sizing:border-box;background:linear-gradient(160deg,#17171d,#0b0b0f);border:1px solid rgba(212,175,55,.55);border-radius:18px;padding:22px;color:#f5f0e6;box-shadow:0 24px 60px rgba(0,0,0,.6);font:inherit";
      var h = document.createElement("h2");
      h.textContent = title;
      h.style.cssText = "margin:0 0 10px;font-size:1.25rem;color:#e8c766";
      var p = document.createElement("p");
      p.textContent = message;
      p.style.cssText = "margin:0 0 20px;line-height:1.5;color:#e9e4d8";
      var row = document.createElement("div");
      row.style.cssText = "display:flex;gap:12px;flex-wrap:wrap";
      var stay = document.createElement("button");
      stay.type = "button"; stay.textContent = stayLabel;
      stay.style.cssText = "flex:1;min-height:48px;border-radius:12px;border:1px solid rgba(212,175,55,.7);background:#101014;color:#e8c766;font:inherit;font-weight:700;cursor:pointer;padding:10px 14px";
      var act = document.createElement("button");
      act.type = "button"; act.textContent = actLabel;
      act.style.cssText = "flex:1;min-height:48px;border-radius:12px;border:0;background:linear-gradient(145deg,#e0202e,#8f0f1a);color:#fff;font:inherit;font-weight:700;cursor:pointer;padding:10px 14px";
      stay.addEventListener("click", closeDialog);
      act.addEventListener("click", function () { closeDialog(); onAct(); });
      wrap.addEventListener("click", function (e) { if (e.target === wrap) closeDialog(); });
      row.append(stay, act); card.append(h, p, row); wrap.append(card);
      document.body.append(wrap); dialog = wrap;
      stay.focus();
    }
    function exitApp() {
      var names = ["ChatForgeNative","NoteForgeNative","TaskForgeNative","HealthForgeNative","ArjoNativeSave","ArjNative"];
      for (var i = 0; i < names.length; i++) {
        var b = window[names[i]];
        if (b && typeof b.exitApp === "function") { b.exitApp(); return; }
      }
    }
    function rootExit() {
      var warn = CFG.rootWarn ? CFG.rootWarn() : null;
      var outside = dirtyEls().filter(function (el) { return !inLayer(el); });
      var msg = warn || (outside.length
        ? "You have unsaved text on this screen. Exit " + CFG.app + " and lose it, or stay?"
        : "Exit " + CFG.app + "?");
      showDialog("Exit " + CFG.app + "?", msg, "Stay", "Exit", exitApp);
      return "handled";
    }
    function discardPrompt() {
      showDialog("Discard unsaved changes?",
        "This form has unsaved changes. Discard them and go back, or keep editing?",
        "Keep editing", "Discard", function () {
          dirtyEls().forEach(function (el) { dirty.delete(el); });
          activeFormDirty = null;
          CFG.closeLayer();
        });
      return "handled";
    }
    window.__arjRootExit = rootExit;
    window.__arjBack = function () {
      if (dialog) { closeDialog(); return "handled"; }
      /* Back on a nested confirm cancels the confirm and returns to
         the editor untouched, dirty or not (H2). */
      if (confirmOpen) { closeConfirm(true); return "handled"; }
      var layerDirty = dirtyEls().filter(inLayer);
      if (CFG.layerOpen() && (layerDirty.length || formDirty())) return discardPrompt();
      if (CFG.layerOpen()) {
        if (CFG.viaHistory && CFG.viaHistory()) return "back";
        CFG.closeLayer(); return "handled";
      }
      if (CFG.nonRoot && CFG.nonRoot()) {
        if (CFG.nonRootViaHistory) return "back";
        CFG.goRoot(); return "handled";
      }
      return rootExit();
    };
    /* Same guard for the sheet/modal close controls and Escape: closing
       a dirty form must not silently discard it either. */
    document.addEventListener("click", function (e) {
      if (dialog || !CFG.layerOpen()) return;
      if (confirmOpen) return;
      var t = e.target.closest("[data-close],[data-close-sheet],#sheetClose,#modalClose,.sheet-scrim,#modalScrim,#sheetScrim,[aria-label='Close'],[aria-label='Close dialog']");
      if (t && (dirtyEls().filter(inLayer).length || formDirty())) {
        e.preventDefault(); e.stopPropagation(); discardPrompt();
      }
    }, true);
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (dialog) { e.preventDefault(); e.stopPropagation(); closeDialog(); return; }
      if (confirmOpen) {
        e.preventDefault(); e.stopPropagation(); closeConfirm(true); return;
      }
      if (CFG.layerOpen() && (dirtyEls().filter(inLayer).length || formDirty())) {
        e.preventDefault(); e.stopPropagation(); discardPrompt();
      }
    }, true);
  })();
})();
