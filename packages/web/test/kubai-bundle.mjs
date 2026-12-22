/**
 * Kubai's React binding in a few files instead of thousands: each entry with its icons' modules
 * and data, made once and kept under the repository's `node_modules/.cache`. What names it is the
 * installed package's own directory (pnpm's store path says version and patches), esbuild's
 * version and this file, so another version of any of them has another bundle.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** The installed `kubai-icons-react`. */
export const KUBAI = path.dirname(
  fs.realpathSync(require.resolve("kubai-icons-react/package.json")),
);

/** The binding's modules under `dist/` that stand for many. `create` is in what they share. */
export const ENTRIES = ["index", "line/index", "duotone/index", "create"];

/** Vitest's global setup: made before the first worker looks for it. */
export const setup = () => void kubaiBundle();

/** The bundle's directory, made when it is not there yet. */
export function kubaiBundle() {
  const esbuild = createRequire(require.resolve("vite/package.json"))("esbuild");
  const data = fs.realpathSync(path.join(KUBAI, "..", "kubai-icons"));
  const key = createHash("sha256")
    .update(JSON.stringify([KUBAI, data, esbuild.version]))
    .update(fs.readFileSync(fileURLToPath(import.meta.url)))
    .digest("hex")
    .slice(0, 16);
  const out = path.join(ROOT, "node_modules", ".cache", "kubai-bundle", key);
  if (fs.existsSync(out)) return out;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const made = fs.mkdtempSync(`${out}-`);
  esbuild.buildSync({
    absWorkingDir: KUBAI,
    entryPoints: Object.fromEntries(ENTRIES.map((entry) => [entry, `dist/${entry}.js`])),
    outdir: made,
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "node",
    target: "node24",
    // React is the app's one copy, and the runtime is the app's shim.
    external: ["react", "react/*", "kubai-icons/runtime"],
    logLevel: "error",
  });
  fs.writeFileSync(path.join(made, "package.json"), '{ "type": "module" }\n');
  try {
    fs.renameSync(made, out);
  } catch (err) {
    // Another process made it meanwhile.
    fs.rmSync(made, { recursive: true, force: true });
    if (!fs.existsSync(out)) throw err;
  }
  return out;
}
