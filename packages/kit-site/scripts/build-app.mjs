#!/usr/bin/env node
/**
 * Builds the framed app the Gallery shows into dist/app/: the real Web App against the in-browser
 * demo API, from the gallery's own document config (packages/ui-gallery/vite.app.config.ts), with
 * the site's base. The page frames it at `<base>app/?route=…&mode=…&lang=…`
 * (src/site/gallery.ts). Run by `pnpm build` after the site's own build.
 *
 * The app compiles from the Web App's source but imports the server's browser-safe exports and
 * the plugins' web halves, so their packages must be built before it. A build of the workspace
 * does that, as it does for the gallery, on which this package depends. Nothing is built from here:
 * a second build of the plugins would empty their `dist/` while the desktop app packs them.
 * Before a build of this package alone:
 *
 *   PENGUIN_BUILD_JS_ONLY=1 pnpm --filter "@prismshadow/penguin-server..." --filter "./plugins/**" build
 *
 * With KIT_SITE_APP=off the app is not built at all, and the Gallery's live view finds nothing to
 * frame.
 *
 *   node packages/kit-site/scripts/build-app.mjs
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(site, "../..");
if (process.env.KIT_SITE_APP === "off") {
  console.log("build-app: KIT_SITE_APP=off, the framed app is not built");
  process.exit(0);
}

execFileSync("pnpm", ["--filter", "@prismshadow/penguin-web", "gen:ifaces"], {
  cwd: repo,
  stdio: "inherit",
});

const base = `${process.env.BASE_PATH ?? "/"}app/`;
await build({
  configFile: path.join(repo, "packages/ui-gallery/vite.app.config.ts"),
  base,
  build: { outDir: path.join(site, "dist/app"), emptyOutDir: true },
});
// What a file from another version gets, as beside the site's own files (public/_headers).
fs.copyFileSync(path.join(site, "public/assets/404.html"), path.join(site, "dist/app/assets/404.html"));
