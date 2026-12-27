/* TaskForge MiniMax round-1 regression tests © A.R.J.
   Core behavior is exercised for real; app/native/build wiring that
   needs a device is asserted against source and labelled as such.
   Real device: NOT TESTED. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Core = require("../core.js");
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const app = read("app.js");
const main = read("android/src/com/arj/taskforge/MainActivity.java");
const receiver = read("android/src/com/arj/taskforge/ReminderReceiver.java");
const boot = read("android/src/com/arj/taskforge/BootReceiver.java");
const manifest = read("android/AndroidManifest.xml");
const build = read("android/build.py");

test("M1: import report counts dropped/truncated items", () => {
  const backup = JSON.stringify({ app: "TaskForge", state: {
    projects: [{ id: "p1", name: "P" }, { id: "p1", name: "Dup" }, { name: "No id" }],
    tasks: [
      { id: "a", title: "Keep", notes: "x".repeat(10050),
        subtasks: [{ title: "s1" }, { title: "" }] },
      { id: "a", title: "Duplicate" },
      { title: "" }
    ],
    completions: ["2026-01-01", "not-a-date"]
  }});
  const { state, report } = Core.parseBackupWithReport(backup);
  assert.equal(state.tasks.length, 1);
  assert.equal(report.tasksIn, 3);
  assert.equal(report.tasksDropped, 2);
  assert.equal(report.projectsDropped, 2);
  assert.equal(report.subtasksDropped, 1);
  assert.equal(report.completionsDropped, 1);
  assert.equal(report.truncated, 1);
  assert.match(Core.reportSummary(report), /2 task\(s\) dropped/);
  assert.match(Core.reportSummary(report), /1 field\(s\) shortened/);
});

test("M6: monthly/yearly skip is arithmetic and matches iterative clamping", () => {
  const brute = (first, rec, interval, start, end) => {
    const out = [];
    let cur = first;
    for (let i = 0; i < 20000 && cur <= end; i++) {
      if (cur >= start) out.push(cur);
      cur = Core.nextOccurrence(cur, rec, interval);
      if (!cur) break;
    }
    return out;
  };
  const cases = [
    ["2020-01-31", "monthly", 1, "2026-06-01", "2027-03-31"],
    ["2020-02-29", "yearly", 1, "2026-01-01", "2032-12-31"],
    ["2019-01-31", "monthly", 7, "2026-01-01", "2028-12-31"],
    ["2000-02-29", "yearly", 4, "2096-01-01", "2112-12-31"],
    ["1900-01-31", "monthly", 12, "2026-01-01", "2030-12-31"],
    ["2021-03-31", "monthly", 2, "2026-01-01", "2027-12-31"]
  ];
  for (const [first, rec, interval, start, end] of cases) {
    assert.deepEqual(
      Core.expandRecurrence(first, rec, interval, start, end, 100),
      brute(first, rec, interval, start, end),
      `${first} ${rec} x${interval}`);
  }
  const t0 = Date.now();
  Core.expandRecurrence("1900-01-31", "monthly", 1, "2026-01-01", "2026-12-31", 20);
  assert.ok(Date.now() - t0 < 100, "old monthly series must not iterate month by month");
});

test("M7: export filename is unique per second and suffix", () => {
  const d = new Date(2026, 0, 2, 3, 4, 5);
  assert.equal(Core.exportFileName(d, "ab12"),
    "taskforge-backup-2026-01-02-030405-ab12.json");
  assert.notEqual(Core.exportFileName(d), Core.exportFileName(d));
});

test("M9: spawnedFrom survives sanitize; invalid values cleared", () => {
  const ids = { inbox: 1 };
  assert.equal(Core.sanitizeTask(
    { title: "Next", spawnedFrom: "parent-1" }, ids).spawnedFrom, "parent-1");
  assert.equal(Core.sanitizeTask(
    { title: "Next", spawnedFrom: "../evil" }, ids).spawnedFrom, "");
  assert.match(app, /next\.spawnedFrom = t\.id/);
  assert.match(app, /t\.nextSpawnedFor = ""/);
});

test("M12: quick-add time handles trailing punctuation, at, ranges", () => {
  const today = new Date(2026, 0, 1);
  let q = Core.parseQuickAdd("Call mom tomorrow at 9:00.", today);
  assert.equal(q.title, "Call mom"); assert.equal(q.time, "09:00");
  assert.equal(q.due, "2026-01-02");
  q = Core.parseQuickAdd("Meet at 5pm!", today);
  assert.equal(q.title, "Meet"); assert.equal(q.time, "17:00");
  q = Core.parseQuickAdd("Shift 9:00 - 10:00", today);
  assert.equal(q.time, ""); assert.equal(q.title, "Shift 9:00 - 10:00");
  q = Core.parseQuickAdd("Gym 9am-10am", today);
  assert.equal(q.time, "");
  q = Core.parseQuickAdd("Call 9:00:30", today);
  assert.equal(q.time, "");
});

test("M14: one 20 MB backup limit in core, app, and native bridge", async () => {
  assert.equal(Core.MAX_BACKUP, 20 * 1024 * 1024);
  assert.throws(() => Core.parseBackup("x".repeat(Core.MAX_BACKUP + 1)));
  const r = await Core.saveTextFile(
    { window: { TaskForgeNative: { exportBackup() {} } } },
    "x.json", "application/json", "x".repeat(Core.MAX_BACKUP + 1));
  assert.deepEqual(r, { ok: false, reason: "too-large" });
  assert.match(app, /file\.size > Core\.MAX_BACKUP/);
  assert.match(main, /content\.length\(\) > 20 \* 1024 \* 1024/);
  assert.doesNotMatch(app + main, /25 \* 1024|40 \* 1024/);
});

test("C2/C3 wiring: save() boolean, banner, size guard, rollback, no boot save", () => {
  assert.match(app, /function save\(\) \{/);
  assert.match(app, /text\.length > STORAGE_LIMIT/);
  assert.match(app, /showStorageBanner\("Storage is full/);
  assert.match(app, /function commit\(prev, successMsg/);
  assert.match(app, /state = JSON\.parse\(prev\)/);
  assert.match(app, /if \(boot\.fresh\) save\(\); else \{ syncReminders\(\); syncWidget\(\); \}/);
  assert.doesNotMatch(app, /\n  save\(\);\n  render\(\);/);
  assert.match(read("index.html"), /id="storageBanner" role="alert"/);
});

test("C3/H6 wiring: preserved copy UI, import safety copy and undo", () => {
  assert.match(app, /PRESERVED_KEY/);
  assert.match(app, /restorePreservedBtn/);
  assert.match(app, /exportPreservedBtn/);
  assert.match(app, /discardPreservedBtn/);
  assert.match(app, /localStorage\.setItem\(PREIMPORT_KEY, prev\)/);
  assert.match(app, /"Undo import"/);
  assert.match(app, /function undoImport\(safetyText\)/);
});

test("H2/H3/H4 wiring: nested confirm, dirty choice, subtask dirty flag", () => {
  assert.match(app, /confirmRoot/);
  assert.match(app, /function closeConfirm\(cancelled\)/);
  assert.match(app, /withFormChoice\("Duplicate"/);
  assert.match(app, /without saving/);
  assert.match(app, /activeFormDirty = formDirty/);
  assert.match(app, /id="dirtyNote"/);
  assert.match(read("index.html"), /id="confirmRoot"/);
});

test("M2/M4/M5/M8/M10 wiring: undo delete, cancel posted, bool cache, storage, 900px", () => {
  assert.match(app, /"Task deleted\.", "Undo"/);
  assert.match(app, /cancelNative\(id\)/);
  assert.match(main, /nm\.cancel\(id, 1\)/);
  assert.match(main, /public boolean schedule\(/);
  assert.match(main, /public boolean cancel\(/);
  assert.match(app, /schedule\(id, Core\.reminderAt\(t\), t\.title\) === true/);
  assert.match(app, /addEventListener\("storage"/);
  assert.match(app, /matchMedia\("\(min-width: 900px\)"\)/);
  assert.doesNotMatch(app, /innerWidth [<>]=? 900/);
});

test("H5/H7/L2 wiring: boot receiver, singleTask onNewIntent, back timeout", () => {
  assert.match(manifest, /RECEIVE_BOOT_COMPLETED/);
  assert.match(manifest, /android:launchMode="singleTask"/);
  assert.match(manifest, /\.BootReceiver/);
  assert.match(boot, /ACTION_BOOT_COMPLETED/);
  assert.match(boot, /reschedulePersistedReminders/);
  assert.match(main, /persistReminder\(/);
  assert.match(main, /protected void onNewIntent/);
  assert.match(main, /__taskforgeOpenTask/);
  assert.match(receiver, /putExtra\("taskId", taskId\)/);
  assert.match(main, /postDelayed/);
  assert.match(app, /window\.__taskforgeOpenTask/);
});

test("C1/H1: build.py derives versionCode, asserts asset hashes and inner classes", () => {
  const out = execFileSync("python3", ["-c", `
import importlib.util
spec = importlib.util.spec_from_file_location("b", "android/build.py")
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
assert m.version_code("1.0.2") == 10002
assert m.version_code("2.3.4") == 20304
text = open("android/AndroidManifest.xml").read()
assert 'android:versionCode="10005"' in m.render_manifest(text, m.VERSION)
try:
    m.render_manifest(text.replace("10005", "99999"), m.VERSION)
    raise SystemExit("drift not caught")
except AssertionError:
    pass
print("build-helpers-ok")`], { encoding: "utf8" });
  assert.match(out, /build-helpers-ok/);
  assert.match(build, /def assert_asset_hashes/);
  assert.match(build, /assert_asset_hashes\(stage, dest\)/);
  assert.match(build, /dex missing inner classes/);
  assert.match(build, /"BootReceiver"/);
  assert.doesNotMatch(build, /"10005"/);
});
