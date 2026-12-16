/* Force English numerals/dates even on Persian/Arabic-locale devices.
   Copyright (c) A.R.J. All rights reserved. */
(function () {
  "use strict";
  document.documentElement.lang = "en";
  document.documentElement.dir = "ltr";
  var Core = window.TaskForgeCore;
  function fix(el) {
    if (!el || el.dataset.localeFixed) return;
    el.dataset.localeFixed = "1";
    el.setAttribute("lang", "en");
    el.setAttribute("dir", "ltr");
    if (el.type === "number" || el.inputMode === "decimal" || el.inputMode === "numeric") {
      el.addEventListener("input", function () {
        if (!Core) return;
        var v = Core.normalizeDigits(el.value);
        if (v !== el.value) el.value = v;
      });
    }
  }
  function scan() { document.querySelectorAll("input,textarea").forEach(fix); }
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})();
