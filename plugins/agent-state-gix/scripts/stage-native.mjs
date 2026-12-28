import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "native", "Cargo.toml");

const rawArgs = process.argv.slice(2);
let cargoCmd = "build";
let outFile = path.join(root, "native", "index.node");
const extraArgs = [];

for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (arg === "--cargo" && i + 1 < rawArgs.length) {
    cargoCmd = rawArgs[++i];
  } else if (arg === "--out" && i + 1 < rawArgs.length) {
    outFile = path.resolve(rawArgs[++i]);
  } else {
    extraArgs.push(arg);
  }
}

const lockPath = path.join(root, "native", "Cargo.lock");
// Run Cargo with JSON artifact reporting so we ALWAYS stage the exact `cdylib` built by this
// invocation regardless of `CARGO_TARGET_DIR`, `--target`, or platform naming.
const cargoArgs = [
  cargoCmd,
  "--release",
  ...(fs.existsSync(lockPath) ? ["--locked"] : []),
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

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.copyFileSync(builtLib, outFile);
console.log(`Staged ${builtLib} -> ${path.relative(root, outFile) || outFile}`);
