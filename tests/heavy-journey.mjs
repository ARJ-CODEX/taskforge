/* TaskForge heavy real-usage journey test by A.R.J.
   Headless Chromium: create/edit/complete/recurring/projects/board/agenda/
   reminders/import/export/reload/offline, overlay Back behavior, focus
   trap, drawer inertness, and 2,000-task render caps. */
import { createRequire } from "node:module";
import fs from "node:fs";
import assert from "node:assert/strict";

const require = createRequire("/home/hatch/workspace/app-audit/tools/package.json");
const { chromium } = require("playwright-core");
const exeDir = fs.readdirSync(process.env.HOME + "/.cache/ms-playwright")
  .filter((d) => d.startsWith("chromium_headless_shell")).sort().pop();
const browser = await chromium.launch({
  executablePath: `${process.env.HOME}/.cache/ms-playwright/${exeDir}/chrome-headless-shell-linux64/chrome-headless-shell`,
  args: ["--no-sandbox"]
});
const URL = "file:///home/hatch/workspace/taskforge/index.html";
const errors = [];
const key = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
  "-" + String(d.getDate()).padStart(2, "0");
const today = new Date();
const tomorrow = new Date(Date.now() + 86400000);

async function stored(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("taskforge.v1")));
}
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("PAGEERROR " + String(e)));
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.addInitScript(() => {
    window.__native = [];
    window.TaskForgeNative = {
      schedule: (id, at, title) => { window.__native.push(["schedule", id, at, title]); return true; },
      cancel: (id) => { window.__native.push(["cancel", id]); return true; },
      exportBackup: (name, text) => window.__native.push(["export", name, text.length])
    };
  });
  await page.goto(URL, { waitUntil: "load" });
  await page.waitForTimeout(400);

  /* Closed drawer is inert and not tab-reachable. */
  assert.equal(await page.evaluate(() => document.querySelector("#drawer").inert), true);
  const tabbed = [];
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    tabbed.push(await page.evaluate(() =>
      !!document.activeElement.closest("#drawer")));
  }
  assert.ok(!tabbed.includes(true), "tab entered closed drawer");

  /* Touch target: complete button is 44px. */
  const checkSize = await page.evaluate(() => {
    const r = document.querySelector(".check-btn").getBoundingClientRect();
    return [r.width, r.height];
  });
  assert.ok(checkSize[0] >= 44 && checkSize[1] >= 44, "check target " + checkSize);

  /* Quick add: full parse + am/pm + new project. */
  await page.fill("#quickInput", "Pay rent tomorrow 9:00 am p1 #Home every month");
  await page.click("#quickBtn");
  await page.waitForTimeout(250);
  let state = await stored(page);
  const rent = state.tasks.find((t) => t.title === "Pay rent");
  assert.ok(rent, "rent task created");
  assert.equal(rent.time, "09:00");
  assert.equal(rent.priority, "urgent");
  assert.equal(rent.recurrence, "monthly");
  assert.equal(rent.due, key(tomorrow));

  /* Editor: create a recurring reminder task with subtasks. */
  await page.click("#menuBtn"); await page.waitForTimeout(400);
  await page.click("#newTaskBtn"); await page.waitForSelector(".sheet");
  await page.fill("#fTitle", "Daily standup notes");
  await page.fill("#fNotes", "Bring yesterday's blockers.");
  await page.fill("#fDue", key(tomorrow));
  await page.fill("#fTime", "10:00");
  await page.selectOption("#fRecurrence", "daily");
  await page.selectOption("#fReminder", "15");
  await page.fill("#fSub", "Write summary");
  await page.click("#addSub"); await page.waitForTimeout(150);
  await page.click("#saveTask"); await page.waitForTimeout(300);
  assert.equal(await page.$(".sheet"), null, "editor closed after save");
  state = await stored(page);
  const standup = state.tasks.find((t) => t.title === "Daily standup notes");
  assert.ok(standup && standup.subtasks.length === 1, "editor task + subtask");

  /* Reminder bridge: scheduled once; unrelated save makes no bridge calls. */
  let native = await page.evaluate(() => window.__native);
  assert.ok(native.some((c) => c[0] === "schedule" && c[1] === standup.id),
    "native reminder scheduled");
  await page.evaluate(() => { window.__native = []; });
  await page.evaluate(() => document.querySelector("#motionToggle").click());
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__native), [],
    "unrelated save must not re-schedule reminders");
  await page.evaluate(() => document.querySelector("#motionToggle").click());

  /* Complete recurring -> spawn; reopen + re-complete -> no duplicate,
     completion counted once. */
  await page.click(`[data-toggle="${standup.id}"]`); await page.waitForTimeout(250);
  state = await stored(page);
  assert.equal(state.tasks.filter((t) => t.title === "Daily standup notes").length, 2,
    "next occurrence spawned");
  assert.equal(state.completions.filter((k) => k === key(today)).length, 1);
  await page.click(`[data-toggle="${standup.id}"]`); await page.waitForTimeout(250);
  await page.click(`[data-toggle="${standup.id}"]`); await page.waitForTimeout(250);
  state = await stored(page);
  assert.equal(state.tasks.filter((t) => t.title === "Daily standup notes").length, 2,
    "re-complete must not duplicate next occurrence");
  assert.equal(state.completions.filter((k) => k === key(today)).length, 1,
    "re-complete counts once");

  /* Board move + agenda + stats. */
  await page.click('[data-view="board"]'); await page.waitForTimeout(350);
  assert.match(await page.textContent("#view"), /To do/);
  const moveBtn = await page.$('[data-move="doing"]');
  assert.ok(moveBtn, "board move button exists");
  await moveBtn.click(); await page.waitForTimeout(250);
  await page.click('[data-view="agenda"]'); await page.waitForTimeout(350);
  assert.match(await page.textContent("#view"), /Today/);
  assert.match(await page.textContent("#view"), /Pay rent/);
  await page.click('[data-view="stats"]'); await page.waitForTimeout(350);
  assert.match(await page.textContent("#view"), /Day streak/);
  await page.click('[data-view="list"]'); await page.waitForTimeout(250);

  /* Search (debounced) + filter. */
  await page.click("#searchToggle");
  await page.fill("#searchInput", "standup");
  await page.waitForTimeout(400);
  assert.match(await page.textContent("#view"), /Daily standup notes/);
  assert.doesNotMatch(await page.textContent("#view"), /Pay rent/);
  await page.fill("#searchInput", "");
  await page.waitForTimeout(400);
  await page.click("#searchToggle");

  /* Sheet focus trap: Tab never escapes the dialog. */
  await page.click("[data-edit]"); await page.waitForSelector(".sheet");
  await page.waitForTimeout(200);
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    assert.ok(await page.evaluate(() =>
      !!document.activeElement.closest(".sheet")), "focus escaped sheet");
  }
  /* Editor -> delete confirm is a nested overlay: cancelling it
     returns to the editor with edits intact (H2). Closing the editor
     then leaves no dead history entry; drawer Back closes the drawer. */
  await page.fill("#fTitle", "Edited but not saved");
  await page.click("#deleteTask"); await page.waitForTimeout(250);
  assert.match(await page.textContent(".confirm-card h2"), /Delete task/);
  await page.click("#confirmCancel"); await page.waitForTimeout(350);
  assert.equal(await page.$(".confirm-card"), null, "confirm cancelled");
  assert.equal(await page.inputValue("#fTitle"), "Edited but not saved",
    "editor edits survive confirm cancel");
  await page.click(".sheet [data-close]"); await page.waitForTimeout(250);
  /* Dirty editor asks Discard/Keep editing instead of closing. */
  assert.match(await page.textContent("body"), /Discard unsaved changes/);
  await page.evaluate(() => {
    [...document.querySelectorAll("button")]
      .find((b) => b.textContent === "Discard").click();
  });
  await page.waitForTimeout(350);
  assert.equal(await page.$(".sheet"), null, "editor discarded and closed");
  await page.click("#menuBtn"); await page.waitForTimeout(400);
  assert.ok(await page.evaluate(() =>
    document.querySelector("#drawer").classList.contains("open")));
  await page.goBack(); await page.waitForTimeout(350);
  assert.ok(await page.evaluate(() =>
    !document.querySelector("#drawer").classList.contains("open")),
    "Back closes drawer instead of leaving the app");
  assert.match(page.url(), /taskforge\/index\.html/);

  /* Archive + restore. */
  await page.click("#menuBtn"); await page.waitForTimeout(400);
  await page.click("#archiveBtn"); await page.waitForTimeout(300);
  assert.match(await page.textContent("#viewTitle"), /Archive/);
  await page.click('[data-view="list"]'); await page.waitForTimeout(250);

  /* Export through native bridge (Android save picker path). */
  await page.click("#menuBtn"); await page.waitForTimeout(400);
  await page.click("#backupBtn"); await page.waitForSelector(".sheet");
  await page.evaluate(() => { window.__native = []; });
  await page.click("#exportBtn"); await page.waitForTimeout(250);
  native = await page.evaluate(() => window.__native);
  assert.ok(native.some((c) => c[0] === "export" &&
    /^taskforge-backup-.*\.json$/.test(c[1]) && c[2] > 100),
    "native export invoked: " + JSON.stringify(native));
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);

  /* Import hostile backup: XSS title rendered as text, proto ids safe,
     old reminders cancelled (no ghosts). */
  const beforeIds = (await stored(page)).tasks.map((t) => t.id);
  const hostile = JSON.stringify({ app: "TaskForge", state: {
    projects: [{ id: "__proto__", name: "Proto" }, { id: "p1", name: "Imported", color: "red" }],
    tasks: [
      { id: "imp1", title: '<img src=x onerror="window.__xss=1">', projectId: "p1",
        due: key(tomorrow), time: "08:00", reminderMin: 0 },
      { id: "imp1", title: "duplicate" },
      { id: "constructor", title: "Ctor task", projectId: "__proto__" }],
    completions: [key(today)], settings: { sort: "smart" },
    __proto__: { polluted: true } } });
  await page.evaluate(() => { window.__native = []; });
  await page.setInputFiles("#importFile", {
    name: "backup.json", mimeType: "application/json",
    buffer: Buffer.from(hostile) });
  await page.waitForSelector(".confirm-card"); await page.waitForTimeout(250);
  assert.match(await page.textContent(".confirm-card"), /Replace all data/);
  await page.click("#confirmYes"); await page.waitForTimeout(400);
  state = await stored(page);
  assert.equal(state.tasks.length, 2, "duplicate id dropped on import");
  assert.equal(await page.evaluate(() => window.__xss || 0), 0, "no XSS on import");
  assert.equal(await page.evaluate(() => ({}).polluted), undefined);
  assert.match(await page.textContent("#view"), /Ctor task/);
  native = await page.evaluate(() => window.__native);
  const cancelled = native.filter((c) => c[0] === "cancel").map((c) => c[1]);
  assert.ok(beforeIds.some((id) => cancelled.includes(id)),
    "import cancels replaced tasks' reminders: " + JSON.stringify(native));

  /* Invalid import leaves data untouched. */
  await page.setInputFiles("#importFile", {
    name: "nope.json", mimeType: "application/json",
    buffer: Buffer.from('{"app":"Other","state":{}}') });
  await page.waitForTimeout(400);
  assert.equal((await stored(page)).tasks.length, 2, "invalid import rejected safely");

  /* Reload persistence + offline reload; no network requests at all. */
  await page.reload({ waitUntil: "load" }); await page.waitForTimeout(400);
  assert.match(await page.textContent("#view"), /Ctor task/);
  await ctx.setOffline(true);
  await page.reload({ waitUntil: "load" }); await page.waitForTimeout(400);
  assert.match(await page.textContent("#view"), /Ctor task/);
  await ctx.setOffline(false);
  assert.ok(requests.every((u) => u.startsWith("file://")),
    "non-file requests: " + requests.filter((u) => !u.startsWith("file://")));
  await ctx.close();

  /* Stress: 2,000 daily tasks — list/board/agenda DOM stays capped. */
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page2 = await ctx2.newPage();
  page2.on("pageerror", (e) => errors.push("STRESS PAGEERROR " + String(e)));
  const tasks = Array.from({ length: 2000 }, (_, i) => ({
    id: "t" + i, title: "Stress task " + i, due: key(today), time: "09:00",
    reminderMin: -1, recurrence: "daily", interval: 1, projectId: "inbox",
    status: "todo", priority: "medium",
    subtasks: [{ id: "s" + i, title: "step", done: false }] }));
  await page2.addInitScript((s) =>
    localStorage.setItem("taskforge.v1", JSON.stringify(s)),
    { version: 1, projects: [{ id: "inbox", name: "Inbox", color: "gold" }],
      tasks, completions: [], settings: { sort: "smart", reducedMotion: false } });
  const t0 = Date.now();
  await page2.goto(URL, { waitUntil: "load" });
  await page2.waitForTimeout(600);
  const listCards = await page2.evaluate(() =>
    document.querySelectorAll(".task-card").length);
  assert.ok(listCards <= 300, "list cards capped: " + listCards);
  assert.match(await page2.textContent("#view"), /Showing 300 of 2000/);
  await page2.click('[data-view="agenda"]');
  await page2.waitForTimeout(600);
  const agendaCards = await page2.evaluate(() =>
    document.querySelectorAll(".task-card").length);
  assert.ok(agendaCards <= 14 * 30, "agenda cards capped: " + agendaCards);
  assert.match(await page2.textContent("#view"), /Showing 30 of 2000/);
  await page2.click('[data-view="board"]');
  await page2.waitForTimeout(600);
  const boardCards = await page2.evaluate(() =>
    document.querySelectorAll(".task-card").length);
  assert.ok(boardCards <= 300, "board cards capped: " + boardCards);
  console.log(`stress render caps ok (list=${listCards} agenda=${agendaCards} ` +
    `board=${boardCards}) in ${Date.now() - t0}ms`);
  await ctx2.close();

  assert.deepEqual(errors, [], "console/page errors: " + errors.join("; "));
  console.log("HEAVY JOURNEY PASS");
} finally {
  await browser.close();
}
