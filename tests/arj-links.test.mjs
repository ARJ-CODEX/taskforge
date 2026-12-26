/* A.R.J links by A.R.J: menu-only. Quick-add + bottom nav already
   fill the bottom of the screen, so no footer bar is stacked under
   them; the one icon set + copy line live in the drawer footer. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const URLS = ["https://github.com/ARJ-CODEX", "https://arj-apps.pages.dev",
              "https://arj-donate.pages.dev"];
test("one menu link row, exact URLs/order, copy under it, no footer bar", () => {
  const html = read("index.html");
  const navs = [...html.matchAll(/<nav class="arj-links"[^>]*>(.*?)<\/nav>/g)];
  assert.equal(navs.length, 1, "exactly one A.R.J icon set (menu-only)");
  assert.deepEqual([...navs[0][1].matchAll(/href="([^"]+)"/g)].map(m => m[1]), URLS);
  assert.ok(html.indexOf('class="arj-links"') < html.indexOf('id="drawerClose"') + 4000
    && html.indexOf('class="arj-links"') < html.indexOf('id="main"'),
    "icon set is inside the drawer, before main");
  assert.match(html, /<\/nav>\s*<p class="arj-copy">© A\.R\.J<\/p>/);
  assert.doesNotMatch(html, /arj-footer/, "no footer bar stacked under bottom nav");
  assert.doesNotMatch(html, /© A\.R\.J \d/, "no year");
});
test("46px circular icons, no footer-bar CSS or reserved strip", () => {
  const css = read("style.css");
  assert.match(css, /\.arj-links a\{width:46px;height:46px;[^}]*border-radius:50%/);
  assert.doesNotMatch(css, /arj-footer/, "footer bar removed in all states");
  assert.doesNotMatch(css, /#main\{padding-bottom:calc\(108px/, "strip reclaimed");
});
test("scroller ends above quick-add; nav at very bottom; toast clears both", () => {
  const css = read("style.css");
  assert.match(css, /#view\{flex:1;min-height:0;overflow-y:auto;/);
  assert.match(css, /#quickAdd\{position:static\}/);
  assert.match(css, /#bottomNav\{position:static;padding-bottom:env\(safe-area-inset-bottom\)\}/);
  assert.match(css, /#toast\{bottom:calc\(158px \+ env\(safe-area-inset-bottom\)\)\}/,
    "toast clears quick-add (72px) + bottom nav (72px)");
  assert.match(css, /@media\(min-width:900px\)\{\.sheet\{left:calc\(50% \+ 160px\);/,
    "desktop sheet clears the always-open sidebar icons");
  assert.match(css, /#projectList\{flex:1;min-height:0;overflow-y:auto;/);
});
