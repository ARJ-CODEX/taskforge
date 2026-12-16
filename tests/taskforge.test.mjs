/* TaskForge unit tests by A.R.J. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const Core = createRequire(import.meta.url)("../core.js");

test("digits normalize Persian/Arabic to ASCII", () => {
  assert.equal(Core.normalizeDigits("۱۲٣٤5"), "12345");
});
test("dateKey/parseDateKey roundtrip and reject invalid", () => {
  assert.equal(Core.dateKey(new Date(2026, 11, 16)), "2026-12-16");
  assert.ok(Core.parseDateKey("2026-02-28"));
  assert.equal(Core.parseDateKey("2026-02-30"), null);
  assert.equal(Core.parseDateKey("16/12/2026"), null);
  assert.equal(Core.parseDateKey("__proto__"), null);
});
test("recurrence daily/weekly with interval", () => {
  assert.equal(Core.nextOccurrence("2026-12-16", "daily", 1), "2026-12-17");
  assert.equal(Core.nextOccurrence("2026-12-16", "daily", 2), "2026-12-18");
  assert.equal(Core.nextOccurrence("2026-12-16", "weekly", 2), "2026-12-30");
  assert.equal(Core.nextOccurrence("2026-12-31", "daily", 1), "2027-01-01");
});
test("monthly clamps to month end incl leap year", () => {
  assert.equal(Core.nextOccurrence("2026-01-31", "monthly", 1), "2026-02-28");
  assert.equal(Core.nextOccurrence("2028-01-31", "monthly", 1), "2028-02-29");
  assert.equal(Core.nextOccurrence("2028-02-29", "yearly", 1), "2029-02-28");
  assert.equal(Core.nextOccurrence("2026-12-16", "none", 1), null);
});
test("expandRecurrence window and cap", () => {
  assert.deepEqual(
    Core.expandRecurrence("2026-12-01", "weekly", 1, "2026-12-01", "2026-12-31"),
    ["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22", "2026-12-29"]);
  assert.equal(Core.expandRecurrence("2026-01-01", "daily", 1, "2026-01-01", "2027-12-31", 10).length, 10);
  assert.deepEqual(Core.expandRecurrence("bad", "daily", 1, "2026-01-01", "2026-02-01"), []);
});
test("quick add parses full sentence", () => {
  const p = Core.parseQuickAdd("Pay rent tomorrow 09:00 p1 #Home every month", new Date(2026, 11, 16));
  assert.equal(p.title, "Pay rent");
  assert.equal(p.due, "2026-12-17");
  assert.equal(p.time, "09:00");
  assert.equal(p.priority, "urgent");
  assert.equal(p.projectName, "Home");
  assert.equal(p.recurrence, "monthly");
});
test("quick add variants and plain title", () => {
  const today = new Date(2026, 11, 16);
  assert.equal(Core.parseQuickAdd("Call bank today p4", today).priority, "low");
  assert.equal(Core.parseQuickAdd("Gym every 2 weeks", today).interval, 2);
  assert.equal(Core.parseQuickAdd("Gym every 2 weeks", today).due, "2026-12-16");
  assert.equal(Core.parseQuickAdd("Just a task", today).title, "Just a task");
  assert.equal(Core.parseQuickAdd("Dentist 2027-01-05 14:30", today).due, "2027-01-05");
  assert.equal(Core.parseQuickAdd("Meeting 9:05", today).time, "09:05");
});
test("sanitizeTask whitelists and clamps", () => {
  const t = Core.sanitizeTask({ title: "  Hi  ", priority: "evil", status: "x",
    due: "2026-13-01", recurrence: "daily", interval: 9999, reminderMin: 7,
    projectId: "nope", subtasks: [{ title: "a" }, { title: "" }, "junk"],
    __proto__: { polluted: true } }, { inbox: 1 });
  assert.equal(t.title, "Hi");
  assert.equal(t.priority, "none");
  assert.equal(t.status, "todo");
  assert.equal(t.due, "");
  assert.equal(t.recurrence, "none");
  assert.equal(t.interval, 365);
  assert.equal(t.reminderMin, -1);
  assert.equal(t.projectId, "inbox");
  assert.equal(t.subtasks.length, 1);
  assert.equal({}.polluted, undefined);
  assert.equal(Core.sanitizeTask({ title: "" }, {}), null);
  assert.equal(Core.sanitizeTask(null, {}), null);
  assert.equal(Core.sanitizeTask([], {}), null);
});
test("hostile backup import is safe", () => {
  const evil = JSON.stringify({ app: "TaskForge", state: {
    projects: [{ id: "inbox", name: "Hacked" }, { id: "p1", name: "Real", color: "red" },
               { id: "bad id!", name: "X" }],
    tasks: [{ id: "t1", title: "<script>alert(1)</script>", projectId: "p1" },
            { id: "t1", title: "duplicate id" },
            { title: "x".repeat(5000) }],
    completions: ["2026-12-16", "not-a-date", 42],
    settings: { sort: "evil", reducedMotion: "yes" },
    __proto__: { polluted: true } } });
  const s = Core.parseBackup(evil);
  assert.equal({}.polluted, undefined);
  assert.equal(s.projects[0].name, "Inbox");
  assert.equal(s.projects.length, 2);
  assert.equal(s.tasks.length, 2);
  assert.ok(s.tasks[1].title.length <= 300);
  assert.deepEqual(s.completions, ["2026-12-16"]);
  assert.equal(s.settings.sort, "smart");
  assert.throws(() => Core.parseBackup("not json"), /not a valid/);
  assert.throws(() => Core.parseBackup('{"app":"Other","state":{}}'), /not a TaskForge/);
  assert.throws(() => Core.parseBackup("x".repeat(21 * 1024 * 1024)), /too large/);
});
test("backup roundtrip", () => {
  const state = Core.defaultState();
  state.tasks.push(Core.sanitizeTask({ id: "a", title: "One", due: "2026-12-20" }, { inbox: 1 }));
  const back = Core.parseBackup(Core.makeBackup(state));
  assert.equal(back.tasks.length, 1);
  assert.equal(back.tasks[0].title, "One");
});
test("filter and sort", () => {
  const ids = { inbox: 1 };
  const tasks = [
    Core.sanitizeTask({ id: "1", title: "Alpha report", priority: "low", due: "2026-12-20" }, ids),
    Core.sanitizeTask({ id: "2", title: "Beta", priority: "urgent", due: "2026-12-10" }, ids),
    Core.sanitizeTask({ id: "3", title: "Gamma", status: "done", due: "2026-12-10" }, ids),
    Core.sanitizeTask({ id: "4", title: "Delta", archived: true }, ids)
  ];
  assert.equal(Core.filterTasks(tasks, { todayKey: "2026-12-16" }).length, 3);
  assert.equal(Core.filterTasks(tasks, { archived: true, todayKey: "2026-12-16" }).length, 1);
  assert.equal(Core.filterTasks(tasks, { due: "overdue", todayKey: "2026-12-16" })[0].id, "2");
  assert.equal(Core.filterTasks(tasks, { query: "report", todayKey: "2026-12-16" }).length, 1);
  const sorted = tasks.filter(t => !t.archived)
    .sort((a, b) => Core.compareTasks(a, b, "smart", "2026-12-16"));
  assert.equal(sorted[0].id, "2");
  assert.equal(sorted[sorted.length - 1].id, "3");
});
test("stats and streak", () => {
  const state = Core.defaultState();
  state.completions = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-16"];
  state.tasks = [
    Core.sanitizeTask({ id: "1", title: "A", due: "2026-12-16" }, { inbox: 1 }),
    Core.sanitizeTask({ id: "2", title: "B", due: "2026-12-01" }, { inbox: 1 }),
    Core.sanitizeTask({ id: "3", title: "C", status: "done" }, { inbox: 1 })
  ];
  const s = Core.computeStats(state, new Date(2026, 11, 16));
  assert.equal(s.streak, 3);
  assert.equal(s.dueToday, 1);
  assert.equal(s.overdue, 1);
  assert.equal(s.percent, 33);
  assert.equal(s.last7.length, 7);
  assert.equal(s.last7[6].count, 2);
});
test("formatDue forces en-US labels", () => {
  const today = new Date(2026, 11, 16);
  assert.equal(Core.formatDue({ due: "2026-12-16", time: "09:00" }, today), "Today · 09:00");
  assert.equal(Core.formatDue({ due: "2026-12-17", time: "" }, today), "Tomorrow");
  assert.match(Core.formatDue({ due: "2027-01-05", time: "" }, today), /Jan 5, 2027/);
  assert.equal(Core.formatDue({ due: "", time: "" }, today), "");
});
test("reminderAt respects offset, done, archived", () => {
  const t = Core.sanitizeTask({ title: "X", due: "2026-12-20", time: "10:00", reminderMin: 30 }, { inbox: 1 });
  const at = new Date(Core.reminderAt(t));
  assert.equal(at.getHours(), 9); assert.equal(at.getMinutes(), 30);
  t.status = "done"; assert.equal(Core.reminderAt(t), 0);
  t.status = "todo"; t.archived = true; assert.equal(Core.reminderAt(t), 0);
});
test("entitlements: free complete, no fake pro features", () => {
  for (const f of ["tasks", "board", "agenda", "recurrence", "reminders", "backup"])
    assert.ok(Core.hasEntitlement("free", f), f);
  assert.equal(Core.ENTITLEMENTS.pro.length, 0);
});
test("caps: huge task list truncated", () => {
  const raw = { tasks: Array.from({ length: 6000 }, (_, i) => ({ id: "t" + i, title: "T" + i })) };
  assert.equal(Core.sanitizeState(raw).tasks.length, 5000);
});

/* --- Heavy-test regressions (2026-12-16) --- */
test("prototype-named ids are ordinary ids, never dangling", () => {
  const s = Core.sanitizeState({
    projects: [{ id: "__proto__", name: "P1" }, { id: "constructor", name: "P2" },
               { id: "toString", name: "P3" }],
    tasks: [{ id: "__proto__", title: "A", projectId: "__proto__" },
            { id: "constructor", title: "B", projectId: "constructor" },
            { id: "t3", title: "C", projectId: "hasOwnProperty" }] });
  assert.deepEqual(s.projects.map(p => p.id), ["inbox", "__proto__", "constructor", "toString"]);
  assert.equal(s.tasks.length, 3);
  assert.equal(s.tasks[0].projectId, "__proto__");
  assert.equal(s.tasks[2].projectId, "inbox"); // unknown project -> inbox
  assert.equal({}.polluted, undefined);
});
test("truncation never splits a surrogate pair; bidi controls stripped", () => {
  const t = Core.sanitizeTask({ title: "x".repeat(299) + "😀😀" }, { inbox: 1 });
  assert.equal(t.title.length, 299);
  assert.equal(Core.cleanText("a\u202Eevil\u2066b", 100), "aevilb");
});
test("recurrence never mints a five-digit year", () => {
  assert.equal(Core.nextOccurrence("9999-12-31", "daily", 1), null);
  assert.equal(Core.nextOccurrence("9999-12-30", "daily", 1), "9999-12-31");
  assert.deepEqual(Core.expandRecurrence("2026-01-01", "daily", 1, "2026-01-01", "2026-01-10", 0), []);
  assert.deepEqual(Core.expandRecurrence("2026-01-01", "daily", 1, "2026-02-01", "2026-01-01"), []);
});
test("duplicate subtask ids are regenerated", () => {
  const t = Core.sanitizeTask({ title: "x", subtasks: [
    { id: "s1", title: "a" }, { id: "s1", title: "b" }] }, { inbox: 1 });
  assert.equal(t.subtasks.length, 2);
  assert.notEqual(t.subtasks[0].id, t.subtasks[1].id);
});
test("nextSpawnedFor survives sanitize; invalid values cleared", () => {
  const a = Core.sanitizeTask({ title: "x", nextSpawnedFor: "2026-12-17" }, { inbox: 1 });
  assert.equal(a.nextSpawnedFor, "2026-12-17");
  const b = Core.sanitizeTask({ title: "x", nextSpawnedFor: "junk" }, { inbox: 1 });
  assert.equal(b.nextSpawnedFor, "");
});
test("quick add am/pm and large intervals", () => {
  const today = new Date(2026, 11, 16);
  assert.equal(Core.parseQuickAdd("Dentist 2:30 pm", today).time, "14:30");
  assert.equal(Core.parseQuickAdd("Gym 6am", today).time, "06:00");
  assert.equal(Core.parseQuickAdd("Flight 12:00 am", today).time, "00:00");
  assert.equal(Core.parseQuickAdd("Flight 12:00 pm", today).time, "12:00");
  assert.equal(Core.parseQuickAdd("Task every 1000 days", today).interval, 365);
  assert.equal(Core.parseQuickAdd("Task every 1000 days", today).title, "Task");
});
test("completions keep last 3660 valid without full scan semantics change", () => {
  const raw = { completions: ["bad", ...Array(4000).fill("2026-12-16"), "also-bad"] };
  const s = Core.sanitizeState(raw);
  assert.equal(s.completions.length, 3660);
  assert.ok(s.completions.every(k => k === "2026-12-16"));
});
test("caps are exported for UI enforcement", () => {
  assert.equal(Core.MAX_TASKS, 5000);
  assert.equal(Core.MAX_PROJECTS, 200);
  assert.equal(Core.MAX_SUBTASKS, 100);
});
