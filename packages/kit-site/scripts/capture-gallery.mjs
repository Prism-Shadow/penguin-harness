#!/usr/bin/env node
/**
 * Captures the Gallery's still images: every surface of the app (packages/ui-gallery/src/app/
 * surfaces.ts), framed against the in-browser demo API, in light and dark, English and Chinese,
 * at the desktop window (1440 × 900) and the phone (390 × 844), as WebP under
 * public/gallery/<set>/<view>/<mode>-<lang>/<surface>.webp. The Gallery compares the two sets:
 * `before` (the original UI, captured once at the P4 baseline) and `after` (the app as it is). An
 * `after` run also writes the index's thumbnails, public/gallery/thumbs/<mode>-<lang>/<surface>
 * .webp, from its desktop shots.
 *
 * Kit Checks holds the app to the `after` set (packages/ui-gallery/e2e/kit-snapshots.spec.mjs), so
 * a change to what a page looks like refreshes its pictures in the same branch, before the merge.
 * A job of Kit Checks takes them, on the system the check runs on: another one draws Chinese
 * punctuation, search fields and the keys of a shortcut wider or narrower, and lines break
 * elsewhere. With the branch pushed:
 *
 *   gh workflow run kit-checks.yml -R mizorewww/penguin-harness --ref <branch> -f pictures=true
 *   new=$(mktemp -d)
 *   gh run download <run> -R mizorewww/penguin-harness -n gallery-pictures -D "$new"
 *   cp -R "$new/." .
 *
 * The last line goes from the root of the checkout; gh itself replaces no file that is there. The
 * run's log names the pictures the app no longer matched, and by how much; only those are in the
 * download. Look at each one before committing: a picture nobody meant to change is a fault, not a
 * refresh. Two branches that changed one picture conflict on it: take either side, finish the
 * merge, and take the pictures again.
 *
 * The same script takes whole sets:
 *
 *   node packages/kit-site/scripts/capture-gallery.mjs --set before --ref b4fde291a
 *   CI=1 node packages/kit-site/scripts/capture-gallery.mjs --set after --base http://localhost:7372/app.html
 *
 * Where the app comes from, one of:
 *   --here            build this checkout's gallery and serve the build on a free port
 *   --base <url>      an already-served framed document: a gallery build under `vite preview`
 *                     (http://localhost:7372/app.html) or the kit site's (http://localhost:7391/app/)
 *   --ref <git ref>   check the ref out in a temporary detached worktree, install it (offline
 *                     first), build the gallery (and what it needs), serve the build, capture, then
 *                     stop the server and remove the worktree
 *
 * Options (comma lists):
 *   --set       before | after                    (required)
 *   --changed   write only the pictures that no longer match
 *   --surfaces  surface ids, or all               (default all)
 *   --modes     light,dark                        (default both)
 *   --langs     en,zh                             (default both)
 *   --views     desktop,phone                     (default both)
 *   --workers   pages photographed at a time      (default 4)
 *   --quality   WebP quality, 0–100               (default 74)
 *   --settle    ms the page must have stood still before its picture (default 1500)
 *   --commit    with --base and --set before, the commit the served app was built from
 *
 * Every shot is taken at one moment and in one timezone (`CAPTURE_CLOCK`), as the comparison is.
 * The `before` set is frozen, so its commit and date are recorded in src/site/gallery-captures.json
 * for the Gallery pages; the `after` set shows the app at the commit it is in.
 *
 * Sizes: the desktop window is shot at 1× (1440 × 900): the page shows it at most ~1100 CSS px
 * wide, so 1× is already more pixels than a 1× screen shows, and a 2× set would triple the
 * site's weight. The phone is shot at 2× (780 × 1688): it is shown at its own width, where a 1×
 * shot reads blurry on a phone or a Retina screen.
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import {
  QUALITY,
  comparePictures,
  pictureMoved,
  tellDrift,
} from "../../ui-gallery/scripts/compare-pictures.mjs";
import {
  LAUNCH,
  VIEWS,
  holdStill,
  openSurface,
  takePicture,
} from "../../ui-gallery/scripts/still-picture.mjs";
// Pure data, read by Node's type stripping (the module documents that it carries no value import).
import { CAPTURE_CLOCK, SURFACE_IDS, surfaceById } from "../../ui-gallery/src/app/surfaces.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(here, "..");
const repo = path.resolve(site, "../..");

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((a, i, all) =>
      a.startsWith("--")
        ? [a.slice(2), all[i + 1]?.startsWith("--") ? "" : (all[i + 1] ?? "")]
        : null,
    )
    .filter(Boolean),
);
const list = (v, fallback) => (v ? v.split(",") : fallback);
const given = (name) => name in args;

const set = args.set;
if (set !== "before" && set !== "after") fail("--set takes before or after");
if (set === "after" && !process.env.CI)
  fail("Kit Checks compares with pictures its own job took: see the top of this file (CI=1 to try)");
if (Number(given("here")) + Number(Boolean(args.ref)) + Number(Boolean(args.base)) !== 1)
  fail("give one of --here, --base <url> or --ref <git ref>");
const surfaces =
  !args.surfaces || args.surfaces === "all" ? [...SURFACE_IDS] : list(args.surfaces, []);
for (const id of surfaces)
  if (!surfaceById(id)) fail(`unknown surface: ${id} (one of ${SURFACE_IDS.join(", ")})`);
const modes = list(args.modes, ["light", "dark"]);
const langs = list(args.langs, ["en", "zh"]);
const views = list(args.views, Object.keys(VIEWS));
for (const view of views) if (!VIEWS[view]) fail(`unknown view: ${view}`);
const quality = given("quality") ? Number(args.quality) / 100 : QUALITY;
const settle = Number(args.settle ?? 1500);
const workers = Number(args.workers ?? 4);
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

/** A port nothing listens on, so checkouts side by side never photograph one another's app. */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer().once("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** Builds a checkout's gallery and serves the build: it is what the site serves, too. */
async function serveBuild(dir) {
  sh("pnpm", ["--filter", "@prismshadow/penguin-ui-gallery", "build"], { cwd: dir });
  const gallery = path.join(dir, "packages/ui-gallery");
  const port = await freePort();
  const server = spawn(
    path.join(gallery, "node_modules/.bin/vite"),
    ["preview", "--port", String(port), "--strictPort"],
    {
      cwd: gallery,
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  const base = `http://localhost:${port}/app.html`;
  const stop = () => server.kill();
  try {
    await waitFor(base, 120_000);
  } catch (error) {
    stop();
    throw error;
  }
  return { base, stop };
}

/**
 * A detached worktree of the ref, installed, with the server's workspace dependencies and the
 * plugins built (as scripts/build-site.mjs prepares the public gallery), and its gallery served.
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
    sh(
      "pnpm",
      ["--filter", "@prismshadow/penguin-server^...", "--filter", "./plugins/**", "build"],
      { cwd: dir },
    );
    sh("pnpm", ["--filter", "@prismshadow/penguin-server", "build"], {
      cwd: dir,
      env: { ...process.env, PENGUIN_BUILD_JS_ONLY: "1" },
    });
    const { base, stop } = await serveBuild(dir);
    return {
      base,
      commit,
      stop() {
        stop();
        cleanup();
      },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

async function serve() {
  if (args.ref) return serveRef(args.ref);
  if (given("here")) return serveBuild(repo);
  await waitFor(args.base, 30_000);
  return { base: args.base, commit: args.commit || null, stop() {} };
}

const source = await serve();
const browser = await chromium.launch(LAUNCH);
// WebP comes from Chromium's own encoder: a canvas in a blank page, so the script needs no image
// library and runs the same wherever Playwright does. The pictures are compared there as well.
const bench = await browser.newPage();
async function webp(png, width, height) {
  const dataUrl = await bench.evaluate(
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

/** Why the picture on disk no longer shows the page; null when it still does. */
async function outdated(file, png, scale) {
  if (!fs.existsSync(file)) return "new";
  const drift = await comparePictures(bench, fs.readFileSync(file), png, scale);
  if (drift === null) return "of another size";
  return pictureMoved(drift) ? tellDrift(drift) : null;
}

const jobs = views.flatMap((view) =>
  modes.flatMap((mode) =>
    langs.flatMap((lang) => surfaces.map((id) => ({ view, mode, lang, id }))),
  ),
);
const total = jobs.length;
const written = [];

async function shoot({ view, mode, lang, id }) {
  const { width, height, scale } = VIEWS[view];
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    timezoneId: CAPTURE_CLOCK.timezoneId,
  });
  const page = await context.newPage();
  await holdStill(page, CAPTURE_CLOCK.time);
  await openSurface(page, source.base, surfaceById(id), { mode, lang, quiet: settle });
  const png = await takePicture(page);
  await context.close();
  return png;
}

/**
 * Once in some hundreds a page has a line of text a pixel lower. Kept as its picture, that would
 * fail every run after it, so two loads in a row have to give the same.
 */
async function confirmed(job, first) {
  let png = first;
  for (let i = 0; i < 5; i++) {
    const next = await shoot(job);
    if (next.equals(png)) return png;
    png = next;
  }
  throw new Error(`No two pictures in a row are the same: ${Object.values(job).join(" ")}`);
}

async function photograph() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { view, mode, lang, id } = job;
    const { width, height, scale } = VIEWS[view];
    let png = await shoot(job);
    const file = path.join(site, "public/gallery", set, view, `${mode}-${lang}`, `${id}.webp`);
    const why = given("changed") ? await outdated(file, png, scale) : "";
    if (why === null) continue;
    if (set === "after") png = await confirmed(job, png);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, await webp(png, width * scale, height * scale));
    written.push(file);
    console.log(path.relative(process.cwd(), file) + (why && `: ${why}`));
    if (set === "after" && view === "desktop") {
      const thumb = path.join(site, "public/gallery/thumbs", `${mode}-${lang}`, `${id}.webp`);
      fs.mkdirSync(path.dirname(thumb), { recursive: true });
      fs.writeFileSync(
        thumb,
        await webp(png, THUMB_WIDTH, Math.round((THUMB_WIDTH * height) / width)),
      );
    }
  }
}

try {
  await Promise.all(Array.from({ length: workers }, photograph));
} finally {
  await browser.close();
  source.stop();
}

if (set === "before") {
  const manifestFile = path.join(site, "src/site/gallery-captures.json");
  const manifest = {
    before: { commit: source.commit, capturedAt: new Date().toISOString().slice(0, 10) },
  };
  fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
}
const changed = [...new Set(written.map((file) => path.basename(file, ".webp")))];
console.log(
  `${written.length} of ${total} pictures written${changed.length ? `: ${changed.join(", ")}` : ""}`,
);
