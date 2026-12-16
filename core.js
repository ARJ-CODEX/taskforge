/* TaskForge core logic by A.R.J. Pure, testable, no DOM.
   Copyright (c) A.R.J. All rights reserved. */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TaskForgeCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var VERSION = 1;
  var STATUSES = ["todo", "doing", "done"];
  var PRIORITIES = ["none", "low", "medium", "high", "urgent"];
  var RECURRENCES = ["none", "daily", "weekly", "monthly", "yearly"];
  var MAX_TASKS = 5000, MAX_PROJECTS = 200, MAX_SUBTASKS = 100;
  var MAX_TITLE = 300, MAX_NOTES = 10000, MAX_NAME = 80;

  function normalizeDigits(s) {
    return String(s == null ? "" : s).replace(/[٠-٩۰-۹]/g, function (c) {
      var code = c.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    });
  }
  function cleanText(v, max) {
    if (typeof v !== "string") return "";
    /* Strip C0 controls and bidi-override characters (text spoofing);
       keep ZWJ so emoji sequences survive. Slice surrogate-safely so a
       truncation never leaves a lone high surrogate. */
    var out = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
      .slice(0, max);
    if (out.length && out.charCodeAt(out.length - 1) >= 0xd800 &&
        out.charCodeAt(out.length - 1) <= 0xdbff) out = out.slice(0, -1);
    return out;
  }
  function isId(v) { return typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v); }
  var counter = 0;
  function uid(prefix) {
    counter = (counter + 1) % 1000000;
    return (prefix || "id") + "-" + Date.now().toString(36) + "-" +
      counter.toString(36) + "-" + Math.floor(Math.random() * 1e9).toString(36);
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  /* Local date key YYYY-MM-DD (never UTC-shifted). */
  function dateKey(d) {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function parseDateKey(k) {
    if (typeof k !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 ||
        d.getDate() !== +m[3]) return null;
    return d;
  }
  function addDays(d, n) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n); return x;
  }
  function isTime(v) {
    return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  }
  /* Next occurrence strictly after `fromKey` for a recurrence rule.
     Monthly/yearly clamp to month end (Jan 31 -> Feb 28/29). */
  function nextDate(d, recurrence, interval) {
    var step = Math.max(1, Math.min(365, Math.floor(interval) || 1));
    var x;
    if (recurrence === "daily") x = addDays(d, step);
    else if (recurrence === "weekly") x = addDays(d, 7 * step);
    else if (recurrence === "monthly" || recurrence === "yearly") {
      var months = recurrence === "monthly" ? step : 12 * step;
      var targetMonth = d.getMonth() + months;
      var year = d.getFullYear() + Math.floor(targetMonth / 12);
      var month = ((targetMonth % 12) + 12) % 12;
      var lastDay = new Date(year, month + 1, 0).getDate();
      x = new Date(year, month, Math.min(d.getDate(), lastDay));
    } else return null;
    /* Date keys are YYYY-MM-DD; never mint a five-digit year that the
       sanitizer would later reject and silently clear. */
    return x.getFullYear() > 9999 ? null : x;
  }
  function nextOccurrence(fromKey, recurrence, interval) {
    var d = parseDateKey(fromKey);
    if (!d || RECURRENCES.indexOf(recurrence) < 1) return null;
    var x = nextDate(d, recurrence, interval);
    return x ? dateKey(x) : null;
  }
  /* Expand occurrences in [startKey, endKey] inclusive, capped. */
  function expandRecurrence(firstKey, recurrence, interval, startKey, endKey, cap) {
    var out = [], limit = Math.min(cap == null ? 366 : cap, 2000);
    var cur = firstKey, guard = 0;
    if (limit <= 0 || startKey > endKey) return out;
    if (!parseDateKey(firstKey) || !parseDateKey(startKey) || !parseDateKey(endKey)) return out;
    /* Skip ahead arithmetically when the series starts long before the
       window, so old daily tasks do not iterate day by day (efficiency). */
    if (recurrence !== "none" && cur < startKey) {
      var step0 = Math.max(1, Math.min(365, Math.floor(interval) || 1));
      var a = parseDateKey(cur), b = parseDateKey(startKey), skip = 0;
      if (recurrence === "daily" || recurrence === "weekly") {
        var per = recurrence === "daily" ? step0 : 7 * step0;
        skip = Math.floor((b - a) / 86400000 / per);
        if (skip > 0) cur = dateKey(addDays(a, skip * per));
      } else {
        var perM = recurrence === "monthly" ? step0 : 12 * step0;
        var months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
        skip = Math.floor(months / perM);
        for (var k = 0; k < skip; k++) cur = nextOccurrence(cur, recurrence, interval);
      }
    }
    /* Step a Date object instead of re-parsing/formatting a key on every
       occurrence (agenda expansion is the hot path at 5,000 tasks). */
    var curD = parseDateKey(cur);
    while (curD && cur <= endKey && guard++ < 5000) {
      if (cur >= startKey) { out.push(cur); if (out.length >= limit) break; }
      if (recurrence === "none") break;
      curD = nextDate(curD, recurrence, interval);
      cur = curD ? dateKey(curD) : null;
    }
    return out;
  }
  function sanitizeSubtask(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var title = cleanText(raw.title, MAX_TITLE).trim();
    if (!title) return null;
    return { id: isId(raw.id) ? raw.id : uid("sub"), title: title,
             done: raw.done === true };
  }
  function sanitizeTask(raw, projectIds) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var title = cleanText(raw.title, MAX_TITLE).trim();
    if (!title) return null;
    var due = parseDateKey(raw.due) ? raw.due : "";
    var subs = [], subSeen = Object.create(null);
    if (Array.isArray(raw.subtasks)) {
      for (var i = 0; i < raw.subtasks.length && subs.length < MAX_SUBTASKS; i++) {
        var s = sanitizeSubtask(raw.subtasks[i]);
        if (s) {
          if (subSeen[s.id]) s.id = uid("sub");
          subSeen[s.id] = true;
          subs.push(s);
        }
      }
    }
    var reminder = [0, 5, 10, 15, 30, 60, 1440].indexOf(raw.reminderMin) >= 0
      ? raw.reminderMin : -1;
    return {
      id: isId(raw.id) ? raw.id : uid("task"),
      title: title,
      notes: cleanText(raw.notes, MAX_NOTES),
      /* hasOwnProperty, not truthiness: "__proto__"/"constructor" must not
         resolve through Object.prototype into a dangling project id. */
      projectId: (projectIds &&
        Object.prototype.hasOwnProperty.call(projectIds, raw.projectId))
        ? raw.projectId : "inbox",
      status: STATUSES.indexOf(raw.status) >= 0 ? raw.status : "todo",
      priority: PRIORITIES.indexOf(raw.priority) >= 0 ? raw.priority : "none",
      due: due,
      time: due && isTime(raw.time) ? raw.time : "",
      recurrence: due && RECURRENCES.indexOf(raw.recurrence) >= 0 ? raw.recurrence : "none",
      interval: Math.max(1, Math.min(365, Math.floor(raw.interval) || 1)),
      reminderMin: due ? reminder : -1,
      subtasks: subs,
      archived: raw.archived === true,
      /* Date key of the next occurrence already spawned from this task, so
         reopen + re-complete never duplicates it. "" = none spawned. */
      nextSpawnedFor: parseDateKey(raw.nextSpawnedFor) ? raw.nextSpawnedFor : "",
      createdAt: Number.isFinite(raw.createdAt)
        ? Math.max(0, Math.min(raw.createdAt, 253402300799999)) : Date.now(),
      completedAt: Number.isFinite(raw.completedAt)
        ? Math.max(0, Math.min(raw.completedAt, 253402300799999)) : 0,
      order: Number.isFinite(raw.order)
        ? Math.max(-1e9, Math.min(raw.order, 1e9)) : 0
    };
  }
  function sanitizeProject(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var name = cleanText(raw.name, MAX_NAME).trim();
    if (!name || !isId(raw.id)) return null;
    var colors = ["gold", "red", "amber", "crimson", "bronze"];
    return { id: raw.id, name: name,
             color: colors.indexOf(raw.color) >= 0 ? raw.color : "gold",
             archived: raw.archived === true };
  }
  function defaultState() {
    return { version: VERSION,
      projects: [{ id: "inbox", name: "Inbox", color: "gold", archived: false }],
      tasks: [], completions: [],
      settings: { sort: "smart", reducedMotion: false, weekStart: 1 } };
  }
  /* Hostile-import-safe: rebuilds state from whitelisted fields only.
     Never merges raw objects, so __proto__/constructor keys cannot leak. */
  function sanitizeState(raw) {
    var state = defaultState();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return state;
    var projects = [{ id: "inbox", name: "Inbox", color: "gold", archived: false }];
    /* Null-prototype maps: ids like "__proto__" or "constructor" are legal
       id strings and must behave as ordinary keys, not inherited members. */
    var seen = Object.create(null); seen.inbox = true;
    if (Array.isArray(raw.projects)) {
      for (var i = 0; i < raw.projects.length && projects.length < MAX_PROJECTS; i++) {
        var p = sanitizeProject(raw.projects[i]);
        if (p && !seen[p.id]) { seen[p.id] = true; projects.push(p); }
      }
    }
    state.projects = projects;
    var tasks = [], taskSeen = Object.create(null);
    if (Array.isArray(raw.tasks)) {
      for (var j = 0; j < raw.tasks.length && tasks.length < MAX_TASKS; j++) {
        var t = sanitizeTask(raw.tasks[j], seen);
        if (t && !taskSeen[t.id]) { taskSeen[t.id] = true; tasks.push(t); }
      }
    }
    state.tasks = tasks;
    if (Array.isArray(raw.completions)) {
      /* Keep the last 3660 valid entries, scanning from the end so a
         hostile multi-million-entry array is not fully validated. */
      var kept = [];
      for (var c = raw.completions.length - 1; c >= 0 && kept.length < 3660; c--) {
        if (parseDateKey(raw.completions[c])) kept.push(raw.completions[c]);
      }
      state.completions = kept.reverse();
    }
    if (raw.settings && typeof raw.settings === "object") {
      var sorts = ["smart", "due", "priority", "title", "created"];
      if (sorts.indexOf(raw.settings.sort) >= 0) state.settings.sort = raw.settings.sort;
      state.settings.reducedMotion = raw.settings.reducedMotion === true;
    }
    return state;
  }
  function parseBackup(text) {
    if (typeof text !== "string" || text.length > 20 * 1024 * 1024)
      throw new Error("Backup file is missing or too large (20 MB limit).");
    var raw;
    try { raw = JSON.parse(text); } catch (e) {
      throw new Error("That file is not a valid TaskForge backup (JSON expected).");
    }
    if (!raw || raw.app !== "TaskForge" || !raw.state)
      throw new Error("That file is not a TaskForge backup.");
    return sanitizeState(raw.state);
  }
  function makeBackup(state, now) {
    return JSON.stringify({ app: "TaskForge", version: VERSION,
      exportedAt: new Date(now || Date.now()).toISOString(),
      state: sanitizeState(state) }, null, 2);
  }
  var PRI_RANK = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
  function compareTasks(a, b, sort, todayKey) {
    if (a.status === "done" && b.status !== "done") return 1;
    if (b.status === "done" && a.status !== "done") return -1;
    if (sort === "title") return a.title.localeCompare(b.title, "en-US");
    if (sort === "created") return b.createdAt - a.createdAt;
    if (sort === "priority") {
      var dp = PRI_RANK[a.priority] - PRI_RANK[b.priority];
      if (dp) return dp;
    }
    var ad = a.due || "9999-12-31", bd = b.due || "9999-12-31";
    if (ad !== bd) return ad < bd ? -1 : 1;
    if (sort === "smart") {
      var sp = PRI_RANK[a.priority] - PRI_RANK[b.priority];
      if (sp) return sp;
      if (a.status !== b.status) return a.status === "doing" ? -1 : 1;
    }
    return (a.order - b.order) || (a.createdAt - b.createdAt);
  }
  function filterTasks(tasks, opts) {
    opts = opts || {};
    var q = cleanText(opts.query || "", 200).trim().toLowerCase();
    return tasks.filter(function (t) {
      if (opts.archived ? !t.archived : t.archived) return false;
      if (opts.projectId && opts.projectId !== "all" && t.projectId !== opts.projectId) return false;
      if (opts.status && opts.status !== "all" && t.status !== opts.status) return false;
      if (opts.priority && opts.priority !== "all" && t.priority !== opts.priority) return false;
      if (opts.due === "today" && t.due !== opts.todayKey) return false;
      if (opts.due === "overdue" && !(t.due && t.due < opts.todayKey && t.status !== "done")) return false;
      if (opts.due === "upcoming" && !(t.due && t.due > opts.todayKey)) return false;
      if (opts.due === "none" && t.due) return false;
      if (q) {
        /* Part-wise match avoids concatenating up to 10 KB of notes per
           task on every search keystroke. */
        var hit = t.title.toLowerCase().indexOf(q) >= 0 ||
          t.notes.toLowerCase().indexOf(q) >= 0 ||
          t.subtasks.some(function (s) {
            return s.title.toLowerCase().indexOf(q) >= 0; });
        if (!hit) return false;
      }
      return true;
    });
  }
  /* Quick-add parsing: "Pay rent tomorrow 9:00 p1 #Home every month".
     Original, deliberately small and predictable; unparsed text stays title. */
  function parseQuickAdd(text, today) {
    var out = { title: "", priority: "none", projectName: "", due: "",
                time: "", recurrence: "none", interval: 1 };
    var s = " " + normalizeDigits(cleanText(text, MAX_TITLE)).trim() + " ";
    var m;
    if ((m = /\s#([\p{L}\p{N}_-]{1,40})\s/u.exec(s))) {
      out.projectName = m[1]; s = s.replace(m[0], " ");
    }
    if ((m = /\sp([1-4])\s/i.exec(s))) {
      out.priority = ["urgent", "high", "medium", "low"][+m[1] - 1];
      s = s.replace(m[0], " ");
    }
    if ((m = /\severy\s+(?:(\d{1,6})\s+)?(day|days|week|weeks|month|months|year|years)\s/i.exec(s))) {
      out.interval = Math.max(1, Math.min(365, parseInt(m[1] || "1", 10)));
      out.recurrence = { day: "daily", days: "daily", week: "weekly", weeks: "weekly",
        month: "monthly", months: "monthly", year: "yearly", years: "yearly" }[m[2].toLowerCase()];
      s = s.replace(m[0], " ");
    }
    var base = today || new Date();
    if (/\stoday\s/i.test(s)) { out.due = dateKey(base); s = s.replace(/\stoday\s/i, " "); }
    else if (/\stomorrow\s/i.test(s)) { out.due = dateKey(addDays(base, 1)); s = s.replace(/\stomorrow\s/i, " "); }
    else if ((m = /\s(\d{4}-\d{2}-\d{2})\s/.exec(s)) && parseDateKey(m[1])) {
      out.due = m[1]; s = s.replace(m[0], " ");
    }
    if ((m = /\s(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\s/i.exec(s))) {
      var hour = (+m[1]) % 12 + (/pm/i.test(m[3]) ? 12 : 0);
      out.time = pad(hour) + ":" + (m[2] || "00"); s = s.replace(m[0], " ");
      if (!out.due) out.due = dateKey(base);
    } else if ((m = /\s([01]?\d|2[0-3]):([0-5]\d)\s/.exec(s))) {
      out.time = pad(+m[1]) + ":" + m[2]; s = s.replace(m[0], " ");
      if (!out.due) out.due = dateKey(base);
    }
    if (out.recurrence !== "none" && !out.due) out.due = dateKey(base);
    out.title = cleanText(s.replace(/\s+/g, " ").trim(), MAX_TITLE);
    return out;
  }
  function computeStats(state, today) {
    var tasks = state.tasks.filter(function (t) { return !t.archived; });
    var done = tasks.filter(function (t) { return t.status === "done"; }).length;
    var todayKey = dateKey(today || new Date());
    var overdue = tasks.filter(function (t) {
      return t.due && t.due < todayKey && t.status !== "done"; }).length;
    var dueToday = tasks.filter(function (t) {
      return t.due === todayKey && t.status !== "done"; }).length;
    var set = Object.create(null), counts = Object.create(null);
    state.completions.forEach(function (k) {
      set[k] = true; counts[k] = (counts[k] || 0) + 1;
    });
    var streak = 0, cursor = today || new Date();
    if (!set[dateKey(cursor)]) cursor = addDays(cursor, -1);
    while (set[dateKey(cursor)]) { streak++; cursor = addDays(cursor, -1); }
    var last7 = [];
    for (var i = 6; i >= 0; i--) {
      var d = addDays(today || new Date(), -i), k = dateKey(d);
      last7.push({ key: k, count: counts[k] || 0 });
    }
    return { total: tasks.length, done: done, open: tasks.length - done,
      overdue: overdue, dueToday: dueToday, streak: streak, last7: last7,
      percent: tasks.length ? Math.round(done * 100 / tasks.length) : 0 };
  }
  function formatDue(task, today) {
    if (!task.due) return "";
    var d = parseDateKey(task.due), todayKey = dateKey(today || new Date());
    var label;
    if (task.due === todayKey) label = "Today";
    else if (task.due === dateKey(addDays(today || new Date(), 1))) label = "Tomorrow";
    else if (task.due === dateKey(addDays(today || new Date(), -1))) label = "Yesterday";
    else label = d.toLocaleDateString("en-US",
      { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    return task.time ? label + " · " + task.time : label;
  }
  function reminderAt(task) {
    if (!task.due || task.reminderMin < 0 || task.status === "done" || task.archived) return 0;
    var d = parseDateKey(task.due);
    var parts = (task.time || "09:00").split(":");
    d.setHours(+parts[0], +parts[1], 0, 0);
    return d.getTime() - task.reminderMin * 60000;
  }
  /* Entitlement architecture: free is complete; Pro/sponsor are placeholders
     until A.R.J publishes real details. No fake checkout, no wallet. */
  var ENTITLEMENTS = { free: ["tasks", "projects", "board", "agenda", "stats",
    "recurrence", "reminders", "backup"], pro: [] };
  function hasEntitlement(plan, feature) {
    return ENTITLEMENTS.free.indexOf(feature) >= 0 ||
      (plan === "pro" && ENTITLEMENTS.pro.indexOf(feature) >= 0);
  }

  return { VERSION: VERSION, STATUSES: STATUSES, PRIORITIES: PRIORITIES,
    RECURRENCES: RECURRENCES, MAX_TASKS: MAX_TASKS,
    MAX_PROJECTS: MAX_PROJECTS, MAX_SUBTASKS: MAX_SUBTASKS, normalizeDigits: normalizeDigits,
    cleanText: cleanText, uid: uid, dateKey: dateKey, parseDateKey: parseDateKey,
    addDays: addDays, nextOccurrence: nextOccurrence,
    expandRecurrence: expandRecurrence, sanitizeTask: sanitizeTask,
    sanitizeState: sanitizeState, defaultState: defaultState,
    parseBackup: parseBackup, makeBackup: makeBackup,
    compareTasks: compareTasks, filterTasks: filterTasks,
    parseQuickAdd: parseQuickAdd, computeStats: computeStats,
    formatDue: formatDue, reminderAt: reminderAt,
    hasEntitlement: hasEntitlement, ENTITLEMENTS: ENTITLEMENTS };
});
