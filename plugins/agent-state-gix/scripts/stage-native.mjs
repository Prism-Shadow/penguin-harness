import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "native", "Cargo.toml");
const extraArgs = process.argv.slice(2);

// Run Cargo with JSON artifact reporting so we ALWAYS stage the exact `cdylib` built by this
// invocation regardless of `CARGO_TARGET_DIR`, `--target`, or platform naming (R6 Minor #30).
const cargoArgs = [
  "build",
  "--release",
  "--manifest-path",
  manifestPath,
  "--message-format=json-render-diagnostics",
  ...extraArgs,
];
const res = spawnSync("cargo", cargoArgs, {
  cwd: root,
  encoding: "utf8",
  stdio: ["inherit", "pipe", "inherit"],
  maxBuffer: 64 * 1024 * 1024,
});
if (res.error) {
  throw new Error(`failed to execute cargo: ${res.error.message}`);
}
if (res.status !== 0) {
  process.exit(res.status ?? 1);
}

let builtLib = null;
for (const line of (res.stdout ?? "").split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) continue;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    continue;
  }
  if (
    msg.reason === "compiler-artifact" &&
    Array.isArray(msg.target?.crate_types) &&
    msg.target.crate_types.includes("cdylib") &&
    Array.isArray(msg.filenames) &&
    msg.filenames.length > 0
  ) {
    builtLib = msg.filenames[0];
  }
}

if (!builtLib || !fs.existsSync(builtLib)) {
  throw new Error(
    `Cargo build succeeded but no cdylib artifact was reported (last candidate: ${String(builtLib)})`,
  );
}

const dst = path.join(root, "native", "index.node");
fs.copyFileSync(builtLib, dst);
console.log(`Staged ${builtLib} -> ${path.relative(root, dst)}`);
