/**
 * Host-owned release staging engine & unattended CLI (`dist/install-release.js`).
 * Shared by `install-release.js` and Onboarding `appRoot`.
 */
import { createHash } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { commitReleaseInstall } from "./commit.js";
import {
  APP_PLUGIN_DIR,
  ensureVerifiedBlob,
  lstatOrNull,
  readReleaseFromEnv,
  unpackTarball,
} from "./download.js";
import { residentStampForManifest, type Manifest, type ManifestEntry } from "./manifest.js";

const PLUGINS_DIR = "lib/plugins";
const CARRIED_HMR_DIR = "lib/dist/hmr";

async function readMainBundleBytes(dir: string): Promise<Buffer> {
  const pkg = JSON.parse(await fsp.readFile(path.join(dir, "package.json"), "utf8")) as {
    main?: string;
    exports?: string | Record<string, unknown>;
  };
  const exp = typeof pkg.exports === "string" ? pkg.exports : pkg.exports?.["."];
  const rel =
    typeof exp === "string"
      ? exp
      : typeof exp === "object" && exp !== null && typeof (exp as { import?: unknown }).import === "string"
        ? (exp as { import: string }).import
        : typeof pkg.main === "string"
          ? pkg.main
          : null;
  if (!rel) throw new Error(`missing ESM entry in ${dir}/package.json`);
  return fsp.readFile(path.resolve(dir, rel));
}

async function selectMain(penguinRoot: string, bytes: Buffer): Promise<void> {
  const hmrDir = path.join(penguinRoot, CARRIED_HMR_DIR);
  const harnessPath = path.join(hmrDir, "harness.json");
  const harness = JSON.parse(await fsp.readFile(harnessPath, "utf8")) as Record<string, unknown>;
  const sha = createHash("sha1").update(bytes).digest("hex").slice(0, 16);
  const platformDir = path.join(hmrDir, "store", "platform");
  await fsp.rm(platformDir, { recursive: true, force: true });
  await fsp.mkdir(platformDir, { recursive: true, mode: 0o755 });
  await fsp.writeFile(path.join(platformDir, `${sha}.mjs`), bytes, { mode: 0o644 });
  const prev = typeof harness.platform === "object" && harness.platform !== null ? harness.platform : {};
  await fsp.writeFile(
    harnessPath,
    `${JSON.stringify({ ...harness, platform: { ...prev, bundle: `store/platform/${sha}.mjs` } }, null, 2)}\n`,
    { mode: 0o644 },
  );
}

/** Stages all non-host packages (`web`, `library`, `plugin`, `asset`) on top of an existing `runtime` + `host`. */
export async function completeRelease(
  root: string,
  release: Manifest,
  registry: string,
  cacheDir: string,
  options?: { fetchItem?: (item: ManifestEntry, fetchedSoFar: number, total: number) => Promise<string> },
): Promise<void> {
  const remaining = release.nonRuntime.filter((p) => p !== release.host);
  const total = release.nonRuntime.length + 1;
  const fetchItem =
    options?.fetchItem ?? ((item: ManifestEntry) => ensureVerifiedBlob(item, registry, cacheDir));

  let mainDir: string | undefined;
  for (const [i, item] of remaining.entries()) {
    const file = await fetchItem(item, i + 2, total);
    if (item.role === "library" || item.role === "plugin") {
      const base = item.role === "library" ? APP_PLUGIN_DIR : `${PLUGINS_DIR}/node_modules`;
      const dest = path.join(root, base, item.name);
      await unpackTarball(file, dest);
      if (item.name === release.main) mainDir = dest;
    } else if (item.role === "web" || item.role === "asset") {
      await unpackTarball(file, root, { skipPackageManifest: true });
    }
  }

  const plugins = release.nonRuntime.filter((e) => e.role === "plugin");
  const pluginsPkg = path.join(root, PLUGINS_DIR, "package.json");
  if (plugins.length > 0 && !(await lstatOrNull(pluginsPkg))) {
    const dependencies = Object.fromEntries(plugins.map((e) => [e.name, e.version]));
    await fsp.mkdir(path.dirname(pluginsPkg), { recursive: true, mode: 0o755 });
    await fsp.writeFile(
      pluginsPkg,
      `${JSON.stringify({ name: "penguin-builtin-plugins", private: true, version: "0.0.0", dependencies }, null, 2)}\n`,
    );
  }

  const libraries = release.nonRuntime.filter((e) => e.role === "library");
  if (libraries.length > 0) {
    const file = path.join(root, APP_PLUGIN_DIR, "package.json");
    const pkg = JSON.parse(await fsp.readFile(file, "utf8")) as Record<string, unknown>;
    const dependencies = Object.fromEntries(libraries.map((e) => [e.name, e.version]));
    const penguinLibraryIntegrity = Object.fromEntries(libraries.map((e) => [e.name, e.integrity]));
    await fsp.writeFile(
      file,
      `${JSON.stringify({ ...pkg, dependencies, penguinLibraryIntegrity }, null, 2)}\n`,
    );
  }

  if (release.main !== release.host.name) {
    if (!mainDir) throw new Error(`missing manifest main ${release.main}`);
    await selectMain(root, await readMainBundleBytes(mainDir));
  }

  await fsp.writeFile(
    path.join(root, "lib", ".install-identity.json"),
    `${JSON.stringify(residentStampForManifest(release))}\n`,
    { mode: 0o644, flag: "wx" },
  );
}

/** Host-owned unattended/reinstall entrypoint (`dist/install-release.js`) invoked by `installer.mjs`. */
export async function runInstallReleaseCli(stageRoot: string, env = process.env): Promise<void> {
  if (!stageRoot) throw new Error("missing stage directory argument");
  const { release, registry, installDir, home, cacheDir } = await readReleaseFromEnv(env);
  await completeRelease(stageRoot, release, registry, cacheDir);
  await commitReleaseInstall({
    stageRoot,
    installDir,
    home,
    binLink: env.PENGUIN_INSTALL_BIN_LINK || undefined,
  });
  console.log(`PenguinHarness ${release.version} installed to ${installDir}`);
}
