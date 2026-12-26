#!/usr/bin/env node
/**
 * Captures the Gallery's still images: every surface of the app (packages/ui-gallery/src/app/
 * surfaces.ts), framed against the in-browser demo API, in light and dark, English and Chinese,
 * at the desktop window (1440 × 900) and the phone (390 × 844), as WebP under
 * public/gallery/<set>/<view>/<mode>-<lang>/<surface>.webp. The Gallery compares the two sets:
 * `before` (the original UI, captured once at the P4 baseline) and `after` (the rewritten app,
 * refreshed by rerunning this script). An `after` run also writes the index's thumbnails,
 * public/gallery/thumbs/<mode>-<lang>/<surface>.webp, from its desktop shots. Each run records
 * what it captured in src/site/gallery-captures.json (the commit, the sizes, the date), which
 * the Gallery pages read.
 *
 *   node packages/kit-site/scripts/capture-gallery.mjs --set before --ref b4fde291a
 *   node packages/kit-site/scripts/capture-gallery.mjs --set after --ref HEAD
 *   node packages/kit-site/scripts/capture-gallery.mjs --set after --base http://localhost:7372/app.html
 *
 * Where the app comes from, one of:
 *   --ref <git ref>   check the ref out in a temporary detached worktree, install it (offline
 *                     first), build the gallery (and what it needs), serve the build on --port,
 *                     capture, then stop the server and remove the worktree
 *   --base <url>      an already-served framed document: a gallery build under `vite preview`
 *                     (http://localhost:7372/app.html) or the kit site's (http://localhost:7391/app/)
 *
 * Options (comma lists):
 *   --set       before | after                    (required)
 *   --surfaces  surface ids, or all               (default all)
 *   --modes     light,dark                        (default both)
 *   --langs     en,zh                             (default both)
 *   --views     desktop,phone                     (default both)
 *   --quality   WebP quality, 0–100               (default 74)
 *   --port      the --ref server's port           (default 7430)
 *   --commit    with --base, the commit the served app was built from (default: this checkout's HEAD)
 *   --settle    ms the page must have stood still before its picture (default 1500)
 *
 * Every shot is taken at one moment and in one timezone (`CAPTURE_CLOCK`). The pictures are for
 * the site alone: Kit Checks compares the app with sets it draws itself
 * (packages/ui-gallery/scripts/check-pictures.mjs).
 *
 * Sizes: the desktop window is shot at 1× (1440 × 900): the page shows it at most ~1100 CSS px
 * wide, so 1× is already more pixels than a 1× screen shows, and a 2× set would triple the
 * site's weight. The phone is shot at 2× (780 × 1688): it is shown at its own width, where a 1×
 * shot reads blurry on a phone or a Retina screen.
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
// Pure data, read by Node's type stripping (the module documents that it carries no value import).
import { holdStill, settled } from "../../ui-gallery/scripts/still-picture.mjs";
import { CAPTURE_CLOCK, SURFACE_IDS, surfaceById } from "../../ui-gallery/src/app/surfaces.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(here, "..");
const repo = path.resolve(site, "../..");

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((a, i, all) => (a.startsWith("--") ? [a.slice(2), all[i + 1]?.startsWith("--") ? "" : (all[i + 1] ?? "")] : null))
    .filter(Boolean),
);
const list = (v, fallback) => (v ? v.split(",") : fallback);

const set = args.set;
if (set !== "before" && set !== "after") fail("--set takes before or after");
if (!args.ref === !args.base) fail("give one of --ref <git ref> or --base <url>");
const surfaces = !args.surfaces || args.surfaces === "all" ? [...SURFACE_IDS] : list(args.surfaces, []);
for (const id of surfaces) if (!surfaceById(id)) fail(`unknown surface: ${id}`);
const modes = list(args.modes, ["light", "dark"]);
const langs = list(args.langs, ["en", "zh"]);
const views = list(args.views, ["desktop", "phone"]);
const quality = Number(args.quality ?? 74) / 100;
const port = Number(args.port ?? 7430);
const settle = Number(args.settle ?? 1500);

/** The frames, as the Gallery page shows them (src/site/gallery.ts keeps the same numbers). */
const VIEWS = {
  desktop: { width: 1440, height: 900, scale: 1 },
  phone: { width: 390, height: 844, scale: 2 },
};
const THUMB_WIDTH = 640;

function fail(message) {
  console.error(`capture-gallery: ${message}`);
  process.exit(2);
}

const sh = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { stdio: "inherit", ...opts });
const out = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { encoding: "utf8", ...opts }).trim();

async function waitFor(url, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not answer within ${ms / 1000}s`);
}

/**
 * A detached worktree of the ref, serving the gallery's framed document from a production build:
 * installed, with the server's workspace dependencies and the plugins built (as
 * scripts/build-site.mjs prepares the public gallery), the gallery built, then `vite preview`. A
 * build rather than the dev server: it is what the site serves.
 */
async function serveRef(ref) {
  const commit = out("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: repo });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kit-gallery-${commit.slice(0, 9)}-`));
  sh("git", ["worktree", "add", "--detach", dir, commit], { cwd: repo });
  const cleanup = () => {
    try {
      execFileSync("git", ["worktree", "remove", "--force", dir], { cwd: repo, stdio: "ignore" });
    } catch {
      /* already gone */
    }
  };
  try {
    try {
      sh("pnpm", ["install", "--frozen-lockfile", "--offline"], { cwd: dir });
    } catch {
      sh("pnpm", ["install", "--frozen-lockfile"], { cwd: dir });
    }
    sh("pnpm", ["--filter", "@prismshadow/penguin-server^...", "--filter", "./plugins/**", "build"], { cwd: dir });
    sh("pnpm", ["--filter", "@prismshadow/penguin-server", "build"], { cwd: dir, env: { ...process.env, PENGUIN_BUILD_JS_ONLY: "1" } });
    sh("pnpm", ["--filter", "@prismshadow/penguin-ui-gallery", "build"], { cwd: dir });
  } catch (error) {
    cleanup();
    throw error;
  }
  const gallery = path.join(dir, "packages/ui-gallery");
  const server = spawn(path.join(gallery, "node_modules/.bin/vite"), ["preview", "--port", String(port), "--strictPort"], {
    cwd: gallery,
    stdio: ["ignore", "inherit", "inherit"],
  });
  const base = `http://localhost:${port}/app.html`;
  await waitFor(base, 120_000);
  return {
    base,
    commit,
    stop() {
      server.kill();
      cleanup();
    },
  };
}

/** The frame's URL for a surface: route, sign-in, dialog and window as the gallery frames it; mode and language seeded. */
function frameUrl(base, surface, mode, lang) {
  const url = new URL(base);
  url.searchParams.set("route", surface.route);
  url.searchParams.set("mode", mode);
  url.searchParams.set("lang", lang);
  url.searchParams.set("still", "1");
  if (surface.signedOut) url.searchParams.set("auth", "out");
  if (surface.open) url.searchParams.set("open", surface.open);
  if (surface.window) url.searchParams.set("window", surface.window);
  if (surface.company) url.searchParams.set("company", "1");
  return url.href;
}

let source;
if (args.ref) {
  source = await serveRef(args.ref);
} else {
  await waitFor(args.base, 30_000);
  // The commit the served app was built from: --commit, else this checkout's HEAD.
  let commit = args.commit || null;
  try {
    commit ??= out("git", ["rev-parse", "HEAD"], { cwd: repo });
  } catch {
    /* not a checkout */
  }
  source = { base: args.base, commit, stop() {} };
}

const root = path.join(site, "public/gallery", set);
const thumbs = path.join(site, "public/gallery/thumbs");
const browser = await chromium.launch();
// WebP comes from Chromium's own encoder: a canvas in a blank page, so the script needs no image
// library and runs the same wherever Playwright does.
const encoder = await browser.newPage();
async function webp(png, width, height) {
  const dataUrl = await encoder.evaluate(
    async ({ b64, width, height, quality }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const g = canvas.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, width, height);
      return canvas.toDataURL("image/webp", quality);
    },
    { b64: png.toString("base64"), width, height, quality },
  );
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

let shots = 0;
let bytes = 0;
try {
  for (const view of views) {
    const frame = VIEWS[view];
    if (!frame) fail(`unknown view: ${view}`);
    const context = await browser.newContext({
      viewport: { width: frame.width, height: frame.height },
      deviceScaleFactor: frame.scale,
      timezoneId: CAPTURE_CLOCK.timezoneId,
    });
    const page = await context.newPage();
    await holdStill(page, CAPTURE_CLOCK.time);
    for (const mode of modes) {
      for (const lang of langs) {
        const dir = path.join(root, view, `${mode}-${lang}`);
        fs.mkdirSync(dir, { recursive: true });
        for (const id of surfaces) {
          const surface = surfaceById(id);
          await page.goto(frameUrl(source.base, surface, mode, lang), { waitUntil: "load" });
          await page.waitForSelector("html[data-gallery-ready]", { timeout: 60_000 });
          // A surface that opens Settings is not ready until its page is on screen.
          if (surface.open) await page.waitForSelector("[data-settings-page]", { timeout: 30_000 });
          await settled(page, { quiet: settle });
          const png = await page.screenshot();
          const file = path.join(dir, `${id}.webp`);
          const image = await webp(png, frame.width * frame.scale, frame.height * frame.scale);
          fs.writeFileSync(file, image);
          bytes += image.length;
          shots += 1;
          if (set === "after" && view === "desktop") {
            const thumbDir = path.join(thumbs, `${mode}-${lang}`);
            fs.mkdirSync(thumbDir, { recursive: true });
            const thumb = await webp(png, THUMB_WIDTH, Math.round((THUMB_WIDTH * frame.height) / frame.width));
            fs.writeFileSync(path.join(thumbDir, `${id}.webp`), thumb);
            bytes += thumb.length;
          }
          console.log(`${path.relative(process.cwd(), file)}  ${(image.length / 1024).toFixed(0)} KB`);
        }
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
  source.stop();
}

// What the pages say about this set: the commit it shows and when.
const manifestFile = path.join(site, "src/site/gallery-captures.json");
const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, "utf8")) : {};
manifest[set] = {
  commit: source.commit,
  ref: args.ref ?? null,
  capturedAt: new Date().toISOString().slice(0, 10),
  views: { ...manifest[set]?.views, ...Object.fromEntries(views.map((v) => [v, VIEWS[v]])) },
};
fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${shots} shots, ${(bytes / 1024 / 1024).toFixed(1)} MB written`);
