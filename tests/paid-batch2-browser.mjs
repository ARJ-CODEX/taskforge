/* Paid-feature batch 2 browser journey © A.R.J.
   Labels/chips, smart lists, month drag-reschedule, widget bridge,
   overflow/scroll at several widths, multi-tab. Headless Chromium. */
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
const pad = (n) => String(n).padStart(2, "0");
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = new Date();
const todayKey = key(today);
const plus = (n) => key(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));

function seedState() {
  return {
    version: 1,
    projects: [
      { id: "inbox", name: "Inbox", color: "gold", archived: false },
      { id: "home", name: "Home", color: "red", archived: false },
      { id: "work", name: "Work", color: "gold", archived: false }
    ],
    labels: [
      { id: "bills", name: "bills", color: "red" },
      { id: "focus", name: "focus", color: "gold" }
    ],
    savedFilters: [],
    tasks: [
      { id: "t-rent", title: "Pay rent", projectId: "home", status: "todo",
        priority: "urgent", due: todayKey, time: "09:00", labelIds: ["bills", "focus"],
        subtasks: [], createdAt: 1 },
      { id: "t-tax", title: "File taxes", projectId: "work", status: "todo",
        priority: "high", due: plus(-2), labelIds: ["bills"], subtasks: [], createdAt: 2 },
      { id: "t-gym", title: "Gym session", projectId: "home", status: "todo",
        priority: "low", due: todayKey, labelIds: ["focus"], subtasks: [], createdAt: 3 },
      { id: "t-weekly", title: "Weekly review", projectId: "work", status: "todo",
        priority: "medium", due: plus(1), recurrence: "weekly", interval: 1,
        labelIds: [], subtasks: [], createdAt: 4 }
    ],
    completions: [],
    settings: { sort: "smart", reducedMotion: false, weekStart: 1 }
  };
}

async function overflow(page, label) {
  const bad = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll("body *").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > innerWidth + 1 || r.left < -1) &&
          !el.closest(".board") && !el.closest("#drawer:not(.open)") &&
          !el.closest("#labelBar") &&
          getComputedStyle(el).position !== "fixed")
        out.push(el.tagName + "." + el.className + " right=" + Math.round(r.right));
    });
    return out.slice(0, 5);
  });
  assert.deepEqual(bad, [], label + " overflow: " + bad.join("; "));
}
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("PAGEERROR " + String(e)));
  await page.addInitScript((state) => {
    localStorage.setItem("taskforge.v1", JSON.stringify(state));
    window.__widgetPushes = [];
    window.TaskForgeNative = {
      schedule: () => true, cancel: () => true, exitApp: () => {},
      updateWidget: (json) => { window.__widgetPushes.push(json); return true; }
    };
  }, seedState());
  await page.goto("file:///home/hatch/workspace/taskforge/index.html", { waitUntil: "load" });
  await page.waitForTimeout(400);

  // Label chips visible with counts; widget summary pushed on boot
  assert.match(await page.textContent("#labelBar"), /@bills/);
  const widget = await page.evaluate(() =>
    JSON.parse(window.__widgetPushes[window.__widgetPushes.length - 1]));
  assert.equal(widget.date, todayKey);
  assert.equal(widget.overdue, 1);
  assert.equal(widget.dueToday, 2);
  assert.equal(widget.items[0].title, "File taxes");
  await overflow(page, "list+chips");

  // Chip filter across projects: bills -> rent (Home) + taxes (Work), no gym
  await page.click('#labelBar [data-label="bills"]');
  await page.waitForTimeout(200);
  let view = await page.textContent("#view");
  assert.match(view, /Pay rent/); assert.match(view, /File taxes/);
  assert.doesNotMatch(view, /Gym session/);
  // AND semantics: + focus -> only rent
  await page.click('#labelBar [data-label="focus"]');
  await page.waitForTimeout(200);
  view = await page.textContent("#view");
  assert.match(view, /Pay rent/); assert.doesNotMatch(view, /File taxes/);
  await page.click("[data-clear-labels]");
  await page.waitForTimeout(200);
  assert.match(await page.textContent("#view"), /Gym session/);

  // Quick add @label creates + assigns
  await page.fill("#quickInput", "Call landlord tomorrow @housing @bills");
  await page.click("#quickBtn");
  await page.waitForTimeout(300);
  assert.match(await page.textContent("#labelBar"), /@housing/);
  assert.match(await page.textContent("#view"), /Call landlord/);
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("taskforge.v1")));
  const landlord = stored.tasks.find((t) => t.title === "Call landlord");
  assert.equal(landlord.labelIds.length, 2);

  // Smart list: save current bills filter, clear, re-apply from drawer
  await page.click('#labelBar [data-label="bills"]');
  await page.click("#searchToggle");
  await page.click("#saveFilterBtn");
  await page.waitForSelector("#sfName");
  await page.fill("#sfName", "My bills");
  await page.click("#saveSmart");
  await page.waitForTimeout(300);
  await page.click("#clearFiltersBtn");
  await page.waitForTimeout(200);
  assert.match(await page.textContent("#view"), /Gym session/);
  await page.click("#menuBtn");
  await page.waitForTimeout(350);
  assert.match(await page.textContent("#smartList"), /My bills/);
  assert.match(await page.textContent("#smartList"), /Overdue/);
  await overflow(page, "drawer smart/labels");
  await page.screenshot({ path: "/tmp/taskforge-drawer.png" });
  const smartBtn = await page.$('#smartList [data-smart^="filter-"]');
  await smartBtn.click();
  await page.waitForTimeout(300);
  view = await page.textContent("#view");
  assert.match(view, /Pay rent/); assert.doesNotMatch(view, /Gym session/);
  // Built-in overdue smart list
  await page.click("#menuBtn"); await page.waitForTimeout(350);
  await page.click('[data-smart="builtin-overdue"]');
  await page.waitForTimeout(300);
  view = await page.textContent("#view");
  assert.match(view, /File taxes/); assert.doesNotMatch(view, /Pay rent/);
  if (await page.evaluate(() => document.querySelector("#filterBar").hidden))
    await page.click("#searchToggle");
  await page.click("#clearFiltersBtn");
  await page.waitForTimeout(200);

  // Month calendar: render, tap-select + tap-day reschedule, undo
  await page.click('[data-view="calendar"]');
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".cal-day").count(), 42);
  assert.match(await page.textContent("#view"), /Pay rent/);
  await overflow(page, "calendar 390");
  await page.screenshot({ path: "/tmp/taskforge-calendar.png" });
  const targetKey = plus(3);
  await page.click('[data-cal-task="t-gym"]');
  await page.waitForTimeout(200);
  assert.match(await page.textContent(".cal-hint"), /Selected for moving/);
  await page.click(`[data-cal-day="${targetKey}"] .cal-day-num`);
  await page.waitForTimeout(300);
  let st = await page.evaluate(() => JSON.parse(localStorage.getItem("taskforge.v1")));
  assert.equal(st.tasks.find((t) => t.id === "t-gym").due, targetKey);
  await page.click(".toast-action"); // Undo move
  await page.waitForTimeout(300);
  st = await page.evaluate(() => JSON.parse(localStorage.getItem("taskforge.v1")));
  assert.equal(st.tasks.find((t) => t.id === "t-gym").due, todayKey);

  // Drag reschedule with real pointer movement
  const chip = await page.locator('[data-cal-task="t-rent"]').boundingBox();
  const day = await page.locator(`[data-cal-day="${plus(2)}"]`).boundingBox();
  await page.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2);
  await page.mouse.down();
  await page.mouse.move(day.x + day.width / 2, day.y + day.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  st = await page.evaluate(() => JSON.parse(localStorage.getItem("taskforge.v1")));
  assert.equal(st.tasks.find((t) => t.id === "t-rent").due, plus(2),
    "drag reschedule");
  assert.equal(await page.locator(".drag-ghost").count(), 0, "ghost cleaned");

  // Recurring occurrence move asks whole-series; cancel keeps series
  const occKey = plus(8); // weekly review occurrence
  const occ = page.locator(`[data-cal-task="t-weekly"][data-cal-occ="${occKey}"]`);
  if (await occ.count()) {
    await occ.first().click();
    await page.waitForTimeout(200);
    await page.click(`[data-cal-day="${plus(9)}"] .cal-day-num`);
    await page.waitForTimeout(300);
    assert.match(await page.textContent("#confirmRoot"), /Move whole series/);
    await page.click("#confirmCancel");
    await page.waitForTimeout(200);
    st = await page.evaluate(() => JSON.parse(localStorage.getItem("taskforge.v1")));
    assert.equal(st.tasks.find((t) => t.id === "t-weekly").due, plus(1));
  }

  // Editor labels: dirty tracking + save
  await page.click('[data-view="list"]');
  await page.waitForTimeout(200);
  await page.click('[data-edit="t-gym"]');
  await page.waitForSelector("#fLabels");
  assert.equal(await page.inputValue("#fLabels"), "focus");
  await page.fill("#fLabels", "focus, health");
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() =>
    document.querySelector("#dirtyNote").hidden), false);
  await page.click("#saveTask");
  await page.waitForTimeout(300);
  assert.match(await page.textContent("#labelBar"), /@health/);

  // Widget quick-add entry focuses the box
  await page.evaluate(() => window.__taskforgeQuickAdd());
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.activeElement.id), "quickInput");

  // Multi-tab: another page removes bills label; stale chip filter pruned
  await page.click('#labelBar [data-label="bills"]');
  await page.waitForTimeout(200);
  const page2 = await ctx.newPage();
  await page2.goto("file:///home/hatch/workspace/taskforge/index.html", { waitUntil: "load" });
  await page2.waitForTimeout(300);
  await page2.evaluate(() => {
    const st2 = JSON.parse(localStorage.getItem("taskforge.v1"));
    st2.labels = st2.labels.filter((l) => l.id !== "bills");
    st2.tasks.forEach((t) => { t.labelIds = (t.labelIds || []).filter((x) => x !== "bills"); });
    localStorage.setItem("taskforge.v1", JSON.stringify(st2));
  });
  await page.waitForTimeout(500);
  assert.doesNotMatch(await page.textContent("#labelBar"), /@bills/);
  assert.match(await page.textContent("#view"), /Gym session/);
  await page2.close();

  // Widths: overflow + scrollability of view and drawer
  for (const w of [320, 390, 900, 1280]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.click('[data-view="calendar"]');
    await page.waitForTimeout(250);
    await overflow(page, "calendar " + w);
    await page.click('[data-view="list"]');
    await page.waitForTimeout(200);
    await overflow(page, "list " + w);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const scrollable = await page.evaluate(() => {
    const v = document.querySelector("#view");
    return getComputedStyle(v).overflowY;
  });
  assert.equal(scrollable, "auto");

  assert.deepEqual(errors, [], "console/page errors: " + errors.join("; "));
  console.log("PAID-BATCH2 BROWSER OK widget=" + JSON.stringify(widget));
} finally {
  await browser.close();
}
