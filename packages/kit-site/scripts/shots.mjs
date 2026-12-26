#!/usr/bin/env node
/**
 * Screenshots kit-site pages in real Chromium for the review loop (docs/ui-rewrite/review-loop.md).
 *
 *   node packages/kit-site/scripts/shots.mjs --round r1 [--pages /,/docs/components/button]
 *        [--modes light,dark] [--langs zh,en] [--widths 1440,390] [--worst both|off|on]
 *        [--full] [--base http://localhost:7390] [--states]
 *
 * Writes PNGs to .review/<round>/<page-slug>/<mode>-<lang>-<width>[-worst][-<state>].png at the repo
 * root and prints one line per file. `--pages components` expands to every component page;
 * `--pages all` adds the home, Design and docs pages; `--pages design` is the Design section; `--pages stress` expands to the stress index and
 * every stress page (src/stress, CJK and worst-case data for each component family); `home` is an alias of `/`. `--states` also
 * captures, for the page's first demo (or the home card wall), the keyboard focus ring on its first
 * enabled focusable control (`-focus`) and its first trigger that is not already active opened
 * (`-open`; tooltips are hovered, context menus right-clicked, a tab list switches to its next tab;
 * with no trigger, a combobox input is opened with ArrowDown and a toggle is pressed).
 * Demos previewed in an iframe (sidebar-*) are driven inside the frame.
 * The site must be running (pnpm --filter @prismshadow/penguin-kit-site dev).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? "1" : all[i + 1]]);
    return acc;
  }, [])
);

const base = args.base ?? "http://localhost:7390";
const round = args.round ?? "adhoc";
const modes = (args.modes ?? "light,dark").split(",");
const langs = (args.langs ?? "zh,en").split(",");
const widths = (args.widths ?? "1440,390").split(",").map(Number);
const worstModes = { both: [false, true], on: [true], off: [false] }[args.worst ?? "both"];
const full = args.full === "1";
const states = args.states === "1";

function componentSlugs() {
  return fs
    .readdirSync(path.join(here, "../src/content/components"))
    .filter((f) => f.endsWith(".mdx"))
    .map((f) => `/docs/components/${f.replace(/\.mdx$/, "")}`)
    .sort();
}

/** The Design section's pages (src/site/design-pages.ts), read without importing TS. */
function designSlugs() {
  const src = fs.readFileSync(path.join(here, "../src/site/design-pages.ts"), "utf8");
  const slugs = [...src.matchAll(/^\s+(?:\{ \.\.\.)?page\("([^"]+)"/gm)].map((m) => m[1]);
  return slugs.map((s) => (s === "index" ? "/design" : `/design/${s}`));
}

function stressSlugs() {
  return [
    "/stress",
    ...fs
      .readdirSync(path.join(here, "../src/stress"))
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => `/stress/${f.replace(/\.tsx$/, "")}`)
      .sort(),
  ];
}

let pages = (args.pages ?? "/").split(",").map((p) => (p === "home" ? "/" : p));
if (pages.includes("components")) pages = [...pages.filter((p) => p !== "components"), ...componentSlugs()];
if (pages.includes("stress")) pages = [...pages.filter((p) => p !== "stress"), ...stressSlugs()];
if (pages.includes("design")) pages = [...pages.filter((p) => p !== "design"), ...designSlugs()];
if (pages.includes("all")) pages = ["/", ...designSlugs(), "/blocks", "/charts", "/docs", "/docs/components", ...componentSlugs()];

/** Waits until every finite CSS animation and transition has finished (spinners loop forever). */
async function settle(page) {
  // HtmlPreview frames and Video posters paint after the page is "ready": wait for them, or the
  // shot shows a blank frame or a black video that the live page does not.
  await settleMedia(page).catch(() => {});
  // Stress pages hold open popups in iframes: let those finish opening too.
  for (const frame of page.frames().slice(1)) await settleFrame(frame).catch(() => {});
  // A dev-server reload mid-settle destroys the context; the blank-page check below recovers.
  await settleFrame(page).catch(() => {});
}

/** Loads every iframe (lazy ones too, for full-page shots) and every video's first frame or poster. */
async function settleMedia(page) {
  // A streaming HtmlPreview mounts its frame only when the page has arrived: wait for that first.
  await page.waitForFunction(() => !document.querySelector("[data-streaming]"), null, { timeout: 10000 }).catch(() => {});
  const frames = [page, ...page.frames().slice(1)];
  for (const f of frames)
    await f
      .evaluate(() => {
        for (const el of document.querySelectorAll("iframe[loading=lazy]")) el.setAttribute("loading", "eager");
      })
      .catch(() => {});
  await Promise.all(page.frames().slice(1).map((f) => f.waitForLoadState("load", { timeout: 5000 }).catch(() => {})));
  for (const f of frames)
    await f
      .evaluate(() =>
        Promise.race([
          Promise.all(
            [...document.querySelectorAll("video")].flatMap((v) => [
              v.readyState >= 2 || !v.currentSrc
                ? null
                : new Promise((r) => {
                    v.addEventListener("loadeddata", r, { once: true })
                    v.addEventListener("error", r, { once: true })
                  }),
              v.poster ? Object.assign(new Image(), { src: v.poster }).decode().catch(() => {}) : null,
            ])
          ),
          new Promise((r) => setTimeout(r, 5000)),
        ])
      )
      .catch(() => {});
}

async function settleFrame(page) {
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => {}))
      ),
      new Promise((r) => setTimeout(r, 3000)),
    ])
  );
}

const FOCUSABLE =
  "a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1']):not([disabled]):not([data-disabled])";
/** Trigger kinds in order of preference: a popup beats a tab or a disclosure already shown. */
const TRIGGERS = [
  "select-trigger",
  "dropdown-menu-trigger",
  "combobox-trigger",
  "popover-trigger",
  "menubar-trigger",
  "dialog-trigger",
  "sheet-trigger",
  "drawer-trigger",
  "hover-card-trigger",
  "tooltip-trigger",
  "context-menu-trigger",
  "-trigger",
];
/** A trigger that is already active or open (the selected tab, an open disclosure) shows nothing new. */
const NOT_ACTIVE = ":not([data-active]):not([data-open]):not([data-panel-open]):not([aria-selected=true]):not([aria-expanded=true])";
const POPUP =
  "[data-slot$='-content']:visible, [role=dialog]:visible, [role=menu]:visible, [role=listbox]:visible";

/** Waits for the routed page and its demos to render: `networkidle` can hang on a dev server. */
async function ready(page) {
  await page.waitForSelector("[data-page], [data-cards], [data-view] > *, [data-view-block] > *", { timeout: 15000 });
  await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll(".kit-preview-stage")].every(
          (s) => s.querySelector("iframe") || s.childElementCount > 0
        ),
      null,
      { timeout: 10000 }
    )
    .catch(() => {});
  for (const frame of page.frames().slice(1)) {
    await frame.waitForSelector("[data-view] > *", { timeout: 10000 }).catch(() => {});
    await frame.evaluate(() => document.fonts.ready).catch(() => {});
  }
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Where the states are captured: the first demo's stage, the home card wall, or the first block
 * demo's iframe. Returns a Playwright frame (the page's main frame or the iframe) plus a root selector.
 */
async function stateScope(page) {
  const first = page.locator(".kit-preview-stage, [data-cards]").first();
  if (!(await first.count())) return null;
  const iframe = first.locator("iframe");
  if (await iframe.count()) {
    const frame = await (await iframe.elementHandle()).contentFrame();
    return frame ? { frame, root: "[data-view]", box: first } : null;
  }
  const root = (await first.getAttribute("data-cards")) !== null ? "[data-cards]" : ".kit-preview-stage >> nth=0";
  return { frame: page.mainFrame(), root, box: first };
}

const slug = (p) => (p === "/" ? "home" : p.replace(/^\//, "").replace(/\//g, "_"));

const browser = await chromium.launch();
let count = 0;
let failed = 0;
try {
  for (const width of widths) {
    const context = await browser.newContext({
      viewport: { width, height: width < 600 ? 844 : 900 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    for (const p of pages) {
      for (const mode of modes) {
        for (const lang of langs) {
          for (const worst of worstModes) {
            const q = new URLSearchParams({ mode, lang, ...(worst ? { worst: "1" } : {}) });
            // Other agents editing the kit make Vite reload the page mid-shot: retry once.
            let loaded = false;
            for (let attempt = 0; attempt < 3 && !loaded; attempt++) {
              try {
                await page.goto(`${base}${p}?${q}`, { waitUntil: "load" });
                await ready(page);
                loaded = true;
              } catch {
                await page.waitForTimeout(1000);
              }
            }
            // One page that never renders must not end a run of hundreds of shots: report it and move on.
            if (!loaded) {
              console.error(`SKIPPED ${p}?${q}: page did not render after 3 attempts`);
              failed++;
              continue;
            }
            await page.waitForTimeout(250);
            await settle(page);
            // A reload between ready() and the shot leaves a blank page: wait for it to render again.
            if (!(await page.locator("[data-page], [data-cards], [data-view] > *, [data-view-block] > *").count())) {
              await ready(page);
              await page.waitForTimeout(250);
              await settle(page);
            }
            const dir = path.join(repo, ".review", round, slug(p));
            fs.mkdirSync(dir, { recursive: true });
            const name = `${mode}-${lang}-${width}${worst ? "-worst" : ""}`;
            const file = path.join(dir, `${name}.png`);
            if (full && (await page.locator("iframe").count())) {
              // Chromium's fullPage capture leaves a sandboxed (out-of-process) frame below the first
              // screen blank, an HtmlPreview's included: grow the viewport to the page instead.
              const viewport = page.viewportSize();
              const height = await page.evaluate(() => document.documentElement.scrollHeight);
              await page.setViewportSize({ width: viewport.width, height: Math.min(height, 16000) });
              await page.waitForTimeout(400);
              await page.screenshot({ path: file });
              await page.setViewportSize(viewport);
            } else await page.screenshot({ path: file, fullPage: full });
            console.log(path.relative(repo, file));
            count++;
            if (states && !worst) {
              const scope = await stateScope(page);
              if (scope) {
                const { frame, root, box } = scope;
                await box.scrollIntoViewIfNeeded();
                // Focus: put focus on the demo's first control, then step out and back in with the
                // keyboard so the browser applies :focus-visible.
                const focusable = frame.locator(`${root} >> ${FOCUSABLE}`).first();
                if (await focusable.count()) {
                  await focusable.focus();
                  await page.keyboard.press("Shift+Tab");
                  await page.keyboard.press("Tab");
                  await page.waitForTimeout(150);
                  await settle(page);
                  const focusFile = path.join(dir, `${name}-focus.png`);
                  await page.screenshot({ path: focusFile });
                  console.log(path.relative(repo, focusFile));
                  count++;
                  await frame.evaluate(() => document.activeElement?.blur());
                }
                // Open: the demo's first trigger, never the site's own Preview/Code tabs.
                let trigger = null;
                for (const kind of TRIGGERS) {
                  const t = frame.locator(`${root} >> [data-slot$='${kind}']${NOT_ACTIVE}:visible`).first();
                  if (await t.count()) {
                    trigger = t;
                    break;
                  }
                }
                // A combobox opens from its input (its trigger button is an input-group button), and
                // a toggle has no popup: its "open" state is pressed.
                let fallback = null;
                if (!trigger) {
                  const input = frame.locator(`${root} >> input[role=combobox]:visible`).first();
                  const toggle = frame.locator(`${root} >> [data-slot=toggle]:not([data-pressed]):visible, [data-slot=toggle-group-item]:not([data-pressed]):visible`).first();
                  if (await input.count()) fallback = { kind: "combobox", el: input };
                  else if (await toggle.count()) fallback = { kind: "toggle", el: toggle };
                }
                if (trigger || fallback) {
                  const slot = trigger ? await trigger.getAttribute("data-slot") : fallback.kind;
                  // Wait for this trigger's own popup: the generic POPUP list also matches content
                  // already on the page (card-content, tabs-content), which would not wait at all.
                  // A popup the focus shot opened (a hover card opens on focus) must finish closing
                  // first, or the wait below sees it on its way out.
                  const own = slot.endsWith("-trigger") ? `[data-slot=${slot.replace(/-trigger$/, "-content")}]:visible` : null;
                  if (own) await frame.locator(own).first().waitFor({ state: "hidden", timeout: 1500 }).catch(() => {});
                  if (slot === "tooltip-trigger" || slot === "hover-card-trigger") await trigger.hover();
                  else if (slot === "context-menu-trigger")
                    await trigger.click({ button: "right", timeout: 2000 }).catch(() => {});
                  else if (slot === "combobox") {
                    await fallback.el.click({ timeout: 2000 }).catch(() => {});
                    await page.keyboard.press("ArrowDown");
                  } else if (slot === "toggle") await fallback.el.click({ timeout: 2000 }).catch(() => {});
                  else await trigger.click({ timeout: 2000 }).catch(() => {});
                  if (own) await frame.locator(own).first().waitFor({ timeout: 2500 }).catch(() => {});
                  else if (slot !== "toggle") await frame.locator(POPUP).first().waitFor({ timeout: 2000 }).catch(() => {});
                  await page.waitForTimeout(100);
                  await settle(page);
                  const openFile = path.join(dir, `${name}-open.png`);
                  await page.screenshot({ path: openFile });
                  console.log(path.relative(repo, openFile));
                  count++;
                  await page.keyboard.press("Escape");
                  await page.mouse.move(0, 0);
                }
              }
            }
          }
        }
      }
    }
    if (errors.length) console.error(`page errors at ${width}px:\n  ${[...new Set(errors)].join("\n  ")}`);
    await context.close();
  }
} finally {
  await browser.close();
}
console.error(`${count} screenshots in .review/${round}${failed ? `, ${failed} page loads skipped` : ""}`);
if (failed) process.exitCode = 1;
