import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releaseDir = path.join(root, "native", "target", "release");
const libName =
  process.platform === "win32"
    ? "agent_state_gix.dll"
    : process.platform === "darwin"
      ? "libagent_state_gix.dylib"
      : "libagent_state_gix.so";
const src = path.join(releaseDir, libName);
if (!fs.existsSync(src)) {
  throw new Error(`Native library not found at ${src}`);
}
const dst = path.join(root, "native", "index.node");
fs.copyFileSync(src, dst);
console.log(`Staged ${path.relative(root, src)} -> ${path.relative(root, dst)}`);
