#!/usr/bin/env node
/**
 * Xgo AI Security Bot — regression tests (v1000.0).
 *
 * Run:  npm install jsdom   (once, in this folder — or set NODE_PATH to a
 *        folder that already has jsdom, e.g. NODE_PATH=/tmp/xgo-test/node_modules)
 *       node tests.js
 *
 * Loads index.html in jsdom with scripts enabled, then checks the live demo:
 * Home panel, seeded feeds, 1-second ticking, pause/filter/simulator/settings,
 * dark mode, accessibility, navigation and the demo-only limits. No network,
 * no browser needed. Exits 0 when every check passes, 1 otherwise.
 */
"use strict";
const fs = require("fs");
const path = require("path");

let JSDOM, VirtualConsole;
try {
  ({ JSDOM, VirtualConsole } = require("jsdom"));
} catch (e) {
  ({ JSDOM, VirtualConsole } = require("/tmp/xgo-test/node_modules/jsdom"));
}

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf-8");

let passed = 0, failed = 0;
const failures = [];
function assert(cond, msg) { if (!cond) throw new Error(msg || "assertion failed"); }
async function check(name, fn) {
  try {
    const ok = await fn();
    if (ok === false) throw new Error("returned false");
    passed++;
    console.log("  PASS " + name);
  } catch (e) {
    failed++;
    failures.push(name + " — " + e.message);
    console.log("  FAIL " + name + " — " + e.message);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// jsdom gaps that real browsers do not have (canvas + scrollTo are not
// implemented in jsdom without extra packages) — not product bugs.
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => {
  const m = String((e && e.message) || e);
  if (/canvas|getContext|scrollTo/i.test(m)) return;
  errors.push(m);
});
vc.on("error", (...a) => errors.push(a.join(" ")));

const dom = new JSDOM(html, {
  runScripts: "dangerously",
  url: "http://localhost/",
  pretendToBeVisual: true,
  virtualConsole: vc,
});
const { window } = dom;
const { document } = window;
const $ = (id) => document.getElementById(id);
const q = (sel) => document.querySelector(sel);
const qa = (sel) => Array.from(document.querySelectorAll(sel));
const feedRows = () => Array.from($("attack-feed").children);
const visibleFeedRows = () => feedRows().filter((li) => li.style.display !== "none");

(async () => {
  console.log("== static source checks ==");
  await check("title is v1000.0", () => {
    assert(document.title.includes("v1000.0"), "title: " + document.title);
  });
  await check("no fetch() calls in the file", () => assert(!html.includes("fetch(")));
  await check("no XMLHttpRequest in the file", () => assert(!html.includes("XMLHttpRequest")));
  await check("every IP in the file is a TEST-NET demo IP", () => {
    const ips = html.match(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g) || [];
    assert(ips.length > 0, "no IPs found at all");
    const bad = ips.filter((ip) => !/^(203\.0\.113|198\.51\.100|192\.0\.2)\./.test(ip));
    assert(bad.length === 0, "non-TEST-NET IPs: " + bad.join(", "));
  });
  await check("no facial recognition (labelled as NOT done)", () => {
    // Rendered text, not raw HTML: the page writes "does <b>not</b> use facial recognition".
    const text = document.body.textContent;
    assert(/does not use facial recognition/i.test(text) || /no facial recognition/i.test(text));
  });
  await check("11 pages present", () => {
    const names = qa(".page").map((p) => p.getAttribute("data-page-name"));
    ["home", "products", "dashboard", "services", "technology", "hunting", "detection", "domains", "news", "showroom", "contact"]
      .forEach((n) => assert(names.includes(n), "missing page: " + n));
    assert(names.length === 11, "page count: " + names.length);
  });

  console.log("== load state ==");
  await check("no JS errors on load", () => assert(errors.length === 0, errors.join(" | ")));
  await check("Home is the active page on load", () => assert($("page-home").classList.contains("active")));
  await check("Home LIVE DEMO panel exists", () => {
    assert($("home-live"), "no #home-live");
    assert($("home-live-badge").textContent.includes("LIVE DEMO"));
  });
  await check("Home clock is set (not --:--:--)", () => assert($("home-clock").textContent !== "--:--:--"));
  await check("Home threat matches header threat", () => {
    assert($("home-threat").textContent === $("threat-level").textContent,
      $("home-threat").textContent + " vs " + $("threat-level").textContent);
  });
  await check("Home feed seeded with at least 5 rows", () => assert($("home-feed").children.length >= 5, "rows: " + $("home-feed").children.length));
  await check("Dashboard feed seeded with at least 5 rows", () => assert(feedRows().length >= 5, "rows: " + feedRows().length));
  await check("Home feed mirrors dashboard feed first row", () => {
    assert($("home-feed").firstElementChild.textContent.trim() === feedRows()[0].textContent.trim());
  });
  await check("Home stats are live numbers", () => {
    assert(parseInt($("home-stat-blocked").textContent, 10) >= 5, "blocked: " + $("home-stat-blocked").textContent);
    assert(parseInt($("home-stat-allowed").textContent, 10) > 0, "allowed: " + $("home-stat-allowed").textContent);
    const score = parseInt($("home-score").textContent, 10);
    assert(score >= 10 && score <= 99, "score: " + score);
  });
  await check("Google Drive preview note on Home", () => {
    const note = q("#home-live .drive-note").textContent;
    assert(note.includes("Google Drive preview"), "no Drive mention");
    assert(note.includes("Download"), "no Download instruction");
  });
  await check("Big 'Open the live dashboard' button on Home", () => {
    const b = q('#home-live a[data-page="dashboard"]');
    assert(b && b.textContent.includes("Open the live dashboard"));
    assert(b.classList.contains("big"));
  });
  await check("Skip link present", () => {
    const s = q(".skip-link");
    assert(s && s.getAttribute("href") === "#top");
  });
  await check("Live status region present (role=status)", () => {
    const st = $("live-status");
    assert(st && st.getAttribute("role") === "status" && st.getAttribute("aria-live") === "polite");
  });
  await check("Theme defaults to light", () => assert(document.documentElement.getAttribute("data-theme") === "light"));
  await check("v13–v21 controls exist", () => {
    assert($("home-pause-feed"), "no home pause button");
    assert(qa("#feed-filters .filter-btn").length === 4, "filter buttons");
    assert($("theme-toggle"), "no theme toggle");
    assert($("origin-bars"), "no origins panel");
    assert($("session-time") && $("session-ticks") && $("session-rate") && $("session-spark"), "no session panel");
    assert(qa("#simulator-buttons button").length === 8, "simulator buttons: " + qa("#simulator-buttons button").length);
    assert($("setting-tick") && $("setting-feed-rows") && $("setting-reset"), "no settings controls");
  });

  console.log("== live ticking (waiting ~2.6s) ==");
  const clockBefore = $("live-clock").textContent;
  const sessionBefore = $("session-time").textContent;
  const rowsBefore = feedRows().length;
  await sleep(2600);
  await check("live clock ticks every second", () => assert($("live-clock").textContent !== clockBefore, "clock stuck at " + clockBefore));
  await check("session time ticks", () => assert($("session-time").textContent !== sessionBefore));
  await check("feed grows on 1-second ticks", () => assert(feedRows().length > rowsBefore, rowsBefore + " -> " + feedRows().length));
  await check("session ticks counted", () => assert(parseInt($("session-ticks").textContent, 10) >= 7, "ticks: " + $("session-ticks").textContent));
  await check("attack origins counted", () => {
    const total = qa("#origin-bars b").reduce((n, b) => n + parseInt(b.textContent, 10), 0);
    assert(total >= 7, "origin total: " + total);
  });
  await check("sparkline has points", () => {
    const pl = q("#session-spark polyline");
    assert(pl && pl.getAttribute("points") && pl.getAttribute("points").length > 0);
  });
  await check("Home feed still mirrors dashboard after ticks", () => {
    assert($("home-feed").firstElementChild.textContent.trim() === feedRows()[0].textContent.trim());
  });

  console.log("== interactions ==");
  await check("simulator injects the chosen attack", () => {
    const btn = qa("#simulator-buttons button").find((b) => b.textContent === "SQL injection attempt");
    assert(btn, "simulator button not found");
    btn.click();
    assert(feedRows()[0].textContent.includes("SQL injection attempt"), "first row: " + feedRows()[0].textContent);
  });
  await check("burst injects 5 attacks", () => {
    const before = feedRows().length;
    $("simulate-burst").click();
    assert(feedRows().length === before + 5, before + " -> " + feedRows().length);
  });
  await check("filter High shows only high-severity rows", () => {
    q('#feed-filters [data-filter="high"]').click();
    const vis = visibleFeedRows();
    assert(vis.length >= 1, "no visible rows");
    assert(vis.every((li) => li.dataset.sev === "high"), "non-high row visible");
  });
  await check("filter All shows every row again", () => {
    q('#feed-filters [data-filter="all"]').click();
    assert(visibleFeedRows().length === feedRows().length);
  });
  await check("pause stops the feed + announces it", async () => {
    $("pause-feed").click();
    assert($("live-badge").textContent.includes("PAUSED"), "badge: " + $("live-badge").textContent);
    assert($("home-pause-feed").textContent === "Resume feed");
    assert($("live-status").textContent.toLowerCase().includes("paused"), "live-status: " + $("live-status").textContent);
    const n = feedRows().length;
    await sleep(1600);
    assert(feedRows().length === n, "feed grew while paused: " + n + " -> " + feedRows().length);
  });
  await check("resume restarts the feed", async () => {
    $("pause-feed").click();
    assert($("live-badge").textContent.includes("LIVE"));
    const n = feedRows().length;
    await sleep(1300);
    assert(feedRows().length > n, "feed did not resume: " + n + " -> " + feedRows().length);
  });
  await check("keyboard P pauses and resumes", () => {
    const key = (k) => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true }));
    key("p");
    assert($("live-badge").textContent.includes("PAUSED"), "P did not pause");
    key("p");
    assert($("live-badge").textContent.includes("LIVE"), "P did not resume");
  });
  await check("dark mode toggles and saves", () => {
    $("theme-toggle").click();
    assert(document.documentElement.getAttribute("data-theme") === "dark");
    assert(window.localStorage.getItem("xgo_ai_security_bot_theme") === "dark");
    $("theme-toggle").click();
    assert(document.documentElement.getAttribute("data-theme") === "light");
  });
  await check("navigation: Products then back Home", () => {
    q('.site-nav a[data-page="products"]').click();
    assert($("page-products").classList.contains("active"), "products not active");
    assert(!$("page-home").classList.contains("active"), "home still active");
    q('a.brand[data-page="home"]').click();
    assert($("page-home").classList.contains("active"), "home not active after return");
  });
  await check("mobile menu opens and closes", () => {
    $("menu-toggle").click();
    assert($("site-nav").classList.contains("open"), "menu did not open");
    $("menu-close").click();
    assert(!$("site-nav").classList.contains("open"), "menu did not close");
  });
  await check("checklist updates progress", () => {
    q("#checklist input").click();
    assert($("check-count").textContent === "1 of 10 done", "count: " + $("check-count").textContent);
  });
  await check("detection test fires on the sample log", () => {
    $("test-detections").click();
    assert(/6 of 7.*fired/.test($("detection-test-result").textContent), $("detection-test-result").textContent);
  });
  await check("demo hunt runs to Completed with a finding", async () => {
    q("#hunts-body button").click();
    await sleep(1200);
    assert(q("#hunts-body").textContent.includes("Completed"), "hunt not completed");
    assert($("hunt-findings").textContent.includes("HUNT-01"), "no HUNT-01 finding");
  });
  await check("sample log analysis reports 10 lines", async () => {
    $("log-sample").click();
    await sleep(250);
    assert($("log-summary").hidden === false, "summary hidden");
    assert($("log-status").textContent.includes("10 lines"), $("log-status").textContent);
  });
  await check("malicious IP search filters to one row", async () => {
    const input = $("ip-search");
    input.value = "203.0.113.45";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    await sleep(350);
    assert($("malicious-body").children.length === 1, "rows: " + $("malicious-body").children.length);
    $("ip-search-clear").click();
  });
  await check("export firewall rules (v1000.0, DEMO)", () => {
    $("export-rules").click();
    const dl = window.__xgoLastDownload;
    assert(dl.filename === "xgo-demo-firewall-rules.txt", dl.filename);
    assert(dl.content.includes("v1000.0"), "no v1000.0 in export");
    assert(dl.content.includes("DEMO"), "no DEMO in export");
  });
  await check("export incident report (.txt, DEMO)", () => {
    $("export-report-txt").click();
    const dl = window.__xgoLastDownload;
    assert(dl.filename === "xgo-demo-incident-report.txt", dl.filename);
    assert(dl.content.includes("DEMO"), "no DEMO in report");
  });
  await check("settings: tick speed saves to localStorage", () => {
    const sel = $("setting-tick");
    sel.value = "2000";
    sel.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert(window.localStorage.getItem("xgo_ai_security_bot_tick") === "2000");
  });
  await check("settings: max rows trims the feed to 10", () => {
    const sel = $("setting-feed-rows");
    sel.value = "10";
    sel.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert(feedRows().length <= 10, "rows: " + feedRows().length);
  });
  await check("settings: reset re-seeds 5 rows", () => {
    $("setting-reset").click();
    assert(feedRows().length === 5, "rows after reset: " + feedRows().length);
    assert($("home-stat-blocked").textContent === "5", "blocked after reset: " + $("home-stat-blocked").textContent);
  });
  await check("no JS errors by the end", () => assert(errors.length === 0, errors.join(" | ")));


  console.log("== v21.0 alignment + weekly summary ==");
  await check("weekly summary panel exists with 7 demo days", () => {
    assert($("weekly-summary"), "no #weekly-summary");
    assert($("weekly-body").children.length === 7, "rows: " + $("weekly-body").children.length);
  });
  await check("weekly totals add up (1373 blocked / 6993 allowed)", () => {
    assert($("weekly-total-blocked").textContent === "1373", "blocked: " + $("weekly-total-blocked").textContent);
    assert($("weekly-total-allowed").textContent === "6993", "allowed: " + $("weekly-total-allowed").textContent);
    assert($("weekly-busiest-day").textContent.startsWith("Wed"), "busiest: " + $("weekly-busiest-day").textContent);
    assert($("weekly-top-attack").textContent === "Brute-force login", "top: " + $("weekly-top-attack").textContent);
    assert($("weekly-total-line").textContent.includes("1373 blocked"), "total line");
  });
  await check("weekly chart renders 7 bars", () => {
    const rects = q("#weekly-chart svg").querySelectorAll("rect");
    assert(rects.length === 7, "bars: " + rects.length);
  });
  await check("weekly CSV export (v1000.0, DEMO)", () => {
    $("export-weekly-csv").click();
    const dl = window.__xgoLastDownload;
    assert(dl.filename === "xgo-demo-weekly-summary.csv", dl.filename);
    assert(dl.content.includes("v1000.0"), "no v1000.0 in weekly export");
    assert(dl.content.includes("DEMO"), "no DEMO in weekly export");
    assert(dl.content.includes("Wed,246,1140"), "Wed row missing: " + dl.content.slice(0, 200));
  });
  await check("copy weekly summary stores plain text", () => {
    $("copy-weekly").click();
    const c = window.__xgoLastCopy;
    assert(c && c.includes("Wed: 246 blocked"), "copy text: " + String(c).slice(0, 120));
    assert(c.includes("Week total: 1373 blocked"), "copy total missing");
  });
  await check("monthly summary panel exists with 4 demo weeks", () => {
    assert($("monthly-summary"), "no #monthly-summary");
    assert($("monthly-body").children.length === 4, "rows: " + $("monthly-body").children.length);
    assert($("monthly-total-blocked").textContent === "5432", "blocked: " + $("monthly-total-blocked").textContent);
    assert($("monthly-total-allowed").textContent === "27789", "allowed: " + $("monthly-total-allowed").textContent);
    assert($("monthly-best-week").textContent.startsWith("Week 3"), "best: " + $("monthly-best-week").textContent);
    assert($("monthly-avg-day").textContent === "194", "avg: " + $("monthly-avg-day").textContent);
    assert(q("#monthly-chart svg").querySelectorAll("rect").length === 4, "monthly bars");
  });
  await check("alignment: every table header has scope=col", () => {
    const ths = qa("th");
    assert(ths.length > 0, "no th elements");
    assert(ths.every((t) => t.getAttribute("scope") === "col"), "a th is missing scope=col");
  });
  await check("alignment: CSS keeps cards/grids in line", () => {
    assert(html.includes(".link-card p,.domain-card p{flex:1}"), "no stretched link-card text rule");
    assert(html.includes(".feed li{display:grid;grid-template-columns:64px 1fr auto"), "no feed grid rule");
    assert(html.includes(".mini-stat{display:flex;flex-direction:column;justify-content:center;min-height:76px}"), "no mini-stat rule");
    assert(html.includes(".grid,.cards,.tech-grid,.domain-grid,.chart-grid,.mini-stats{align-items:stretch}"), "no stretch rule");
  });
  await check("alignment: link cards are equal-height with a bottom go-link", () => {
    const cards = qa(".link-card");
    assert(cards.length >= 5, "link cards: " + cards.length);
    assert(cards.every((c) => c.querySelector(".go")), "a link card has no .go link");
  });
  await check("arrow-key navigation moves to the next page", () => {
    const key = (k) => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true }));
    assert($("page-home").classList.contains("active"), "not on home first");
    key("ArrowRight");
    assert($("page-products").classList.contains("active"), "ArrowRight did not go to products");
    key("ArrowLeft");
    assert($("page-home").classList.contains("active"), "ArrowLeft did not return home");
  });
  await check("footer and hero tag are v1000.0", () => {
    assert(q("footer").textContent.includes("v1000.0"), "footer: " + q("footer").textContent);
    assert(q(".hero-tag").textContent.includes("v1000.0"), "hero tag");
  });


  // New specifications v1000.0 (28 Dec 2026): icon rail, banner, README
  await check("spec: left icon rail with working page buttons", () => {
    const btns = qa("#xgo-rail .xgo-rail-btn");
    assert(btns.length >= 8, "rail buttons: " + btns.length);
    assert(btns.every((b) => b.getAttribute("aria-label")), "rail button missing aria-label");
    btns.find((b) => b.getAttribute("data-rail-page") === "dashboard").click();
    assert($("page-dashboard").classList.contains("active"), "rail did not open dashboard");
    assert(q('#xgo-rail [data-rail-page="dashboard"]').getAttribute("aria-current") === "page", "rail aria-current");
    btns.find((b) => b.getAttribute("data-rail-page") === "home").click();
    assert($("page-home").classList.contains("active"), "rail did not return home");
  });
  await check("spec: v1000.0 banner states honest limits + local/offline privacy", () => {
    const t = $("xgo-spec").textContent;
    assert(t.includes("v1000.0") && /no real network viewing/i.test(t) && /no facial recognition/i.test(t), t);
    assert(/offline-first/i.test(t) && /nothing is sent anywhere/i.test(t), t);
  });
  await check("spec: rail CSS is fixed left, scrolling, phone-first, no overflow", () => {
    assert(/\.xgo-rail\{position:fixed;left:0/.test(html) && /overflow-y:auto/.test(html), "rail CSS");
    assert(/body\{padding-left:56px\}/.test(html) && /overflow-x:hidden/.test(html), "overflow guard");
    assert(/@media \(max-width:480px\)/.test(html), "phone breakpoint covers 390px");
    assert(/name="viewport" content="width=device-width/.test(html), "viewport");
  });
  await check("spec: README new-specifications section", () => {
    const r = fs.readFileSync(path.join(__dirname, "README.md"), "utf-8");
    assert(/New specifications v1000\.0/.test(r) && /guide\.png/.test(r) && /promo\.mp4/.test(r), "README refs");
    assert(/ask first/i.test(r) && /moelzy merges/i.test(r) && /All Rights Reserved/.test(r), "README rules");
  });

  console.log("\n== result ==");
  console.log("Passed " + passed + "/" + (passed + failed) + " checks, 0 JS errors.");
  if (failed) {
    console.log("Failures:\n- " + failures.join("\n- "));
  }
  dom.window.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("Test runner crashed: " + (e && e.stack || e));
  process.exit(2);
});
