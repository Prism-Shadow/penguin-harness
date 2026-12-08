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
 * `--pages all` adds the home, tokens and docs pages. `--states` also captures the open state of
 * each page's first menu-like trigger and the keyboard focus ring.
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

let pages = (args.pages ?? "/").split(",");
if (pages.includes("components")) pages = [...pages.filter((p) => p !== "components"), ...componentSlugs()];
if (pages.includes("all")) pages = ["/", "/tokens", "/docs", "/docs/components", ...componentSlugs()];

/** Waits until every running CSS animation and transition has finished. */
async function settle(page) {
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))
  );
}

const slug = (p) => (p === "/" ? "home" : p.replace(/^\//, "").replace(/\//g, "_"));

const browser = await chromium.launch();
let count = 0;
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
            await page.goto(`${base}${p}?${q}`, { waitUntil: "networkidle" });
            await page.evaluate(() => document.fonts.ready);
            await page.waitForTimeout(250);
            await settle(page);
            const dir = path.join(repo, ".review", round, slug(p));
            fs.mkdirSync(dir, { recursive: true });
            const name = `${mode}-${lang}-${width}${worst ? "-worst" : ""}`;
            const file = path.join(dir, `${name}.png`);
            await page.screenshot({ path: file, fullPage: full });
            console.log(path.relative(repo, file));
            count++;
            if (states && !worst) {
              await page.keyboard.press("Tab");
              await page.keyboard.press("Tab");
              const focusFile = path.join(dir, `${name}-focus.png`);
              await page.screenshot({ path: focusFile });
              console.log(path.relative(repo, focusFile));
              const trigger = page
                .locator(
                  "[data-preview] [data-slot$='-trigger']:visible, [data-cards] [data-slot='select-trigger']:visible"
                )
                .first();
              if (await trigger.count()) {
                await trigger.click({ timeout: 2000 }).catch(() => {});
                await page.waitForTimeout(150);
                await settle(page);
                const openFile = path.join(dir, `${name}-open.png`);
                await page.screenshot({ path: openFile });
                console.log(path.relative(repo, openFile));
                await page.keyboard.press("Escape");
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
console.error(`${count} screenshots in .review/${round}`);
