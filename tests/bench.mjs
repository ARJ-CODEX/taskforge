/* TaskForge recurrence/scheduling benchmark by A.R.J. (Rust assessment input) */
import { createRequire } from "node:module";
const Core = createRequire(import.meta.url)("../core.js");
const tasks = [];
for (let i = 0; i < 5000; i++) {
  tasks.push(Core.sanitizeTask({ id: "t" + i, title: "Task " + i,
    due: "2026-12-01", time: "09:00", reminderMin: 15,
    recurrence: ["daily", "weekly", "monthly"][i % 3], interval: (i % 4) + 1,
    priority: ["urgent", "high", "medium", "low"][i % 4] }, { inbox: 1 }));
}
function bench(name, fn, rounds = 20) {
  fn(); // warm up
  const t0 = performance.now();
  let out;
  for (let i = 0; i < rounds; i++) out = fn();
  const ms = (performance.now() - t0) / rounds;
  console.log(`${name}: ${ms.toFixed(3)} ms/op (${out})`);
  return ms;
}
bench("expand 5000 recurring tasks over 14-day agenda (app cap 14)", () =>
  tasks.reduce((n, t) => n + Core.expandRecurrence(t.due, t.recurrence, t.interval,
    "2026-12-16", "2026-12-29", 14).length, 0));
const daily = tasks.map((t) => ({ ...t, recurrence: "daily", interval: 1 }));
bench("expand 5000 daily tasks over 14-day agenda (worst case)", () =>
  daily.reduce((n, t) => n + Core.expandRecurrence(t.due, t.recurrence, t.interval,
    "2026-12-16", "2026-12-29", 14).length, 0));
bench("expand 5000 recurring tasks over 366 days", () =>
  tasks.reduce((n, t) => n + Core.expandRecurrence(t.due, t.recurrence, t.interval,
    "2026-12-01", "2027-12-01", 366).length, 0));
bench("filter+smart-sort 5000 tasks", () =>
  Core.filterTasks(tasks, { todayKey: "2026-12-16" })
    .sort((a, b) => Core.compareTasks(a, b, "smart", "2026-12-16")).length);
bench("reminder scheduling scan 5000 tasks", () =>
  tasks.reduce((n, t) => n + (Core.reminderAt(t) > 0 ? 1 : 0), 0));
bench("sanitize hostile state 5000 tasks", () =>
  Core.sanitizeState({ tasks }).tasks.length);
