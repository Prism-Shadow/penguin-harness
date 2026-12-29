/**
 * Build outputs that are not JavaScript, written next to the tsup bundles by `pnpm build`.
 *
 * What goes into an installer is decided declaratively in electron-builder.yml; this script
 * only produces this package's own artifacts, in the one layout that serves both a source run
 * and a packaged app:
 *
 * - `dist/node_modules/node-pty` — the one dependency the bundler cannot absorb, because the
 *   server loads it as a native module through a runtime `require` and node-pty's own loader
 *   then resolves its binary package-relative. See src/pty-payload.ts. (The plugin library is
 *   not staged here: the @penguinharness/* packages are this package's `dependencies`, which
 *   electron-builder collects into the packed app's node_modules and pnpm links for a source
 *   run, and core's bundled loader resolves them by name from the bundle's own location. The
 *   server's web-dist lookup is likewise satisfied by electron-builder's file mapping when
 *   packaging; a source run falls back to packages/web/dist on its own.)
 * - `dist/icon.png`, `dist/icon-256.png`, `dist/tray/*.png` — the runtime window and tray icons, read
 *   app-path-relative (see src/app-icon.ts). build/ is electron-builder's buildResources
 *   directory and does not ship inside the app.
 * - `bin/penguin`, `bin/penguin.cmd` — the CLI launchers, whose script text lives in
 *   src/launcher.ts so it is unit-tested with the rest of the shell.
 * - `dist/install.sh`, `dist/install.ps1` — the release installers, which the Machines page
 *   feeds to an SSH host and runs there (packages/server/src/machines/install-server.ts
 *   resolves them beside its own module). The server package ships them in its own dist/,
 *   but this app re-bundles the server into a single dist/server.js and a bundle carries no
 *   sibling files, so they are copied in again here — the set scripts/far-side-scripts.mjs
 *   names, the one the server build and the hot push take too. Only the ~4 KB scripts
 *   travel: the far side downloads the release itself.
 *
 * - `dist/workbench-compile-worker.mjs` — the thread the server compiles workbenches on, which
 *   the one-file bundle cannot hold (scripts/workbench-compiler.mjs).
 *
 * Run from anywhere (after tsup); all paths derive from this file's location.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(pkgDir, "dist");

const launcherModule = path.join(distDir, "launcher.js");
for (const required of [launcherModule, path.join(distDir, "pty-payload.js")]) {
  if (!fs.existsSync(required)) {
    console.error(
      `[build-assets] dist/${path.basename(required)} is missing — run \`tsup\` first.`,
    );
    process.exit(1);
  }
}

// The builtin plugins, as the npm prefix the bundled server resolves from
// (`<app>/plugins/package.json` + `plugins/node_modules/<name>/…`; the server's
// plugin/loader.ts looks one directory above `dist/`). The packages as npm publishes
// them, installed by npm (scripts/build-plugins.mjs), from its content cache when unchanged.
const { buildBuiltinPlugins, stagePrefix } = await import(
  pathToFileURL(path.resolve(pkgDir, "..", "..", "scripts", "build-plugins.mjs")).href
);
const builtPlugins = await buildBuiltinPlugins({ log: (m) => console.log(`[build-assets] ${m}`) });
await stagePrefix(builtPlugins, path.join(pkgDir, "plugins"));

// Desktop bundles the server into dist/server.js. Keep the server's staged packages beside it.
fs.cpSync(
  path.join(pkgDir, "..", "server", "dist", "app-plugins"),
  path.join(distDir, "app-plugins"),
  { recursive: true },
);

const repoRoot = path.resolve(pkgDir, "..", "..");
const { FAR_SIDE_SCRIPTS } = await import(
  pathToFileURL(path.join(repoRoot, "scripts", "far-side-scripts.mjs")).href
);
for (const { name, from } of FAR_SIDE_SCRIPTS) {
  const src = path.join(repoRoot, from);
  if (!fs.existsSync(src)) {
    console.error(`[build-assets] ${from} is missing from the repository.`);
    process.exit(1);
  }
  fs.copyFileSync(src, path.join(distDir, name));
}
// The thread the server compiles workbenches on: a file of its own beside the server bundle.
const { buildWorkbenchCompiler } = await import(
  pathToFileURL(path.join(repoRoot, "scripts", "workbench-compiler.mjs")).href
);
await buildWorkbenchCompiler(distDir);
const { copyDocsBundle } = await import(
  pathToFileURL(path.join(repoRoot, "scripts", "docs-bundle.mjs")).href
);
copyDocsBundle(repoRoot, distDir);

const iconSrc = path.join(pkgDir, "build", "icon.png");
if (!fs.existsSync(iconSrc)) {
  console.error("[build-assets] build/icon.png is missing — run `node scripts/render-icon.mjs`.");
  process.exit(1);
}
fs.copyFileSync(iconSrc, path.join(distDir, "icon.png"));
fs.copyFileSync(
  path.join(pkgDir, "build", "icons", "256x256.png"),
  path.join(distDir, "icon-256.png"),
);

// The tray set travels whole: each icon has an @2x sibling the image loader picks up on a
// high-DPI display, and macOS takes the template variant instead of the colour one.
const traySrcDir = path.join(pkgDir, "build", "tray");
const trayIcons = fs.existsSync(traySrcDir)
  ? fs.readdirSync(traySrcDir).filter((name) => name.endsWith(".png"))
  : [];
if (trayIcons.length === 0) {
  console.error("[build-assets] build/tray/ has no icons — run `node scripts/render-icon.mjs`.");
  process.exit(1);
}
const trayDistDir = path.join(distDir, "tray");
fs.mkdirSync(trayDistDir, { recursive: true });
for (const name of trayIcons) {
  fs.copyFileSync(path.join(traySrcDir, name), path.join(trayDistDir, name));
}

// node-pty, resolved from the package that depends on it: under pnpm it is installed into
// packages/server/node_modules, out of reach of any lookup anchored in this package.
const serverRequire = createRequire(path.resolve(pkgDir, "..", "server", "package.json"));
let ptySrc;
try {
  ptySrc = path.dirname(serverRequire.resolve("node-pty/package.json"));
} catch {
  console.error("[build-assets] node-pty is not installed — run `pnpm install` at the repo root.");
  process.exit(1);
}
const { stageNodePty, nativeBindings, hostBinding, NODE_PTY_RELDIR } = await import(
  pathToFileURL(path.join(distDir, "pty-payload.js")).href
);
const ptyFiles = stageNodePty(ptySrc, path.join(pkgDir, ...NODE_PTY_RELDIR));
const bindings = nativeBindings(ptyFiles);
// A pty.node for some other platform is not a payload: node-pty prebuilds darwin and win32,
// so a Linux install whose node-gyp step was skipped still stages three of them.
if (hostBinding(ptyFiles) === undefined) {
  const carried = bindings.length === 0 ? "none at all" : `only ${bindings.join(", ")}`;
  console.error(
    `[build-assets] the node-pty install at ${ptySrc} has no pty.node for ${process.platform}-${process.arch} (${carried}) — reinstall it so its build script runs (pnpm-workspace.yaml allows it).`,
  );
  process.exit(1);
}

// The compiler plugin interfaces and workflows are checked with, beside the server bundle for the same reason
// node-pty is: the bundle has no node_modules of its own, and the server resolves
// `typescript` from the program that is running.
const { nodeTypesPayload, typescriptPayload } = await import(
  pathToFileURL(path.resolve(pkgDir, "..", "..", "scripts", "typescript-payload.mjs")).href
);
const tsDest = path.join(pkgDir, "dist", "node_modules", "typescript");
fs.rmSync(tsDest, { recursive: true, force: true });
for (const { rel, abs } of typescriptPayload(path.resolve(pkgDir, "..", "server"))) {
  fs.mkdirSync(path.dirname(path.join(tsDest, rel)), { recursive: true });
  fs.copyFileSync(abs, path.join(tsDest, rel));
}
// And the Node declarations a workbench's server code is checked with, beside the compiler.
for (const name of ["@types/node", "undici-types"]) {
  fs.rmSync(path.join(pkgDir, "dist", "node_modules", name), { recursive: true, force: true });
}
for (const { rel, abs } of nodeTypesPayload(path.resolve(pkgDir, "..", "server"))) {
  const dest = path.join(pkgDir, "dist", "node_modules", rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(abs, dest);
}

// Bundled ripgrep (`rg`), resolved from `packages/core` and staged beside the server/CLI bundles
// so `exec_command` finds its PATH fallback inside both a source desktop run and a packaged app.
const { ripgrepPayload } = await import(
  pathToFileURL(path.resolve(pkgDir, "..", "..", "scripts", "ripgrep-payload.mjs")).href
);
fs.rmSync(path.join(pkgDir, "dist", "node_modules", "@vscode"), { recursive: true, force: true });
for (const { rel, abs, exec } of ripgrepPayload(path.resolve(pkgDir, "..", "core"))) {
  const dest = path.join(pkgDir, "dist", "node_modules", ...rel.split("/"));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(abs, dest);
  if (exec) fs.chmodSync(dest, 0o755);
}

const { posixLauncherScript, windowsLauncherScript } = await import(
  pathToFileURL(launcherModule).href
);
const binDir = path.join(pkgDir, "bin");
fs.mkdirSync(binDir, { recursive: true });
fs.writeFileSync(path.join(binDir, "penguin"), posixLauncherScript(), { mode: 0o755 });
// Explicit chmod: the mode option only applies when writeFileSync creates the file.
fs.chmodSync(path.join(binDir, "penguin"), 0o755);
fs.writeFileSync(path.join(binDir, "penguin.cmd"), windowsLauncherScript());

console.log(
  `[build-assets] done: plugins/ (${builtPlugins.plugins.length} builtin plugins), dist/icon.png, dist/tray/ (${trayIcons.length} icons), dist/install.{sh,ps1}, bin/, ${NODE_PTY_RELDIR.join("/")} (${ptyFiles.length} files, bindings: ${bindings.join(", ")})`,
);
