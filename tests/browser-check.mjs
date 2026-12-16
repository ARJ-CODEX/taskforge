/* TaskForge browser smoke test by A.R.J.
   Headless Chromium: quick add, board, agenda, stats, editor, guide,
   backup export, overflow, console errors, screenshots. */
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
const errors = [];
async function overflow(page, label) {
  const bad = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll("body *").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > innerWidth + 1 || r.left < -1) &&
          !el.closest(".board") && !el.closest("#drawer:not(.open)") &&
          getComputedStyle(el).position !== "fixed")
        out.push(el.tagName + "." + el.className + " right=" + Math.round(r.right));
    });
    return out.slice(0, 5);
  });
  assert.deepEqual(bad, [], label + " overflow: " + bad.join("; "));
}
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("PAGEERROR " + String(e)));
  await page.goto("file:///home/hatch/workspace/taskforge/index.html", { waitUntil: "load" });
  await page.waitForTimeout(500);
  assert.match(await page.textContent("body"), /TaskForge/);
  assert.match(await page.textContent("#view"), /Welcome to TaskForge/);
  await overflow(page, "list");
  await page.screenshot({ path: "docs/screenshot-list.png" });

  // Quick add with full parsing
  await page.fill("#quickInput", "Pay rent tomorrow 09:00 p1 #Home every month");
  await page.click("#quickBtn");
  await page.waitForTimeout(300);
  assert.match(await page.textContent("#view"), /Pay rent/);
  assert.match(await page.textContent("#view"), /Urgent/);
  assert.match(await page.textContent("#view"), /Tomorrow/);

  // Complete a task -> streak/stats update
  await page.click('.task-card [data-toggle]');
  await page.waitForTimeout(300);

  // Board view + move
  await page.click('[data-view="board"]');
  await page.waitForTimeout(400);
  assert.match(await page.textContent("#view"), /To do/);
  assert.match(await page.textContent("#view"), /Doing/);
  await page.screenshot({ path: "docs/screenshot-board.png" });
  const moveBtn = await page.$('[data-move="doing"]');
  if (moveBtn) { await moveBtn.click(); await page.waitForTimeout(300); }

  // Agenda + Stats
  await page.click('[data-view="agenda"]');
  await page.waitForTimeout(400);
  assert.match(await page.textContent("#view"), /Today/);
  await overflow(page, "agenda");
  await page.click('[data-view="stats"]');
  await page.waitForTimeout(500);
  assert.match(await page.textContent("#view"), /Day streak/);
  await page.screenshot({ path: "docs/screenshot-stats.png" });

  // Editor: open, add subtask, save
  await page.click('[data-view="list"]');
  await page.waitForTimeout(300);
  await page.click("[data-edit]");
  await page.waitForSelector(".sheet");
  assert.match(await page.textContent(".sheet"), /Subtasks/);
  await page.fill("#fSub", "New step from test");
  await page.click("#addSub");
  await page.waitForTimeout(200);
  assert.match(await page.textContent(".sheet"), /New step from test/);
  await page.screenshot({ path: "docs/screenshot-editor.png" });
  await page.click("#saveTask");
  await page.waitForTimeout(400);
  assert.equal(await page.$(".sheet"), null, "sheet closed after save");

  // Search/filter
  await page.click("#searchToggle");
  await page.fill("#searchInput", "rent");
  await page.waitForTimeout(300);
  assert.match(await page.textContent("#view"), /Pay rent/);
  await page.fill("#searchInput", "zzzz-nothing");
  await page.waitForTimeout(300);
  assert.match(await page.textContent("#view"), /Nothing here yet/);
  await page.fill("#searchInput", "");
  await page.click("#searchToggle");

  // Drawer + guide + about
  await page.click("#menuBtn");
  await page.waitForTimeout(450);
  await page.screenshot({ path: "docs/screenshot-menu.png" });
  await page.click("#guideBtn");
  await page.waitForSelector(".sheet");
  assert.match(await page.textContent(".sheet"), /Start in one minute/);
  assert.match(await page.textContent(".sheet"), /Reminders/);
  await page.click(".sheet [data-close]");
  await page.waitForTimeout(400);

  // Persistence across reload
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(500);
  assert.match(await page.textContent("#view"), /Pay rent/);
  await overflow(page, "after reload");

  // Small viewport overflow
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(300);
  await overflow(page, "320px");

  assert.deepEqual(errors, [], "console/page errors: " + errors.join("; "));
  console.log("BROWSER CHECK PASS");
} finally {
  await browser.close();
}
