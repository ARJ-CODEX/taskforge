/* Paid-feature batch 2 tests © A.R.J.
   Labels/tags, smart lists, month calendar drag-reschedule math,
   home-screen widget summary + native shell wiring. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Core = require("../core.js");
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

function stateWith() {
  return Core.sanitizeState({
    projects: [{ id: "home", name: "Home", color: "red" },
               { id: "work", name: "Work", color: "gold" }],
    labels: [{ id: "bills", name: "bills", color: "red" },
             { id: "urgent-x", name: "urgent", color: "gold" }],
    tasks: [
      { id: "t1", title: "Pay rent", projectId: "home", due: "2026-12-27",
        priority: "urgent", labelIds: ["bills", "urgent-x"] },
      { id: "t2", title: "File taxes", projectId: "work", due: "2026-12-20",
        labelIds: ["bills"] },
      { id: "t3", title: "Gym", projectId: "home", due: "2026-12-27",
        labelIds: [] },
      { id: "t4", title: "Done thing", projectId: "work", status: "done",
        due: "2026-12-27", labelIds: ["bills"] },
      { id: "t5", title: "Archived", archived: true, labelIds: ["bills"] }
    ],
    savedFilters: [{ id: "f1", name: "Bills due", due: "today",
      labelIds: ["bills"], sort: "due" }]
  });
}

test("labels filter across projects; multiple chips require all", () => {
  const st = stateWith();
  const bills = Core.filterTasks(st.tasks, { labelIds: ["bills"], todayKey: "2026-12-27" });
  assert.deepEqual(bills.map((t) => t.id).sort(), ["t1", "t2", "t4"]); // done shown in Done group; archived out
  const both = Core.filterTasks(st.tasks,
    { labelIds: ["bills", "urgent-x"], todayKey: "2026-12-27" });
  assert.deepEqual(both.map((t) => t.id), ["t1"]);
  const counts = Core.labelCounts(st.tasks);
  assert.equal(counts.bills, 2); // done + archived excluded
  assert.equal(counts["urgent-x"], 1);
});

test("search matches label names", () => {
  const st = stateWith();
  const hit = Core.filterTasks(st.tasks, { query: "bill", todayKey: "2026-12-27",
    labelNamesById: { bills: "bills", "urgent-x": "urgent" } });
  assert.deepEqual(hit.map((t) => t.id).sort(), ["t1", "t2", "t4"]);
});

test("quick add @labels: multiple, deduped, email-like stays title", () => {
  const p = Core.parseQuickAdd("Pay rent tomorrow @bills @Home @bills p1",
    new Date(2026, 11, 27));
  assert.equal(p.title, "Pay rent");
  assert.deepEqual(p.labelNames, ["bills", "Home"]);
  const mail = Core.parseQuickAdd("Email bob@example.com today",
    new Date(2026, 11, 27));
  assert.match(mail.title, /bob@example\.com/);
  assert.deepEqual(mail.labelNames, []);
});

test("ensureLabels creates once, case-insensitive, cap is honest", () => {
  const labels = [{ id: "a", name: "Bills", color: "gold" }];
  const r = Core.ensureLabels(labels, ["bills", "new-one", "NEW-ONE"]);
  assert.equal(labels.length, 2);
  assert.equal(r.ids.length, 2);
  assert.equal(r.capped, 0);
  const full = Array.from({ length: Core.MAX_LABELS }, (_, i) =>
    ({ id: "l" + i, name: "label" + i, color: "gold" }));
  const capped = Core.ensureLabels(full, ["overflow-label"]);
  assert.equal(capped.capped, 1);
  assert.equal(capped.ids.length, 0);
  assert.equal(full.length, Core.MAX_LABELS);
});

test("parseLabelNames trims, dedupes, caps per task", () => {
  assert.deepEqual(Core.parseLabelNames(" bills, urgent ,BILLS,, home "),
    ["bills", "urgent", "home"]);
  const many = Core.parseLabelNames(
    Array.from({ length: 30 }, (_, i) => "l" + i).join(","));
  assert.equal(many.length, Core.MAX_LABELS_PER_TASK);
});

test("hostile import: labels/filters whitelisted, dangling refs dropped+reported", () => {
  const report = Core.emptyReport();
  const st = Core.sanitizeState({
    projects: [], completions: [],
    labels: [{ id: "ok", name: "ok" }, { id: "ok", name: "dupe-id" },
             { id: "x2", name: "OK" }, { id: "bad id!", name: "no" },
             "junk", { id: "__proto__", name: "proto" }],
    tasks: [{ id: "t1", title: "x",
      labelIds: ["ok", "ghost", "ok", "__proto__", 42, null] }],
    savedFilters: [
      { id: "f1", name: "Keep", due: "bogus", priority: "bogus",
        projectId: "ghost", labelIds: ["ok", "ghost"], query: "q".repeat(500) },
      { id: "f1", name: "dupe" }, { id: "f2", name: "keep" }, "junk"]
  }, report);
  assert.deepEqual(st.labels.map((l) => l.id), ["ok", "__proto__"]);
  assert.deepEqual(st.tasks[0].labelIds, ["ok", "__proto__"]);
  assert.equal(st.savedFilters.length, 1);
  assert.equal(st.savedFilters[0].due, "all");
  assert.equal(st.savedFilters[0].projectId, "all");
  assert.deepEqual(st.savedFilters[0].labelIds, ["ok"]);
  assert.equal(st.savedFilters[0].query.length, 200);
  assert.ok(report.labelsDropped >= 4);
  assert.ok(report.labelRefsDropped >= 4);
  assert.equal(report.savedFiltersDropped, 3);
  assert.match(Core.reportSummary(report), /label/);
  assert.equal({}.polluted, undefined);
});

test("caps: labels and saved filters truncated at limits", () => {
  const st = Core.sanitizeState({
    labels: Array.from({ length: 300 }, (_, i) =>
      ({ id: "l" + i, name: "label" + i })),
    savedFilters: Array.from({ length: 200 }, (_, i) =>
      ({ id: "f" + i, name: "filter" + i })),
    tasks: [{ title: "x", labelIds: Array.from({ length: 50 }, (_, i) => "l" + i) }]
  });
  assert.equal(st.labels.length, Core.MAX_LABELS);
  assert.equal(st.savedFilters.length, Core.MAX_SAVED_FILTERS);
  assert.equal(st.tasks[0].labelIds.length, Core.MAX_LABELS_PER_TASK);
});

test("backup round-trip keeps labels, smart lists, task label links", () => {
  const st = stateWith();
  const back = Core.parseBackup(Core.makeBackup(st));
  assert.deepEqual(back.labels, st.labels);
  assert.deepEqual(back.savedFilters, st.savedFilters);
  assert.deepEqual(back.tasks[0].labelIds, ["bills", "urgent-x"]);
  // old backup without the new fields still loads
  const old = Core.parseBackup(JSON.stringify({ app: "TaskForge", version: 1,
    state: { projects: [], tasks: [{ title: "legacy" }], completions: [] } }));
  assert.deepEqual(old.labels, []);
  assert.deepEqual(old.savedFilters, []);
  assert.deepEqual(old.tasks[0].labelIds, []);
});

test("calendarMonth: 42 cells, week start, today, month lengths", () => {
  const dec = Core.calendarMonth(2026, 11, 1, "2026-12-27");
  assert.equal(dec.length, 42);
  assert.equal(dec[0].key, "2026-11-30"); // Monday start
  assert.equal(dec.filter((c) => c.inMonth).length, 31);
  assert.equal(dec.find((c) => c.isToday).key, "2026-12-27");
  const feb = Core.calendarMonth(2028, 1, 0, "2028-02-29");
  assert.equal(feb.filter((c) => c.inMonth).length, 29); // leap year
  assert.equal(new Date(feb[0].key + "T12:00:00").getDay(), 0); // Sunday
});

test("calendarBuckets expands recurrence, caps rows, counts exact", () => {
  const tasks = [
    { id: "r", title: "Weekly", due: "2026-12-01", recurrence: "weekly",
      interval: 1, status: "todo", archived: false },
    ...Array.from({ length: 9 }, (_, i) => ({ id: "d" + i, title: "Day " + i,
      due: "2026-12-27", recurrence: "none", status: "todo", archived: false })),
    { id: "done", title: "Done", due: "2026-12-27", recurrence: "none",
      status: "done", archived: false }
  ];
  const { byDay, counts } = Core.calendarBuckets(tasks, "2026-12-01", "2026-12-31", 4);
  assert.equal(counts["2026-12-27"], 9);
  assert.equal(byDay["2026-12-27"].length, 4);
  assert.ok(counts["2026-12-08"] >= 1 && counts["2026-12-29"] >= 1);
});

test("rescheduleDue: plain move, series shift, no-op and invalid rejected", () => {
  const plain = { due: "2026-12-27", recurrence: "none" };
  assert.deepEqual(Core.rescheduleDue(plain, "2026-12-27", "2026-12-30"),
    { due: "2026-12-30", deltaDays: 3, shiftsSeries: false });
  const series = { due: "2026-12-01", recurrence: "weekly" };
  const moved = Core.rescheduleDue(series, "2026-12-15", "2026-12-17");
  assert.equal(moved.due, "2026-12-03");
  assert.equal(moved.shiftsSeries, true);
  assert.equal(Core.rescheduleDue(plain, "2026-12-27", "2026-12-27"), null);
  assert.equal(Core.rescheduleDue(plain, "2026-12-27", "bogus"), null);
  assert.equal(Core.rescheduleDue({ due: "" }, "", "2026-12-27"), null);
  assert.equal(Core.rescheduleDue({ due: "9999-12-31", recurrence: "none" },
    "9999-12-31", "9999-12-30").due, "9999-12-30");
});

test("widgetSummary: exact counts, cap 5, overdue first, done/archived out", () => {
  const tasks = [
    { id: "a", title: "Today low", due: "2026-12-27", priority: "low",
      status: "todo", archived: false, time: "10:00" },
    { id: "b", title: "Overdue urgent", due: "2026-12-20", priority: "urgent",
      status: "todo", archived: false, time: "" },
    { id: "c", title: "Future", due: "2026-12-28", priority: "urgent",
      status: "todo", archived: false },
    { id: "d", title: "Done", due: "2026-12-27", status: "done", archived: false },
    { id: "e", title: "Archived", due: "2026-12-27", status: "todo", archived: true },
    ...Array.from({ length: 8 }, (_, i) => ({ id: "x" + i, title: "Extra " + i,
      due: "2026-12-27", priority: "none", status: "todo", archived: false }))
  ];
  const w = Core.widgetSummary(tasks, "2026-12-27");
  assert.equal(w.total, 10);
  assert.equal(w.overdue, 1);
  assert.equal(w.dueToday, 9);
  assert.equal(w.items.length, 5);
  assert.equal(w.items[0].id, "b");
  assert.equal(w.items[0].overdue, true);
  const empty = Core.widgetSummary([], "2026-12-27");
  assert.deepEqual(empty, { date: "2026-12-27", total: 0, overdue: 0,
    dueToday: 0, items: [] });
});

test("entitlements include the new free features", () => {
  for (const f of ["labels", "smart-lists", "calendar", "widget"])
    assert.equal(Core.hasEntitlement("free", f), true, f);
});

test("native widget wiring is real and complete", () => {
  const manifest = read("android/AndroidManifest.xml");
  assert.match(manifest, /TodayWidgetProvider/);
  assert.match(manifest, /APPWIDGET_UPDATE/);
  assert.match(manifest, /@xml\/taskforge_widget_info/);
  const info = read("android/res/xml/taskforge_widget_info.xml");
  assert.match(info, /@layout\/widget_taskforge/);
  assert.match(info, /home_screen/);
  const layout = read("android/res/layout/widget_taskforge.xml");
  for (const id of ["widget_root", "widget_add", "widget_title",
    "widget_subtitle", "widget_row1", "widget_row5"])
    assert.match(layout, new RegExp(id), id);
  const provider = read("android/src/com/arj/taskforge/TodayWidgetProvider.java");
  assert.match(provider, /extends AppWidgetProvider/);
  assert.match(provider, /RemoteViews/);
  assert.match(provider, /Open TaskForge to refresh/); // stale-day honesty
  assert.match(provider, /WIDGET_QUICK_ADD/);
  const main = read("android/src/com/arj/taskforge/MainActivity.java");
  assert.match(main, /public boolean updateWidget\(String json\)/);
  assert.match(main, /__taskforgeQuickAdd/);
  const app = read("app.js");
  assert.match(app, /updateWidget/);
  assert.match(app, /__taskforgeQuickAdd/);
  assert.match(app, /widgetSummary/);
});

test("UI wiring: chips, smart lists, calendar drag, version, zero credit text", () => {
  const html = read("index.html");
  for (const id of ["labelBar", "smartList", "labelList", "saveFilterBtn",
    "clearFiltersBtn", "manageLabelsBtn"])
    assert.match(html, new RegExp(id), id);
  assert.match(html, /data-view="calendar"/);
  const app = read("app.js");
  for (const needle of ["renderCalendar", "rescheduleTask", "data-cal-task",
    "pointerdown", "applySmartFilter", "saveFilterSheet", "labelManager",
    "toggleLabel", "Move whole series"])
    assert.match(app, new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), needle);
  const css = read("style.css");
  assert.match(css, /\.cal-grid\{[^}]*repeat\(7,minmax\(0,1fr\)\)/);
  assert.match(css, /#bottomNav\{grid-template-columns:repeat\(5/);
  assert.match(css, /\.label-chip\{[^}]*min-height:44px/);
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.version, "1.0.5");
  assert.match(read("android/AndroidManifest.xml"), /versionName="1\.0\.5"/);
  assert.match(read("android/AndroidManifest.xml"), /versionCode="10005"/);
  assert.match(read("android/build.py"), /VERSION = "1\.0\.5"/);
  assert.match(read("android/build.py"), /TodayWidgetProvider/);
  for (const f of ["index.html", "app.js", "core.js", "style.css",
    "README.md", "GUIDE.md", "guide.js", "CHANGELOG.md"])
    assert.doesNotMatch(read(f), /by A\.R\.J/i, f + " credit text");
  // A.R.J link icons preserved, exactly one set
  assert.equal((html.match(/arj-links/g) || []).length, 1);
  assert.match(html, /© A\.R\.J/);
});
