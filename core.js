/* TaskForge core logic © A.R.J. Pure, testable, no DOM.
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
  var MAX_LABELS = 100, MAX_LABELS_PER_TASK = 10, MAX_SAVED_FILTERS = 50;
  var MAX_LABEL_NAME = 40;
  var LABEL_COLORS = ["gold", "red", "amber", "crimson", "bronze"];
  var MAX_TITLE = 300, MAX_NOTES = 10000, MAX_NAME = 80;
  /* One backup size limit everywhere: import, export, and the native
     save bridge all refuse above this many characters (M14). */
  var MAX_BACKUP = 20 * 1024 * 1024;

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
  function gcd(x, y) { while (y) { var t = x % y; x = y; y = t; } return x; }
  function isLeap(y) { return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0); }
  /* True if some February visited by startMonth + k*perM (k=1..skip)
     falls in a non-leap year, so iterative clamping reaches 28. */
  function febCanBe28(startMonth, perM, skip) {
    var firstK = -1;
    for (var k = 1; k <= Math.min(skip, 12); k++) {
      if (((startMonth + k * perM) % 12 + 12) % 12 === 1) { firstK = k; break; }
    }
    if (firstK < 0) return false;
    var yearStep = perM / gcd(perM, 12);
    var firstYear = Math.floor((startMonth + firstK * perM) / 12);
    var visits = Math.floor((skip - firstK) / (12 / gcd(perM, 12))) + 1;
    for (var j = 0; j < Math.min(visits, 100); j++) {
      if (!isLeap(firstYear + j * yearStep)) return true;
    }
    /* All visited years leap: only possible when the step keeps the
       year divisible by 4; a non-leap century year is then the only
       way to reach 28, and it repeats every 400/gcd(step,400) visits. */
    if (visits > 100) {
      var period = 400 / gcd(yearStep, 400);
      for (var m = 100; m < Math.min(visits, 100 + period); m++) {
        if (!isLeap(firstYear + m * yearStep)) return true;
      }
    }
    return false;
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
        /* Arithmetic jump, no O(months) loop. Iterative month-end
           clamping only ever lowers the day, so the final day is the
           original day capped by the shortest visited month. Visited
           month residues cycle within 12 steps; February is 28 unless
           every visited February year is a leap year. */
        var perM = recurrence === "monthly" ? step0 : 12 * step0;
        var months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
        skip = Math.floor(months / perM);
        if (skip > 0) {
          var startMonth = a.getFullYear() * 12 + a.getMonth();
          var dayCap = a.getDate();
          var cycle = 12 / gcd(perM, 12);
          for (var k = 1; k <= Math.min(skip, cycle); k++) {
            var vm = ((startMonth + k * perM) % 12 + 12) % 12;
            if (vm === 1) {
              if (febCanBe28(startMonth, perM, skip)) dayCap = Math.min(dayCap, 28);
              else dayCap = Math.min(dayCap, 29);
            } else {
              dayCap = Math.min(dayCap, [31,29,31,30,31,30,31,31,30,31,30,31][vm]);
            }
          }
          var endMonth = startMonth + skip * perM;
          var ey = Math.floor(endMonth / 12), em = ((endMonth % 12) + 12) % 12;
          var last = new Date(ey, em + 1, 0).getDate();
          cur = dateKey(new Date(ey, em, Math.min(dayCap, last)));
        }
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
  /* Labels/tags cut across projects: a task keeps label ids, the label
     records live once in state.labels, so renaming/deleting is one
     place and filters work in every project. */
  function normalizeLabelName(v) {
    return cleanText(typeof v === "string" ? v : "", MAX_LABEL_NAME)
      .replace(/\s+/g, " ").trim().replace(/^@+/, "").trim();
  }
  function parseLabelNames(text) {
    var out = [], seen = Object.create(null);
    String(text == null ? "" : text).split(/[,;\n]/).forEach(function (part) {
      var name = normalizeLabelName(part);
      var key = name.toLowerCase();
      if (name && !seen[key] && out.length < MAX_LABELS_PER_TASK) {
        seen[key] = true; out.push(name);
      }
    });
    return out;
  }
  function sanitizeLabel(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var name = normalizeLabelName(raw.name);
    if (!name || !isId(raw.id)) return null;
    return { id: raw.id, name: name,
      color: LABEL_COLORS.indexOf(raw.color) >= 0 ? raw.color : "gold" };
  }
  /* Resolve names to ids, creating missing labels in `labels` (mutated)
     up to the cap. Returns ids plus how many names were capped away, so
     callers never claim a label was kept when it was not. */
  function ensureLabels(labels, names) {
    var ids = [], capped = 0;
    (names || []).forEach(function (rawName) {
      var name = normalizeLabelName(rawName);
      if (!name || ids.length >= MAX_LABELS_PER_TASK) return;
      var found = null;
      for (var i = 0; i < labels.length; i++)
        if (labels[i].name.toLowerCase() === name.toLowerCase()) { found = labels[i]; break; }
      if (!found) {
        if (labels.length >= MAX_LABELS) { capped++; return; }
        found = { id: uid("label"), name: name,
          color: LABEL_COLORS[labels.length % LABEL_COLORS.length] };
        labels.push(found);
      }
      if (ids.indexOf(found.id) < 0) ids.push(found.id);
    });
    return { ids: ids, capped: capped };
  }
  function sanitizeLabelIds(raw, labelIds, report) {
    var out = [], seen = Object.create(null), dropped = 0;
    if (Array.isArray(raw)) {
      for (var i = 0; i < raw.length; i++) {
        var id = raw[i];
        if (isId(id) && !seen[id] && out.length < MAX_LABELS_PER_TASK &&
            (!labelIds || Object.prototype.hasOwnProperty.call(labelIds, id))) {
          seen[id] = true; out.push(id);
        } else dropped++;
      }
    } else if (raw != null) dropped++;
    if (report) report.labelRefsDropped += dropped;
    return out;
  }
  /* Saved filters / smart lists: a named snapshot of the filter bar.
     Every field is whitelisted; dangling project/label refs are
     dropped, never kept pointing at nothing. */
  function sanitizeSavedFilter(raw, projectIds, labelIds) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var name = cleanText(raw.name, MAX_NAME).trim();
    if (!name || !isId(raw.id)) return null;
    var dues = ["all", "today", "overdue", "upcoming", "none"];
    var sorts = ["smart", "due", "priority", "title", "created"];
    return { id: raw.id, name: name,
      query: cleanText(raw.query, 200).trim(),
      projectId: (raw.projectId === "all" || (projectIds &&
        Object.prototype.hasOwnProperty.call(projectIds, raw.projectId)))
        ? raw.projectId : "all",
      due: dues.indexOf(raw.due) >= 0 ? raw.due : "all",
      priority: PRIORITIES.concat(["all"]).indexOf(raw.priority) >= 0
        ? raw.priority : "all",
      status: STATUSES.concat(["all"]).indexOf(raw.status) >= 0
        ? raw.status : "all",
      labelIds: sanitizeLabelIds(raw.labelIds, labelIds, null),
      sort: sorts.indexOf(raw.sort) >= 0 ? raw.sort : "smart" };
  }
  function sanitizeSubtask(raw, report) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var title = cleanText(raw.title, MAX_TITLE).trim();
    if (!title) return null;
    if (report && typeof raw.title === "string" && raw.title.trim().length > MAX_TITLE)
      report.truncated++;
    return { id: isId(raw.id) ? raw.id : uid("sub"), title: title,
             done: raw.done === true };
  }
  function sanitizeTask(raw, projectIds, report, labelIds) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var title = cleanText(raw.title, MAX_TITLE).trim();
    if (!title) return null;
    if (report) {
      if (raw.title.trim().length > MAX_TITLE) report.truncated++;
      if (typeof raw.notes === "string" && raw.notes.length > MAX_NOTES) report.truncated++;
    }
    var due = parseDateKey(raw.due) ? raw.due : "";
    var subs = [], subSeen = Object.create(null);
    if (Array.isArray(raw.subtasks)) {
      for (var i = 0; i < raw.subtasks.length && subs.length < MAX_SUBTASKS; i++) {
        var s = sanitizeSubtask(raw.subtasks[i], report);
        if (s) {
          if (subSeen[s.id]) s.id = uid("sub");
          subSeen[s.id] = true;
          subs.push(s);
        }
      }
    }
    if (report && Array.isArray(raw.subtasks))
      report.subtasksDropped += raw.subtasks.length - subs.length;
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
      labelIds: sanitizeLabelIds(raw.labelIds, labelIds, report),
      archived: raw.archived === true,
      /* Date key of the next occurrence already spawned from this task, so
         reopen + re-complete never duplicates it. "" = none spawned. */
      nextSpawnedFor: parseDateKey(raw.nextSpawnedFor) ? raw.nextSpawnedFor : "",
      /* Parent task id when this task was spawned by recurrence, so
         deleting the spawn can re-arm the parent (M9). */
      spawnedFrom: isId(raw.spawnedFrom) ? raw.spawnedFrom : "",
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
      labels: [], savedFilters: [],
      tasks: [], completions: [],
      settings: { sort: "smart", reducedMotion: false, weekStart: 1 } };
  }
  /* Hostile-import-safe: rebuilds state from whitelisted fields only.
     Never merges raw objects, so __proto__/constructor keys cannot leak. */
  function emptyReport() {
    return { tasksIn: 0, tasksKept: 0, tasksDropped: 0,
      projectsIn: 0, projectsKept: 0, projectsDropped: 0,
      labelsIn: 0, labelsKept: 0, labelsDropped: 0, labelRefsDropped: 0,
      savedFiltersIn: 0, savedFiltersKept: 0, savedFiltersDropped: 0,
      subtasksDropped: 0, completionsDropped: 0, truncated: 0 };
  }
  function sanitizeState(raw, report) {
    report = report || emptyReport();
    var state = defaultState();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return state;
    var projects = [{ id: "inbox", name: "Inbox", color: "gold", archived: false }];
    /* Null-prototype maps: ids like "__proto__" or "constructor" are legal
       id strings and must behave as ordinary keys, not inherited members. */
    var seen = Object.create(null); seen.inbox = true;
    if (Array.isArray(raw.projects)) {
      report.projectsIn = raw.projects.length;
      for (var i = 0; i < raw.projects.length && projects.length < MAX_PROJECTS; i++) {
        var p = sanitizeProject(raw.projects[i]);
        if (p && !seen[p.id]) { seen[p.id] = true; projects.push(p); }
      }
      report.projectsKept = projects.length - 1;
      report.projectsDropped = report.projectsIn - report.projectsKept;
    }
    state.projects = projects;
    var labels = [], labelSeen = Object.create(null),
        labelNames = Object.create(null);
    if (Array.isArray(raw.labels)) {
      report.labelsIn = raw.labels.length;
      for (var li = 0; li < raw.labels.length && labels.length < MAX_LABELS; li++) {
        var lab = sanitizeLabel(raw.labels[li]);
        /* Duplicate ids and case-insensitive duplicate names both drop:
           two "Urgent" labels would make chips ambiguous. */
        if (lab && !labelSeen[lab.id] && !labelNames[lab.name.toLowerCase()]) {
          labelSeen[lab.id] = true;
          labelNames[lab.name.toLowerCase()] = true;
          labels.push(lab);
        }
      }
      report.labelsKept = labels.length;
      report.labelsDropped = report.labelsIn - report.labelsKept;
    }
    state.labels = labels;
    var tasks = [], taskSeen = Object.create(null);
    if (Array.isArray(raw.tasks)) {
      report.tasksIn = raw.tasks.length;
      for (var j = 0; j < raw.tasks.length && tasks.length < MAX_TASKS; j++) {
        var t = sanitizeTask(raw.tasks[j], seen, report, labelSeen);
        if (t && !taskSeen[t.id]) { taskSeen[t.id] = true; tasks.push(t); }
      }
      report.tasksKept = tasks.length;
      report.tasksDropped = report.tasksIn - report.tasksKept;
    }
    state.tasks = tasks;
    var savedFilters = [], filterSeen = Object.create(null),
        filterNames = Object.create(null);
    if (Array.isArray(raw.savedFilters)) {
      report.savedFiltersIn = raw.savedFilters.length;
      for (var fi = 0; fi < raw.savedFilters.length &&
           savedFilters.length < MAX_SAVED_FILTERS; fi++) {
        var sf = sanitizeSavedFilter(raw.savedFilters[fi], seen, labelSeen);
        if (sf && !filterSeen[sf.id] && !filterNames[sf.name.toLowerCase()]) {
          filterSeen[sf.id] = true;
          filterNames[sf.name.toLowerCase()] = true;
          savedFilters.push(sf);
        }
      }
      report.savedFiltersKept = savedFilters.length;
      report.savedFiltersDropped =
        report.savedFiltersIn - report.savedFiltersKept;
    }
    state.savedFilters = savedFilters;
    if (Array.isArray(raw.completions)) {
      /* Keep the last 3660 valid entries, scanning from the end so a
         hostile multi-million-entry array is not fully validated. */
      var kept = [];
      for (var c = raw.completions.length - 1; c >= 0 && kept.length < 3660; c--) {
        if (parseDateKey(raw.completions[c])) kept.push(raw.completions[c]);
      }
      report.completionsDropped = raw.completions.length - kept.length;
      state.completions = kept.reverse();
    }
    if (raw.settings && typeof raw.settings === "object") {
      var sorts = ["smart", "due", "priority", "title", "created"];
      if (sorts.indexOf(raw.settings.sort) >= 0) state.settings.sort = raw.settings.sort;
      state.settings.reducedMotion = raw.settings.reducedMotion === true;
      if (raw.settings.weekStart === 0 || raw.settings.weekStart === 1)
        state.settings.weekStart = raw.settings.weekStart;
    }
    return state;
  }
  function parseBackupWithReport(text) {
    if (typeof text !== "string" || text.length > MAX_BACKUP)
      throw new Error("Backup file is missing or too large (20 MB limit).");
    var raw;
    try { raw = JSON.parse(text); } catch (e) {
      throw new Error("That file is not a valid TaskForge backup (JSON expected).");
    }
    if (!raw || raw.app !== "TaskForge" || !raw.state)
      throw new Error("That file is not a TaskForge backup.");
    var report = emptyReport();
    return { state: sanitizeState(raw.state, report), report: report };
  }
  function parseBackup(text) { return parseBackupWithReport(text).state; }
  function reportSummary(report) {
    if (!report) return "";
    var parts = [];
    if (report.tasksDropped) parts.push(report.tasksDropped + " task(s) dropped");
    if (report.projectsDropped) parts.push(report.projectsDropped + " project(s) dropped");
    if (report.subtasksDropped) parts.push(report.subtasksDropped + " subtask(s) dropped");
    if (report.completionsDropped) parts.push(report.completionsDropped + " streak day(s) dropped");
    if (report.labelsDropped) parts.push(report.labelsDropped + " label(s) dropped");
    if (report.labelRefsDropped) parts.push(report.labelRefsDropped + " label link(s) dropped");
    if (report.savedFiltersDropped) parts.push(report.savedFiltersDropped + " saved filter(s) dropped");
    if (report.truncated) parts.push(report.truncated + " field(s) shortened to fit limits");
    return parts.join(", ");
  }
  /* Unique export name so repeated exports never collide (M7). */
  function exportFileName(now, rand) {
    var d = now || new Date();
    var suffix = rand != null ? String(rand)
      : Math.random().toString(36).slice(2, 6);
    return "taskforge-backup-" + dateKey(d) + "-" + pad(d.getHours()) +
      pad(d.getMinutes()) + pad(d.getSeconds()) + "-" + suffix + ".json";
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
      var wantLabels = opts.labelIds && opts.labelIds.length ? opts.labelIds
        : (opts.labelId && opts.labelId !== "all" ? [opts.labelId] : null);
      if (wantLabels) {
        var have = t.labelIds || [];
        for (var li2 = 0; li2 < wantLabels.length; li2++)
          if (have.indexOf(wantLabels[li2]) < 0) return false;
      }
      if (q) {
        /* Part-wise match avoids concatenating up to 10 KB of notes per
           task on every search keystroke. */
        var hit = t.title.toLowerCase().indexOf(q) >= 0 ||
          t.notes.toLowerCase().indexOf(q) >= 0 ||
          (opts.labelNamesById && (t.labelIds || []).some(function (id) {
            var n = opts.labelNamesById[id];
            return n && n.toLowerCase().indexOf(q) >= 0; })) ||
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
                time: "", recurrence: "none", interval: 1, labelNames: [] };
    var s = " " + normalizeDigits(cleanText(text, MAX_TITLE)).trim() + " ";
    var m;
    /* @Label tokens (up to the per-task cap) become labels; an email-like
       "name@host" has no space before @ and stays in the title. */
    s = s.replace(/\s@([\p{L}\p{N}_-]{1,40})(?=\s)/gu, function (whole, name) {
      if (out.labelNames.length < MAX_LABELS_PER_TASK &&
          !out.labelNames.some(function (n) {
            return n.toLowerCase() === name.toLowerCase(); }))
        out.labelNames.push(name);
      return " ";
    });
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
    /* Time: optional "at", trailing punctuation allowed, but a range
       ("9:00 - 10:00") or a longer colon chain ("9:00:30") is context
       that must not be eaten as a due time. */
    var isRange = /\d{1,2}(?::[0-5]\d)?\s*(?:am|pm)?\s*[-\u2013]\s*\d{1,2}(?::[0-5]\d)?\s*(?:am|pm)/i.test(s) ||
      /\d{1,2}:[0-5]\d\s*[-\u2013]\s*\d{1,2}:[0-5]\d/.test(s);
    if (!isRange && (m = /\s(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)(?=[\s.,!?;])\s*[.,!?;]?\s/i.exec(s))) {
      var hour = (+m[1]) % 12 + (/pm/i.test(m[3]) ? 12 : 0);
      out.time = pad(hour) + ":" + (m[2] || "00"); s = s.replace(m[0], " ");
      if (!out.due) out.due = dateKey(base);
    } else if (!isRange && (m = /\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?![0-9:])(?!\s*[-\u2013]\s*\d)(?=[\s.,!?;])\s*[.,!?;]?\s/.exec(s))) {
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
  function labelCounts(tasks) {
    var counts = Object.create(null);
    (tasks || []).forEach(function (t) {
      if (t.archived || t.status === "done") return;
      (t.labelIds || []).forEach(function (id) {
        counts[id] = (counts[id] || 0) + 1;
      });
    });
    return counts;
  }
  /* Month grid: 42 cells (6 weeks) starting on weekStart (0 Sun, 1 Mon),
     each {key, day, inMonth, isToday}. Pure date math, local time. */
  function calendarMonth(year, month, weekStart, todayKey) {
    var first = new Date(year, month, 1);
    var start = addDays(first, -((first.getDay() - (weekStart ? 1 : 0) + 7) % 7));
    var cells = [];
    for (var i = 0; i < 42; i++) {
      var d = addDays(start, i), key = dateKey(d);
      cells.push({ key: key, day: d.getDate(),
        inMonth: d.getMonth() === month, isToday: key === todayKey });
    }
    return cells;
  }
  /* Bucket open tasks by day in [startKey,endKey], expanding recurrence.
     Each entry is {task, occurrenceKey}; per-day lists are capped but
     counts stay exact so "+N more" never lies. */
  function calendarBuckets(tasks, startKey, endKey, capPerDay) {
    var cap = capPerDay == null ? 4 : capPerDay;
    var byDay = Object.create(null), counts = Object.create(null);
    (tasks || []).forEach(function (t) {
      if (t.archived || t.status === "done" || !t.due) return;
      expandRecurrence(t.due, t.recurrence, t.interval, startKey, endKey, 62)
        .forEach(function (key) {
          counts[key] = (counts[key] || 0) + 1;
          var bucket = byDay[key] || (byDay[key] = []);
          if (bucket.length < cap) bucket.push({ task: t, occurrenceKey: key });
        });
    });
    return { byDay: byDay, counts: counts };
  }
  /* Drag-reschedule math. Moving a recurring occurrence shifts the whole
     series start by the same delta (the only honest single-task move);
     returns {due, deltaDays, shiftsSeries} or null for invalid input /
     a no-op / a year the sanitizer would reject. */
  function rescheduleDue(task, occurrenceKey, targetKey) {
    if (!task || !parseDateKey(task.due) || !parseDateKey(targetKey)) return null;
    var occ = parseDateKey(occurrenceKey) ? occurrenceKey : task.due;
    if (occ === targetKey) return null;
    var delta = Math.round((parseDateKey(targetKey) - parseDateKey(occ)) / 86400000);
    var due = dateKey(addDays(parseDateKey(task.due), delta));
    if (!parseDateKey(due)) return null;
    return { due: due, deltaDays: delta,
      shiftsSeries: task.recurrence !== "none" && occ !== task.due };
  }
  /* Home-screen widget summary: today + overdue, open only, exact counts,
     at most 5 rows, titles capped. The native widget renders exactly
     this; it never invents rows when the app has not synced yet. */
  function widgetSummary(tasks, todayKey) {
    var open = (tasks || []).filter(function (t) {
      return !t.archived && t.status !== "done" && t.due &&
        t.due <= todayKey;
    }).sort(function (a, b) {
      if (a.due !== b.due) return a.due < b.due ? -1 : 1;
      var pa = PRI_RANK[a.priority], pb = PRI_RANK[b.priority];
      if (pa !== pb) return pa - pb;
      return (a.time || "99:99") < (b.time || "99:99") ? -1 : 1;
    });
    var overdue = open.filter(function (t) { return t.due < todayKey; }).length;
    return { date: todayKey, total: open.length, overdue: overdue,
      dueToday: open.length - overdue,
      items: open.slice(0, 5).map(function (t) {
        return { id: t.id, title: cleanText(t.title, 80),
          time: t.time || "", overdue: t.due < todayKey };
      }) };
  }
  /* Entitlement architecture: free is complete; Pro is a placeholder until
     A.R.J publishes a real checkout. Support uses the donate-page icon. */
  var ENTITLEMENTS = { free: ["tasks", "projects", "board", "agenda", "stats",
    "recurrence", "reminders", "backup", "labels", "smart-lists",
    "calendar", "widget"], pro: [] };
  function hasEntitlement(plan, feature) {
    return ENTITLEMENTS.free.indexOf(feature) >= 0 ||
      (plan === "pro" && ENTITLEMENTS.pro.indexOf(feature) >= 0);
  }


  /* Save a text file through the real platform path and report what
     actually happened. Android WebView has no blob-download handling, so
     a[download] there silently saves nothing: never use it when a native
     shell is present without a save bridge, and never toast success
     before the native save/share/download really completed.
     Result: {ok, cancelled, busy, unconfirmed, reason}. */
  let nativeSavePending = null;
  let capacitorSaveBusy = false;
  let capacitorExportSeq = 0;
  function saveTextFile(env, name, mime, text) {
    env = env || {};
    const win = env.window || {};
    if (typeof text !== "string") return Promise.resolve({ ok: false, reason: "failed" });
    if (text.length > MAX_BACKUP) return Promise.resolve({ ok: false, reason: "too-large" });
    let bridge = null, bridgeKind = null;
    if (win.ArjoNativeSave && typeof win.ArjoNativeSave.saveText === "function") { bridge = win.ArjoNativeSave; bridgeKind = "saveText"; }
    else if (win.TaskForgeNative && typeof win.TaskForgeNative.saveText === "function") { bridge = win.TaskForgeNative; bridgeKind = "saveText"; }
    else if (win.TaskForgeNative && typeof win.TaskForgeNative.exportBackup === "function") { bridge = win.TaskForgeNative; bridgeKind = "exportBackup"; }
    if (bridge) {
      if (nativeSavePending || capacitorSaveBusy) return Promise.resolve({ ok: false, busy: true, reason: "busy" });
      if (text.length > MAX_BACKUP) return Promise.resolve({ ok: false, reason: "too-large" });
      return new Promise((resolve) => {
        /* Identity-checked settle: a late callback from an earlier save
           must never settle a later save as saved. */
        const settle = (result) => {
          if (nativeSavePending !== settle) return;
          nativeSavePending = null;
          resolve(result);
        };
        nativeSavePending = settle;
        win.TaskForgeExportResult = (ok) => settle(ok
          ? { ok: true, reason: "native" }
          : { ok: false, cancelled: true, reason: "cancelled" });
        try {
          const r = bridgeKind === "exportBackup"
            ? bridge.exportBackup(name, text) : bridge.saveText(name, mime, text);
          if (r && typeof r.then === "function") r.then((v) => {
            if (v && (v.canceled || v.cancelled)) settle({ ok: false, cancelled: true, reason: "cancelled" });
            else if (v && v.ok === false) settle({ ok: false, reason: "failed" });
            else settle({ ok: true, reason: "native" });
          }, () => settle({ ok: false, reason: "failed" }));
          else if (r === false) settle({ ok: false, reason: "failed" });
          else if (r && typeof r === "object" && (r.canceled || r.cancelled))
            settle({ ok: false, cancelled: true, reason: "cancelled" });
          else if (r && typeof r === "object" && r.ok === false)
            settle({ ok: false, reason: "failed" });
          else if (r && typeof r === "object" && r.ok === true)
            settle({ ok: true, reason: "native" });
          /* Otherwise callback-driven: wait, never guess the outcome. */
        } catch (e) { settle({ ok: false, reason: "failed" }); }
      });
    }
    const plugins = win.Capacitor && win.Capacitor.Plugins;
    if (plugins && plugins.Filesystem && plugins.Share) {
      if (capacitorSaveBusy || nativeSavePending) return Promise.resolve({ ok: false, busy: true, reason: "busy" });
      capacitorSaveBusy = true;
      const fs = plugins.Filesystem, share = plugins.Share;
      let uri = null, written = false;
      const unique = Date.now().toString(36) + "-" + (++capacitorExportSeq).toString(36) +
        "-" + Math.random().toString(36).slice(2, 8);
      const cacheName = /\.[^.]+$/.test(name)
        ? name.replace(/\.[^.]+$/, "-" + unique + "$&") : name + "-" + unique;
      const cleanupNow = () => (!written || !fs.deleteFile)
        ? Promise.resolve()
        : Promise.resolve(fs.deleteFile({ path: cacheName, directory: "CACHE" })).catch(() => {});
      /* Recipient may read the URI lazily and Android can report cancel
         after a target was picked: keep the CACHE copy for a grace
         period after success/cancel, delete at once only on failure. */
      const cleanupLater = () => { (env.setTimeout || setTimeout)(() => cleanupNow(), 60000); };
      const finish = (result) => { capacitorSaveBusy = false; return result; };
      return Promise.resolve()
        .then(() => fs.writeFile({ path: cacheName, data: text, directory: "CACHE", encoding: "utf8" }))
        .then((w) => {
          written = true; uri = w && w.uri;
          if (!uri) throw new Error("no uri");
          return share.share({ title: name, dialogTitle: "Save " + name, files: [uri] });
        })
        .then(() => { cleanupLater(); return finish({ ok: true, reason: "share" }); })
        .catch((e) => {
          const cancelled = /cancel|abort/i.test(String((e && (e.message || e.code)) || e || ""));
          if (cancelled) { cleanupLater(); return finish({ ok: false, cancelled: true, unconfirmed: true, reason: "cancelled" }); }
          return cleanupNow().then(() => finish({ ok: false, reason: "failed" }));
        });
    }
    if (win.TaskForgeNative || win.ArjNative || win.ArjoNativeSave || win.Capacitor) {
      /* Native shell without a working save path: a blob download would
         save nothing, so fail honestly instead of faking success. */
      return Promise.resolve({ ok: false, reason: "no-native-save" });
    }
    try {
      const blob = new env.Blob([text], { type: mime + ";charset=utf-8" });
      const url = env.URL.createObjectURL(blob);
      const a = env.document.createElement("a");
      a.href = url; a.download = name;
      env.document.body.appendChild(a); a.click(); a.remove();
      (env.setTimeout || setTimeout)(() => env.URL.revokeObjectURL(url), 4000);
      return Promise.resolve({ ok: true, reason: "download" });
    } catch (e) { return Promise.resolve({ ok: false, reason: "failed" }); }
  }

  return { VERSION: VERSION, STATUSES: STATUSES, PRIORITIES: PRIORITIES,
    RECURRENCES: RECURRENCES, MAX_TASKS: MAX_TASKS,
    MAX_PROJECTS: MAX_PROJECTS, MAX_SUBTASKS: MAX_SUBTASKS,
    MAX_LABELS: MAX_LABELS, MAX_LABELS_PER_TASK: MAX_LABELS_PER_TASK,
    MAX_SAVED_FILTERS: MAX_SAVED_FILTERS, LABEL_COLORS: LABEL_COLORS,
    normalizeLabelName: normalizeLabelName, parseLabelNames: parseLabelNames,
    sanitizeLabel: sanitizeLabel, ensureLabels: ensureLabels,
    sanitizeSavedFilter: sanitizeSavedFilter, labelCounts: labelCounts,
    calendarMonth: calendarMonth, calendarBuckets: calendarBuckets,
    rescheduleDue: rescheduleDue, widgetSummary: widgetSummary, normalizeDigits: normalizeDigits,
    cleanText: cleanText, uid: uid, dateKey: dateKey, parseDateKey: parseDateKey,
    addDays: addDays, nextOccurrence: nextOccurrence,
    expandRecurrence: expandRecurrence, sanitizeTask: sanitizeTask,
    sanitizeState: sanitizeState, defaultState: defaultState,
    parseBackup: parseBackup, parseBackupWithReport: parseBackupWithReport,
    emptyReport: emptyReport, reportSummary: reportSummary,
    exportFileName: exportFileName, MAX_BACKUP: MAX_BACKUP,
    makeBackup: makeBackup,
    compareTasks: compareTasks, filterTasks: filterTasks,
    parseQuickAdd: parseQuickAdd, computeStats: computeStats,
    formatDue: formatDue, reminderAt: reminderAt,
    hasEntitlement: hasEntitlement, ENTITLEMENTS: ENTITLEMENTS, saveTextFile: saveTextFile };
});
