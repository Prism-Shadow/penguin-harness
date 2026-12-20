/** Build a carried store with the server's own compiled push writer. */
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { writePushedBuild } from "../packages/server/dist/pushed-build.js";

const USAGE = "usage: node scripts/pack-carried-store.mjs <hmr-dir> [--skip-app-plugins]";
const args = process.argv.slice(2);
const skipAppPlugins = args.includes("--skip-app-plugins");
const positionals = args.filter((arg) => arg !== "--skip-app-plugins");
if (positionals.length !== 1 || positionals[0].startsWith("--")) {
  throw new Error(USAGE);
}
const out = positionals[0];
const temp = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-carried-pack-"));
try {
  const body = path.join(temp, "image.gz");
  const deployArgs = ["scripts/deploy.mjs", "--out", body, "--skip-web-build"];
  if (skipAppPlugins) deployArgs.push("--skip-app-plugins");
  const result = spawnSync(process.execPath, deployArgs, { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`image pack failed: ${result.status}`);
  const build = JSON.parse(zlib.gunzipSync(await fs.readFile(body)).toString("utf8"));
  await writePushedBuild(path.resolve(out), build, new Date(0));
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
