/**
 * Preflight for `pnpm --dir packages/desktop start` (and the root `pnpm desktop`) and for
 * every `pack*` script: verify everything a source run needs, and fail with the actual fix
 * instead of a bare ENOENT from the utilityProcess fork or an empty plugin library. A source
 * run loads the same bundles a packaged app does, so all of them have to exist first — and
 * a pack needs the same set, because electron-builder copies what exists and says nothing
 * about a `from:` source that does not (the web build above all).
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { desktopPackTargets } = await import(
  pathToFileURL(path.resolve(pkgDir, "..", "..", "scripts", "ripgrep-payload.mjs")).href
);
const require = createRequire(path.join(pkgDir, "package.json"));
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));

const argv = process.argv.slice(2);
const targetsFlagIdx = argv.indexOf("--targets");
const expectedRipgrepTargets =
  targetsFlagIdx !== -1
    ? (argv[targetsFlagIdx + 1] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : argv.includes("--desktop-pack")
      ? desktopPackTargets(process.platform)
      : [`${process.platform}-${process.arch}`];

const problems = [];

for (const [what, rel] of [
  ["the desktop bootstrap", "dist/main.js"],
  ["the desktop shell build", "dist/desktop-shell.js"],
  // The main window's window-controls bridge: without it Windows and Linux windows have no
  // minimize, maximize or close button at all.
  ["the main window's preload", "dist/preload.cjs"],
  ["the preload of the windows New Window opens", "dist/second-window-preload.cjs"],
  ["the embedded server bundle", "dist/server.js"],
  // Where the server bundle's `require("node-pty")` lands; without it every terminal
  // session fails to spawn, and only once the user opens a terminal panel.
  ["the staged node-pty package", "dist/node_modules/node-pty/package.json"],
  ["the staged @vscode/ripgrep package", "dist/node_modules/@vscode/ripgrep/package.json"],
  ["the staged @vscode/ripgrep license", "dist/node_modules/@vscode/ripgrep/LICENSE"],
  [
    "the staged @vscode/ripgrep upstream license",
    "dist/node_modules/@vscode/ripgrep/LICENSE-RIPGREP-MIT",
  ],
  ...expectedRipgrepTargets.flatMap((target) => {
    const bin = target.startsWith("win32-") ? "rg.exe" : "rg";
    return [
      [
        `the staged @vscode/ripgrep-${target} binary`,
        `dist/node_modules/@vscode/ripgrep-${target}/bin/${bin}`,
      ],
      [
        `the staged @vscode/ripgrep-${target} license`,
        `dist/node_modules/@vscode/ripgrep-${target}/LICENSE`,
      ],
      [
        `the staged @vscode/ripgrep-${target} upstream license`,
        `dist/node_modules/@vscode/ripgrep-${target}/LICENSE-RIPGREP-MIT`,
      ],
    ];
  }),
  // The plugin packages are this package's dependencies, linked by `pnpm install`; the
  // bundled server's loader resolves them from here and refuses to start with a declared
  // one missing. Every declared package is checked, so one added to `dependencies` without
  // a `pnpm install` fails here rather than at the first library read — and so is its
  // generated ifaces.json, which the library reads what a plugin carries from (a plugin's
  // `build` writes it, and pnpm refreshes this copy after that build).
  ...Object.keys(pkg.dependencies)
    .filter((dep) => dep.startsWith("@penguinharness/"))
    .flatMap((dep) => [
      [`the plugin package ${dep}`, `node_modules/${dep}/package.json`],
      [`the built plugin package ${dep}`, `node_modules/${dep}/ifaces.json`],
    ]),
  ["the builtin plugins", "plugins"],
  ["the web frontend build", "../web/dist/index.html"],
]) {
  if (!fs.existsSync(path.join(pkgDir, rel))) {
    problems.push(
      `Missing ${what} (${rel}). Run \`pnpm install\` and \`pnpm -r build\` at the repo root.`,
    );
  }
}

for (const target of expectedRipgrepTargets) {
  if (target.startsWith("win32-")) continue;
  const targetRg = path.join(
    pkgDir,
    "dist",
    "node_modules",
    "@vscode",
    `ripgrep-${target}`,
    "bin",
    "rg",
  );
  if (fs.existsSync(targetRg) && (fs.statSync(targetRg).mode & 0o111) === 0) {
    problems.push(`Staged ripgrep binary is not executable (${path.relative(pkgDir, targetRg)}).`);
  }
}

// `require("electron")` resolves to the platform binary path; the package exists even
// when its postinstall (the binary download) was skipped by the package manager.
try {
  const electronBinary = require("electron");
  if (typeof electronBinary !== "string" || !fs.existsSync(electronBinary)) {
    throw new Error("binary missing");
  }
} catch {
  problems.push(
    "The Electron binary is missing. Run `node node_modules/electron/install.js` in packages/desktop (its postinstall was skipped; pnpm allows it via the workspace allowBuilds entry).",
  );
}

if (problems.length > 0) {
  console.error("penguin-desktop preflight failed:\n");
  for (const p of problems) console.error(`  - ${p}`);
  console.error("");
  process.exit(1);
}
