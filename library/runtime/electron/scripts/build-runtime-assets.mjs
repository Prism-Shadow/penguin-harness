import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(pkgDir, "..", "..", "..");
const distDir = path.join(pkgDir, "dist");

const iconSrc = path.join(pkgDir, "build", "icon.png");
if (!fs.existsSync(iconSrc)) {
  console.error("[runtime-electron] build/icon.png is missing.");
  process.exit(1);
}
fs.copyFileSync(iconSrc, path.join(distDir, "icon.png"));

const traySrcDir = path.resolve(pkgDir, "..", "..", "bootloader", "electron", "assets", "tray");
const trayIcons = fs.existsSync(traySrcDir)
  ? fs.readdirSync(traySrcDir).filter((name) => name.endsWith(".png"))
  : [];
const trayDistDir = path.join(distDir, "tray");
fs.mkdirSync(trayDistDir, { recursive: true });
for (const name of trayIcons) {
  fs.copyFileSync(path.join(traySrcDir, name), path.join(trayDistDir, name));
}

const serverRequire = createRequire(path.resolve(repoRoot, "packages", "server", "package.json"));
const ptySrc = path.dirname(serverRequire.resolve("node-pty/package.json"));
const { stageNodePty, nativeBindings, hostBinding, NODE_PTY_RELDIR } = await import(
  pathToFileURL(path.join(distDir, "pty-payload.js")).href
);
const ptyFiles = stageNodePty(ptySrc, path.join(pkgDir, ...NODE_PTY_RELDIR));
const bindings = nativeBindings(ptyFiles);
if (hostBinding(ptyFiles) === undefined) {
  const carried = bindings.length === 0 ? "none at all" : `only ${bindings.join(", ")}`;
  console.error(
    `[runtime-electron] node-pty at ${ptySrc} has no pty.node for ${process.platform}-${process.arch} (${carried}).`,
  );
  process.exit(1);
}

console.log(
  `[runtime-electron] staged dist/icon.png, dist/tray/ (${trayIcons.length} icons), dist/node_modules/node-pty (${ptyFiles.length} files)`,
);
