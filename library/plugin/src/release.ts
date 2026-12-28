import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Hono } from "hono";
import { atomicWriteFile } from "@prismshadow/penguin-core/atomic-write";
import { parseManifest, type } from "@prismshadow/penguin-core/kernel";
import { AddressError, fetchableAddress } from "./registry-fetch.js";
import type { LoadedPlugin } from "./host.js";
import { PACKAGE_NAME } from "./loader.js";
import { digestOf, prefixDependencies, readPackageIdentity } from "./install.js";
import { unpackReleasePin } from "./direct-install.js";
import valid from "semver/functions/valid.js";
import type { ReassemblyChange } from "@prismshadow/penguin-library-http/plugin-ports";
import { beginPrefixTransaction, recoverPrefixTransactions } from "./install-transaction.js";
import { withInstallSignal } from "./install-cancel.js";
import { pluginsLockPath } from "./plugins-lock.js";
import { takeSnapshot, topPackages } from "./prefix-snapshot.js";

const pin = type({
  "+": "delete",
  role: "'runtime' | 'host' | 'library' | 'plugin' | 'web' | 'asset'",
  name: "string",
  version: "string",
  integrity: "string",
});
const release = type({
  "+": "delete",
  schemaVersion: "1",
  target: "string",
  main: "string",
  version: "string",
  packages: pin.array(),
});
type ReleasePackage = typeof pin.infer;
type ReleaseManifest = typeof release.infer;

/** Only the published pins travel. Never carry a registry, a Home or its credentials. */
export function selectedRelease(home: string) {
  const file = path.join(home, "install", "manifest.json");
  if (!fs.existsSync(file) || fs.existsSync(path.join(home, "hmr", "harness.json"))) return;
  const selection = release.assert(JSON.parse(fs.readFileSync(file, "utf8")));
  const manifest = JSON.stringify(selection);
  return {
    manifest,
    digest: createHash("sha256").update(manifest).digest("hex"),
    version: selection.version,
    target: selection.target,
  };
}

const RETRY_DELAYS_MS = [250, 750] as const;
const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);

interface Application {
  plugin: LoadedPlugin;
  step(name: string | null, work: () => Promise<void>): Promise<void>;
  close(): void;
}

async function writeAppPluginsManifest(dir: string, libraries: ReleasePackage[]) {
  const dependencies = Object.fromEntries(libraries.map((p) => [p.name, p.version]));
  await fsp.mkdir(dir, { recursive: true });
  await atomicWriteFile(
    path.join(dir, "package.json"),
    JSON.stringify({ private: true, dependencies }),
  );
}

function application(manifest: ReleaseManifest) {
  if (manifest.target !== process.platform + "-" + process.arch || !valid(manifest.version)) {
    throw new Error("Invalid release version or target");
  }
  const names = new Set<string>();
  for (const pkg of manifest.packages) {
    if (
      pkg.name === "package.json" ||
      !PACKAGE_NAME.test(pkg.name) ||
      names.has(pkg.name) ||
      !valid(pkg.version) ||
      !digestOf(pkg.integrity) ||
      pkg.name.startsWith("@prismshadow/penguin-library-") !== (pkg.role === "library")
    ) {
      throw new Error("Invalid release pin: " + pkg.name);
    }
    names.add(pkg.name);
  }
  for (const role of ["runtime", "host", "web"]) {
    if (manifest.packages.filter((p) => p.role === role).length !== 1)
      throw new Error("Expected one " + role);
  }
  if (
    !manifest.packages.some(
      (p) =>
        p.role === "runtime" && p.name === "@prismshadow/penguin-runtime-node-" + manifest.target,
    )
  )
    throw new Error("Wrong runtime target");
  const main = manifest.packages.find((p) => p.name === manifest.main);
  if (
    main?.role === "host" &&
    (main.name === "@prismshadow/penguin-server" ||
      main.name === "@prismshadow/penguin-host-" + manifest.target)
  )
    return undefined;
  if (main?.role !== "plugin") throw new Error(manifest.main + " cannot be started by this host");
  return main;
}

async function openApplication(
  name: string,
  dir: string,
  homePath: string,
  registry: string,
  total: number,
): Promise<Application> {
  const root = await fsp.realpath(dir);
  const entry = createRequire(path.join(root, "package.json")).resolve(name + "/runtime");
  if (!entry.startsWith(root + path.sep)) throw new Error("Application entry outside package");
  const app = await import(pathToFileURL(entry).href);
  return app.createApplication({ homePath, registry, total }, () => new Hono(), parseManifest);
}

async function fetchBootstrapPackage(
  pkg: ReleasePackage,
  destDir: string,
  registry: string,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await unpackReleasePin(registry, pkg, destDir);
      return;
    } catch (err) {
      const delay = RETRY_DELAYS_MS[attempt];
      if (
        delay === undefined ||
        !(err instanceof AddressError) ||
        err.status === null ||
        !TRANSIENT_HTTP_STATUSES.has(err.status)
      )
        throw err;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

export interface HomeRelease {
  dir: string;
  webDist: string;
  update?: {
    coreOnly(): boolean;
    onboardingPlugins: LoadedPlugin[];
    start(activate: (change: ReassemblyChange) => Promise<boolean>): Promise<void>;
    close(): Promise<void>;
  };
}

/** Home ownership is held by the caller. Recover before choosing even an offline startup. */
export async function openRelease(
  home: string,
  prerequisite: string,
  pushed: boolean,
): Promise<HomeRelease | undefined> {
  const prefix = path.join(home, "install");
  // A crash can leave the derived lock ahead of the release. Invalidate it
  // while the journal is still open so boot rebuilds it from the restored selection.
  await recoverPrefixTransactions(prefix, () => fsp.rm(pluginsLockPath(home), { force: true }));
  const dir = path.join(prefix, "app-plugins");
  const web = path.join(prefix, "web");
  const webDist = path.join(web, "dist");
  // First boot stages only Core. Promotion writes the application dependencies.
  const installed = Object.keys(await prefixDependencies(dir)).some(
    (name) => name !== prerequisite,
  );
  const current = installed ? { dir, webDist } : undefined;
  const file = process.env.PENGUIN_RELEASE_MANIFEST?.trim();
  if (!file) return current;
  if (pushed || (installed && !fs.existsSync(file))) {
    console.warn(
      (pushed ? "existing hmr/harness.json found" : "manifest file is absent") +
        "; skipping PENGUIN_RELEASE_MANIFEST",
    );
    return current;
  }
  const manifest = release.assert(JSON.parse(await fsp.readFile(file, "utf8")));
  const main = application(manifest);
  const libraries = manifest.packages.filter((p) => p.role === "library");
  const core = libraries.find((p) => p.name === prerequisite);
  if (!core) throw new Error("Missing core package " + prerequisite);

  const location = (p: ReleasePackage) => (p.role === "web" ? web : path.join(dir, p.name));
  // Published name/version pairs are immutable. Plugin verifies the archive on download.
  const pending: ReleasePackage[] = [];
  const removed = new Set(
    installed
      ? (await topPackages(dir)).filter((name) =>
          fs.existsSync(path.join(dir, name, "package.json")),
        )
      : [],
  );
  for (const pkg of manifest.packages) {
    if (pkg.role === "host" || pkg.role === "runtime") continue;
    if (pkg.role !== "web") removed.delete(pkg.name);
    const local = installed ? await readPackageIdentity(location(pkg)) : null;
    if (local?.name !== pkg.name || local.version !== pkg.version) pending.push(pkg);
  }
  if (!pending.length && !removed.size) return current;

  const registry = process.env.PENGUIN_RELEASE_REGISTRY?.trim() ?? "";
  if (pending.length && (!registry || !fetchableAddress(registry))) {
    if (installed) return current;
    throw new Error("Invalid PENGUIN_RELEASE_REGISTRY");
  }
  // Downloads stay outside both managed prefixes. An activation retry needs no network.
  const stage = path.join(home, ".release-stage");
  const cleanup = () => fsp.rm(stage, { recursive: true, force: true });
  await cleanup();
  const source = (pkg: ReleasePackage) => path.join(stage, pkg.name);
  let app: Application | undefined;
  let coreOnly = !installed;
  try {
    if (!installed) {
      await fetchBootstrapPackage(core, source(core), registry);
      await fsp.rm(location(core), { recursive: true, force: true });
      await fsp.mkdir(path.dirname(location(core)), { recursive: true });
      await fsp.rename(source(core), location(core));
      await writeAppPluginsManifest(dir, [core]);
      if (main) {
        await fetchBootstrapPackage(main, source(main), registry);
        // A headless Machine has no onboarding browser. Finish before serving its handshake.
        if (process.env.PENGUIN_MACHINE !== "1")
          app = await openApplication(main.name, source(main), home, registry, pending.length - 1);
      }
    }
  } catch (error) {
    await cleanup();
    throw error;
  }

  const controller = new AbortController();
  let active: Promise<void> | undefined;
  async function promote(activate: (change: ReassemblyChange) => Promise<boolean>) {
    const tx = await beginPrefixTransaction(prefix, "release");
    let accepted = false;
    let writing = false;
    try {
      accepted = await activate({
        undo: async () => {
          await tx.rollback();
          coreOnly = !installed;
        },
        async write() {
          writing = true;
          for (const name of removed)
            await fsp.rm(path.join(dir, name), { recursive: true, force: true });
          for (const pkg of pending) {
            if (!installed && pkg === core) continue;
            if (
              pkg.role === "web" &&
              !(await fsp.stat(path.join(source(pkg), "dist", "index.html"))).isFile()
            )
              throw new Error("Missing Web dist/index.html");
            const target = location(pkg);
            await fsp.rm(target, { recursive: true, force: true });
            await takeSnapshot(source(pkg), target, new Set());
          }
          await writeAppPluginsManifest(dir, libraries);
          await atomicWriteFile(path.join(prefix, "manifest.json"), JSON.stringify(manifest));
          coreOnly = false;
          writing = false;
        },
      });
      if (accepted) return tx.commit();
      if (!installed) throw new Error("Application activation rejected");
      console.warn("[release] update rejected; serving the previous installation");
    } catch (error) {
      // Only a failed write leaves the previous platform untouched. Rollback must still succeed.
      if (!installed || !writing) throw error;
      console.warn("[release] update write failed", error);
    } finally {
      if (!accepted) await tx.rollback();
    }
  }
  async function run(activate: (change: ReassemblyChange) => Promise<boolean>) {
    try {
      for (const pkg of pending) {
        if (controller.signal.aborted) return;
        if (!installed && (pkg === core || pkg === main)) continue;
        const download = () => unpackReleasePin(registry, pkg, source(pkg));
        if (app) await app.step(pkg.name + "@" + pkg.version, download);
        else {
          try {
            await download();
          } catch (error) {
            if (!installed) throw error;
            console.warn(
              "[release] update download failed; serving the previous installation",
              error,
            );
            return;
          }
        }
      }
      if (controller.signal.aborted) return;
      if (app) await app.step(null, () => promote(activate));
      else await promote(activate);
    } finally {
      await cleanup();
    }
  }
  return {
    dir,
    webDist,
    update: {
      coreOnly: () => coreOnly,
      onboardingPlugins: app ? [app.plugin] : [],
      async start(activate) {
        if (controller.signal.aborted) return;
        active ??= withInstallSignal(controller.signal, () => run(activate));
        // An entry application serves progress while the remaining packages arrive.
        if (!app) await active;
      },
      async close() {
        controller.abort();
        app?.close();
        if (active) await active;
        else await cleanup();
      },
    },
  };
}
