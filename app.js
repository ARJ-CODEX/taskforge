/* TaskForge app by A.R.J. FORGE brand. Copyright (c) A.R.J. All rights reserved. */
(function () {
  "use strict";
  var Core = window.TaskForgeCore;
  var KEY = "taskforge.v1";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return Core.sanitizeState(JSON.parse(raw));
    } catch (e) { /* corrupted storage falls back to a clean state */ }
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
    return state;
  }
  var state = load();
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
  var drawerOpen = false;
  var lastFocus = null;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast("Storage is full. Export a backup and remove old tasks."); }
    syncReminders();
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg; el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; toastTimer = null; }, 3400);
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
      try {
        Object.keys(scheduledReminders).forEach(function (id) {
          if (!desired[id]) window.TaskForgeNative.cancel(id);
        });
        Object.keys(desired).forEach(function (id) {
          if (scheduledReminders[id] !== desired[id]) {
            var t = state.tasks.filter(function (x) { return x.id === id; })[0];
            window.TaskForgeNative.schedule(id, Core.reminderAt(t), t.title);
          }
        });
        scheduledReminders = desired;
      } catch (e) { /* bridge unavailable; in-app reminder still works */ }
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
      if (window.innerWidth < 900 && $("#drawer").contains(lastFocus))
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
    sheetToken++;
    $("#sheetRoot").innerHTML = "";
    restoreFocus();
    releaseOverlayHistory();
  }
  window.addEventListener("popstate", function () {
    if (ignoreNextPop) { ignoreNextPop = false; return; }
    overlayHistory = false;
    if (sheetOpen) {
      sheetOpen = false;
      sheetToken++;
      $("#sheetRoot").innerHTML = "";
      if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
      lastFocus = null;
    } else if (drawerOpen) {
      closeDrawerVisual();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { closeSheet(); closeDrawer(); return; }
    if (e.key === "Tab" && sheetOpen) {
      /* Focus trap: aria-modal must be real, not decorative. */
      var focusables = $$(".sheet button, .sheet input, .sheet select, " +
        ".sheet textarea, .sheet [tabindex]").filter(function (el) {
          return !el.disabled && el.offsetParent !== null;
        });
      if (!focusables.length) return;
      var firstEl = focusables[0], lastEl = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === firstEl ||
          !$(".sheet").contains(document.activeElement))) {
        e.preventDefault(); lastEl.focus();
      } else if (!e.shiftKey && (document.activeElement === lastEl ||
          !$(".sheet").contains(document.activeElement))) {
        e.preventDefault(); firstEl.focus();
      }
    }
  });

  function confirmSheet(title, body, confirmLabel, onConfirm) {
    var sheet = openSheet(title, "<p>" + esc(body) + '</p><div class="sheet-actions">' +
      '<button type="button" class="ghost-btn" data-close>Cancel</button>' +
      '<button type="button" class="danger-btn" id="confirmYes">' + esc(confirmLabel) + "</button></div>");
    $("#confirmYes", sheet).addEventListener("click", function () { closeSheet(); onConfirm(); });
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
      '<div class="sheet-actions"><button type="button" class="ghost-btn" data-close>Cancel</button>' +
      '<button type="button" class="primary-btn" id="saveTask">' + (isNew ? "Add task" : "Save task") + "</button></div>" +
      (isNew ? "" : '<div class="sheet-actions">' +
        '<button type="button" class="small-btn" id="dupTask">Duplicate</button>' +
        '<button type="button" class="small-btn" id="archiveTask">' + (t.archived ? "Restore" : "Archive") + "</button>" +
        '<button type="button" class="danger-btn" id="deleteTask">Delete</button></div>'));

    function refreshSubs() { $("#subList", sheet).innerHTML = subRows(); bindSubs(); }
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
    $("#saveTask", sheet).addEventListener("click", function () {
      var title = $("#fTitle", sheet).value.trim();
      if (!title) { toast("Give the task a title."); $("#fTitle", sheet).focus(); return; }
      if (isNew && state.tasks.length >= Core.MAX_TASKS) {
        toast("Task limit reached (" + Core.MAX_TASKS + "). Archive or delete old tasks first.");
        return;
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
        reminderMin: parseInt($("#fReminder", sheet).value, 10),
        subtasks: subs, archived: t.archived,
        nextSpawnedFor: t.nextSpawnedFor || "",
        createdAt: t.createdAt, completedAt: t.completedAt, order: t.order
      }, ids);
      if (clean.reminderMin >= 0 && !clean.due) {
        toast("Reminders need a due date."); return;
      }
      /* Changing the recurrence rule re-arms next-occurrence spawning. */
      if (!isNew && (clean.due !== t.due || clean.recurrence !== t.recurrence ||
          clean.interval !== t.interval)) clean.nextSpawnedFor = "";
      var was = isNew ? "todo" : t.status;
      if (isNew) state.tasks.push(clean);
      else state.tasks = state.tasks.map(function (x) { return x.id === t.id ? clean : x; });
      var statusChanged = clean.status !== was;
      if (statusChanged) applyStatusChange(clean, was);
      save(); closeSheet(); render();
      if (!statusChanged) toast(isNew ? "Task added." : "Task saved.");
    });
    if (!isNew) {
      $("#dupTask", sheet).addEventListener("click", function () {
        if (state.tasks.length >= Core.MAX_TASKS) {
          toast("Task limit reached (" + Core.MAX_TASKS + ")."); return;
        }
        var copy = JSON.parse(JSON.stringify(t));
        copy.id = Core.uid("task");
        copy.title = Core.cleanText(t.title + " (copy)", 300);
        copy.status = "todo"; copy.completedAt = 0; copy.nextSpawnedFor = "";
        copy.subtasks = copy.subtasks.map(function (s) { s.id = Core.uid("sub"); return s; });
        state.tasks.push(copy); save(); closeSheet(); render(); toast("Task duplicated.");
      });
      $("#archiveTask", sheet).addEventListener("click", function () {
        t.archived = !t.archived; save(); closeSheet(); render();
        toast(t.archived ? "Task archived." : "Task restored.");
      });
      $("#deleteTask", sheet).addEventListener("click", function () {
        confirmSheet("Delete task?", "“" + t.title + "” will be permanently deleted.",
          "Delete", function () {
            state.tasks = state.tasks.filter(function (x) { return x.id !== t.id; });
            save(); render(); toast("Task deleted.");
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
      var p = { id: Core.uid("proj"), name: name, color: $("#pColor", sheet).value, archived: false };
      state.projects.push(p); ui.projectId = p.id; ui.archive = false;
      save(); closeSheet(); closeDrawer(); render(); toast("Project created.");
    });
    $$("[data-del-project]", sheet).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = projectById(btn.dataset.delProject);
        confirmSheet("Delete project?", "“" + p.name + "” will be deleted. Its tasks move to Inbox.",
          "Delete project", function () {
            state.tasks.forEach(function (t) { if (t.projectId === p.id) t.projectId = "inbox"; });
            state.projects = state.projects.filter(function (x) { return x.id !== p.id; });
            if (ui.projectId === p.id) ui.projectId = "all";
            save(); render(); toast("Project deleted; tasks moved to Inbox.");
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
  function backupSheet() {
    var sheet = openSheet("Backup & restore",
      "<p>Export one JSON file with all projects, tasks, and streak history. " +
      "Import replaces current data after confirmation and validates every field.</p>" +
      '<div class="sheet-actions"><button type="button" class="primary-btn" id="exportBtn">Export backup</button>' +
      '<button type="button" class="ghost-btn" id="importBtn">Import backup</button></div>' +
      '<p class="foot-note">Backups contain your task text. Store them somewhere private.</p>');
    $("#exportBtn", sheet).addEventListener("click", function () {
      var text = Core.makeBackup(state);
      var name = "taskforge-backup-" + todayKey() + ".json";
      /* Android WebView has no blob-download handling; the native bridge
         opens the system save picker (Storage Access Framework) instead. */
      if (window.TaskForgeNative && window.TaskForgeNative.exportBackup) {
        try { window.TaskForgeNative.exportBackup(name, text); return; }
        catch (e) { /* fall through to blob download */ }
      }
      var blob = new Blob([text], { type: "application/json" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      toast("Backup exported.");
    });
    $("#importBtn", sheet).addEventListener("click", function () { $("#importFile").click(); });
  }
  /* Called by the Android shell after the save picker finishes. */
  window.TaskForgeExportResult = function (ok) {
    toast(ok ? "Backup exported." : "Export cancelled or failed.");
  };
  $("#importFile").addEventListener("change", function (e) {
    var file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast("Backup file is too large (20 MB limit)."); return;
    }
    file.text().then(function (text) {
      var imported;
      try { imported = Core.parseBackup(text); }
      catch (err) { toast(err.message); return; }
      confirmSheet("Replace all data?",
        "Importing replaces current projects and tasks with " + imported.tasks.length +
        " task(s) from the backup. This cannot be undone.",
        "Import and replace", function () {
          state = imported;
          ui.projectId = "all"; ui.archive = false; ui.sort = state.settings.sort;
          $("#sortSelect").value = ui.sort;
          applyMotion();
          save(); render(); toast("Backup imported.");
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
            toast("Done. Task limit reached, so the next occurrence was not created.");
            return;
          }
          var next = JSON.parse(JSON.stringify(t));
          next.id = Core.uid("task"); next.due = nextDue; next.status = "todo";
          next.completedAt = 0; next.createdAt = Date.now();
          next.nextSpawnedFor = "";
          next.subtasks = next.subtasks.map(function (s) {
            return { id: Core.uid("sub"), title: s.title, done: false };
          });
          state.tasks.push(next);
          t.nextSpawnedFor = nextDue;
          toast("Done. Next occurrence: " + Core.formatDue(next) + ".");
          return;
        }
      }
      toast("Task completed. Well done.");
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
  }
  function setStatus(t, status) {
    var was = t.status;
    if (was === status) return;
    t.status = status;
    applyStatusChange(t, was);
    save(); render();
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
      if (t3) { t3.archived = false; save(); render(); toast("Task restored."); } return; }
    if (del) { var t4 = find(del.dataset.delete);
      if (t4) confirmSheet("Delete task?", "“" + t4.title + "” will be permanently deleted.",
        "Delete", function () {
          state.tasks = state.tasks.filter(function (x) { return x.id !== t4.id; });
          save(); render(); toast("Task deleted.");
        }); return; }
    if (edit) { var t5 = find(edit.dataset.edit); if (t5) taskEditor(t5); }
  });

  /* ---------- Drawer / nav / filters / quick add ---------- */
  function syncDrawerA11y() {
    var drawer = $("#drawer");
    var mobile = window.innerWidth < 900;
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
    if (window.innerWidth < 900) {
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
    if (hadFocus && window.innerWidth < 900) $("#menuBtn").focus();
  }
  /* keepHistory: a sheet is about to open and reuses the overlay entry. */
  function closeDrawer(keepHistory) {
    if (!drawerOpen && window.innerWidth >= 900) { syncDrawerA11y(); return; }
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
    ui.sort = this.value; state.settings.sort = ui.sort; save(); render();
  });
  function applyMotion() {
    document.documentElement.classList.toggle("reduced-motion", !!state.settings.reducedMotion);
    $("#motionToggle").checked = !!state.settings.reducedMotion;
  }
  $("#motionToggle").addEventListener("change", function () {
    state.settings.reducedMotion = this.checked; applyMotion(); save();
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
    input.value = "";
    save(); render();
    toast(projectCapped
      ? "Project limit reached; task added to Inbox." : "Task added.");
  });
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-close]")) closeSheet();
  });

  $("#sortSelect").value = ui.sort;
  applyMotion();
  syncDrawerA11y();
  save();
  render();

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
      layerOpen: function () { return sheetOpen || drawerOpen; },
      closeLayer: function () { if (sheetOpen) closeSheet(); else closeDrawer(); },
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
          CFG.closeLayer();
        });
      return "handled";
    }
    window.__arjRootExit = rootExit;
    window.__arjBack = function () {
      if (dialog) { closeDialog(); return "handled"; }
      var layerDirty = dirtyEls().filter(inLayer);
      if (CFG.layerOpen() && layerDirty.length) return discardPrompt();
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
      var t = e.target.closest("[data-close],[data-close-sheet],#sheetClose,#modalClose,.sheet-scrim,#modalScrim,#sheetScrim,[aria-label='Close'],[aria-label='Close dialog']");
      if (t && dirtyEls().filter(inLayer).length) {
        e.preventDefault(); e.stopPropagation(); discardPrompt();
      }
    }, true);
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (dialog) { e.preventDefault(); e.stopPropagation(); closeDialog(); return; }
      if (CFG.layerOpen() && dirtyEls().filter(inLayer).length) {
        e.preventDefault(); e.stopPropagation(); discardPrompt();
      }
    }, true);
  })();
})();
