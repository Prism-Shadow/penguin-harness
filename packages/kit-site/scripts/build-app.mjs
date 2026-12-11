#!/usr/bin/env node
/**
 * Builds the framed app the Gallery shows into dist/app/: the real Web App against the in-browser
 * demo API, from the gallery's own document config (packages/ui-gallery/vite.app.config.ts), with
 * the site's base. The page frames it at `<base>app/?route=…&mode=…&lang=…`
 * (src/site/gallery.ts). Run by `pnpm build` after the site's own build.
 *
 * The app compiles from the Web App's source but imports the server's browser-safe exports and
 * the plugins' web halves, so their packages are built first, as scripts/build-site.mjs prepares
 * the public gallery: the server's workspace dependencies and the plugin set, then the server's
 * JavaScript, then the app's generated interface table. With KIT_SITE_APP=prebuilt that step is
 * skipped (they are already built in this checkout); with KIT_SITE_APP=off the app is not built at
 * all, and the Gallery's live view finds nothing to frame.
 *
 *   node packages/kit-site/scripts/build-app.mjs
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(site, "../..");
const mode = process.env.KIT_SITE_APP ?? "full";
if (mode === "off") {
  console.log("build-app: KIT_SITE_APP=off, the framed app is not built");
  process.exit(0);
}

const pnpm = (argv, env = {}) => {
  console.log(`\n[build-app] pnpm ${argv.join(" ")}`);
  execFileSync("pnpm", argv, { cwd: repo, stdio: "inherit", env: { ...process.env, ...env } });
};
if (mode !== "prebuilt") {
  pnpm(["--filter", "@prismshadow/penguin-server^...", "--filter", "./plugins/**", "build"]);
  pnpm(["--filter", "@prismshadow/penguin-server", "build"], { PENGUIN_BUILD_JS_ONLY: "1" });
}
pnpm(["--filter", "@prismshadow/penguin-web", "gen:ifaces"]);

const base = `${process.env.BASE_PATH ?? "/"}app/`;
await build({
  configFile: path.join(repo, "packages/ui-gallery/vite.app.config.ts"),
  base,
  build: { outDir: path.join(site, "dist/app"), emptyOutDir: true },
});
