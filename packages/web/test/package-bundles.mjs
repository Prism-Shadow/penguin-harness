/**
 * The installed packages that are hundreds or thousands of small modules, each in a few files
 * instead: made once and kept under the repository's `node_modules/.cache`. What names them is
 * each package's own directory (pnpm's store path says version and patches), esbuild's version and
 * this file, so another version of any of them has another bundle.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** The real directory of `name` as the package in `from` has it installed. */
function installed(name, from) {
  for (const base of createRequire(path.join(from, "package.json")).resolve.paths(name)) {
    const dir = path.join(base, name);
    if (fs.existsSync(path.join(dir, "package.json"))) return fs.realpathSync(dir);
  }
  throw new Error(`${name} is not installed for ${from}`);
}

const WEB = path.join(ROOT, "packages/web");
const KIT = path.join(ROOT, "packages/kit");
const kubai = installed("kubai-icons-react", WEB);
const dayPicker = installed("react-day-picker", KIT);
const baseUi = installed("@base-ui/react", KIT);

/**
 * `entries` are the modules others import. A package's modules that stay outside its bundle and
 * share something with it find that in the bundle too: an icon Lucide or Kubai loads by its name.
 * A bundle holds its package's own modules; what they import of other packages stays an import.
 */
const PACKAGES = [
  {
    dir: kubai,
    entries: ["dist/index.js", "dist/line/index.js", "dist/duotone/index.js", "dist/create.js"],
    // The drawings are a package of their own, bundled with it and named here for the key. The
    // runtime is the app's (module-hooks.mjs).
    external: { external: ["react", "react/*", "kubai-icons/runtime"] },
    alsoHolds: [installed("kubai-icons", kubai)],
  },
  {
    dir: installed("lucide-react", WEB),
    entries: ["lucide-react", "Icon", "createLucideIcon", "context"].map(
      (m) => `dist/esm/${m}.mjs`,
    ),
  },
  { dir: baseUi, entries: exported(baseUi) },
  { dir: dayPicker, entries: ["dist/esm/index.js"] },
  // The day picker imports every locale.
  { dir: installed("date-fns", dayPicker), entries: ["index.js", "locale.js"] },
];

/** The modules a package's `exports` name one by one. */
function exported(dir) {
  const { exports } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  return Object.values(exports)
    .map((entry) => entry.import?.default)
    .filter((file) => file !== undefined && !file.includes("*"))
    .map((file) => path.posix.normalize(file));
}

/** What names the bundles of `packages`: a new version of one, or a patch, is a new directory. */
export function bundlesKey(packages, esbuildVersion) {
  return createHash("sha256")
    .update(JSON.stringify([packages, esbuildVersion]))
    .update(fs.readFileSync(fileURLToPath(import.meta.url)))
    .digest("hex")
    .slice(0, 16);
}

/** Vitest's global setup: made before the first worker looks for them. */
export const setup = () => void packageBundles();

/**
 * The bundles, made when they are not there yet: for each package its directory, its bundle's, and
 * the entries that are the same path in both.
 */
export function packageBundles() {
  const esbuild = createRequire(path.join(installed("vite", WEB), "package.json"))("esbuild");
  const key = bundlesKey(PACKAGES, esbuild.version);
  const all = path.join(ROOT, "node_modules/.cache/web-test-packages", key);
  const bundles = PACKAGES.map(({ dir, entries }, i) => ({
    dir,
    entries,
    bundle: path.join(all, String(i)),
  }));
  if (fs.existsSync(all)) return bundles;
  fs.mkdirSync(path.dirname(all), { recursive: true });
  const made = fs.mkdtempSync(`${all}-`);
  fs.writeFileSync(path.join(made, "package.json"), '{ "type": "module" }\n');
  PACKAGES.forEach(({ dir, entries, external = { packages: "external" } }, i) =>
    esbuild.buildSync({
      ...external,
      absWorkingDir: dir,
      entryPoints: entries,
      outbase: dir,
      outdir: path.join(made, String(i)),
      outExtension: { ".js": path.extname(entries[0]) },
      bundle: true,
      splitting: true,
      format: "esm",
      platform: "node",
      target: "node24",
      logLevel: "error",
    }),
  );
  try {
    fs.renameSync(made, all);
  } catch (err) {
    // Another process made them meanwhile.
    fs.rmSync(made, { recursive: true, force: true });
    if (!fs.existsSync(all)) throw err;
  }
  return bundles;
}
