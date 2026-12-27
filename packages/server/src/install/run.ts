import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Hono } from "hono";
import { atomicWriteFile } from "@prismshadow/penguin-core/atomic-write";
import { parseManifest, type } from "@prismshadow/penguin-core/kernel";
import { AddressError, fetchableAddress } from "@prismshadow/penguin-library-plugin/registry-fetch";
import type { LoadedPlugin } from "@prismshadow/penguin-library-plugin/host";
import { PACKAGE_NAME } from "@prismshadow/penguin-library-plugin/loader";
import { digestOf } from "@prismshadow/penguin-library-plugin/install";
import { unpackReleasePin } from "@prismshadow/penguin-library-plugin/direct-install";
import valid from "semver/functions/valid.js";
import type { ReassemblyChange } from "../hmr/capabilities.js";
import { CORE_APP_PLUGIN, type AppPluginsRoot } from "../hmr/platform.js";
const pin = type({
  role: "'runtime' | 'host' | 'library' | 'plugin' | 'web' | 'asset'",
  name: "string",
  version: "string",
  integrity: "string",
});
const release = type({
  schemaVersion: "1",
  target: "string",
  main: "string",
  version: "string",
  packages: pin.array(),
});
type ReleasePackage = typeof pin.infer;
type ReleaseManifest = typeof release.infer;

const INSTALLED_MARKER = "installed-manifest.json";
const RETRY_DELAYS_MS = [250, 750] as const;
const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);

interface Application {
  plugin: LoadedPlugin;
  step(name: string | null, work: () => Promise<void>): Promise<void>;
  close(): void;
}

export interface ManifestInstallConfig {
  readonly manifestPath: string;
  readonly registry: string;
  readonly homeDir: string;
  readonly installDir: string;
}

export interface PreparedManifestInstall {
  readonly appPluginsOptions: Pick<AppPluginsRoot, "required" | "coreOnly" | "onboardingPlugins">;
  start(reassemble: (change: ReassemblyChange) => Promise<boolean>): Promise<void>;
  close(): void;
}

function pkgDirAt(base: string, pkgName: string): string {
  return path.join(base, ...pkgName.split("/"));
}

function destFor(appPluginsDir: string, webDistDir: string, pkg: ReleasePackage): string {
  if (pkg.role === "web") return webDistDir;
  return pkgDirAt(appPluginsDir, pkg.name);
}

async function writeAppPluginsManifest(dir: string, libraries: ReleasePackage[]) {
  const dependencies = Object.fromEntries(libraries.map((p) => [p.name, p.version]));
  await fsp.mkdir(dir, { recursive: true });
  await atomicWriteFile(
    path.join(dir, "package.json"),
    JSON.stringify({ private: true, dependencies }),
  );
}

/** Record an inverse only after a rename succeeds. Keep the backup on any failed undo. */
async function moveForPromotion(from: string, to: string, undo: Array<() => Promise<void>>) {
  await fsp.mkdir(path.dirname(to), { recursive: true });
  await fsp.rename(from, to);
  undo.push(() => fsp.rename(to, from));
}

async function snapshotFile(file: string, undo: Array<() => Promise<void>>) {
  try {
    const bytes = await fsp.readFile(file);
    undo.push(() => atomicWriteFile(file, bytes));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    undo.push(() => fsp.rm(file, { force: true }));
  }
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
  cfg: ManifestInstallConfig,
  total: number,
): Promise<Application> {
  const entry = createRequire(path.join(dir, "package.json")).resolve(name + "/runtime");
  if (!entry.startsWith(dir + path.sep)) throw new Error("Application entry outside package");
  const app = await import(pathToFileURL(entry).href);
  return app.createApplication(
    { homePath: cfg.homeDir, registry: cfg.registry, total },
    () => new Hono(),
    parseManifest,
  );
}

async function fetchBootstrapPackage(
  pkg: ReleasePackage,
  destDir: string,
  opts: ManifestInstallConfig,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await unpackReleasePin(opts.registry, pkg, destDir);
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

/**
 * Resolves `PENGUIN_RELEASE_MANIFEST` + `PENGUIN_RELEASE_REGISTRY` for `boot.ts`.
 * Return an installer only when work remains. An installed Home boots normally.
 */
export async function prepareManifestInstall(
  cfg: ManifestInstallConfig,
): Promise<PreparedManifestInstall | undefined> {
  if (!fetchableAddress(cfg.registry)) {
    throw new Error(`Refused release registry address: ${cfg.registry}`);
  }
  const manifest = release.assert(JSON.parse(await fsp.readFile(cfg.manifestPath, "utf8")));
  const main = application(manifest);

  const appPluginsDir = path.join(cfg.installDir, "app-plugins");
  const webDistDir = path.join(cfg.installDir, "web-dist");
  const stageDir = path.join(cfg.installDir, ".stage");
  const manifestLibraries = manifest.packages.filter((p) => p.role === "library");
  const libraryNames = manifestLibraries.map((p) => p.name);

  const core = manifestLibraries.find((p) => p.name === CORE_APP_PLUGIN);
  if (!core) {
    throw new Error(`Release manifest must include library ${CORE_APP_PLUGIN}`);
  }

  const markerPath = path.join(cfg.installDir, INSTALLED_MARKER);
  const saved = fs.statSync(markerPath, { throwIfNoEntry: false })?.isFile()
    ? release.assert(JSON.parse(await fsp.readFile(markerPath, "utf8")))
    : undefined;
  if (saved) application(saved);
  const previous = saved?.packages ?? [];
  const changed = manifest.packages.filter((pkg) => {
    if (pkg.role === "runtime" || pkg.role === "host") return false;
    const dir = destFor(appPluginsDir, webDistDir, pkg);
    return (
      !fs.existsSync(path.join(dir, pkg.role === "web" ? "index.html" : "package.json")) ||
      !previous.some(
        (p) =>
          p.name === pkg.name &&
          p.role === pkg.role &&
          p.version === pkg.version &&
          p.integrity === pkg.integrity,
      )
    );
  });
  async function publishMetadata() {
    await writeAppPluginsManifest(appPluginsDir, manifestLibraries);
    await atomicWriteFile(markerPath, JSON.stringify(manifest));
  }
  if (
    !changed.length &&
    JSON.stringify(saved) === JSON.stringify(manifest) &&
    fs.existsSync(path.join(appPluginsDir, "package.json"))
  )
    return undefined;

  const first = !saved;
  if (saved && saved.main !== manifest.main) {
    throw new Error("Cannot change the entry application of an installed Home");
  }
  const incoming = path.join(stageDir, "incoming");
  const plugins = path.join(incoming, "app-plugins");
  const web = path.join(incoming, "web-dist");
  await fsp.rm(incoming, { recursive: true, force: true });
  await fsp.mkdir(stageDir, { recursive: true });

  const retired = previous.filter(
    (p) =>
      ["plugin", "library", "asset"].includes(p.role) &&
      !manifest.packages.some((next) => next.name === p.name && next.role !== "web"),
  );
  const staged = changed.filter((pkg) => !first || pkg !== core);
  const pending = staged.filter((pkg) => !first || pkg !== main);
  let app: Application | undefined;
  if (first) {
    // A fresh Home boots only the platform prerequisite and manifest.main.
    const base = pkgDirAt(appPluginsDir, core.name);
    await fetchBootstrapPackage(core, pkgDirAt(plugins, core.name), cfg);
    await fsp.mkdir(path.dirname(base), { recursive: true });
    await fsp.rm(base, { recursive: true, force: true });
    await fsp.rename(pkgDirAt(plugins, core.name), base);
    await writeAppPluginsManifest(appPluginsDir, [core]);
    if (main) {
      const entry = pkgDirAt(plugins, main.name);
      await fetchBootstrapPackage(main, entry, cfg);
      app = await openApplication(main.name, entry, cfg, pending.length + 1);
    }
  }

  let closed = false;
  let coreOnly = first;
  const required = first
    ? [...libraryNames]
    : previous.filter((p) => p.role === "library").map((p) => p.name);
  const original = [...required];
  const undo: Array<() => Promise<void>> = [];
  async function restore() {
    coreOnly = first;
    required.splice(0, required.length, ...original);
    while (undo.length) {
      const reverse = undo[undo.length - 1]!;
      for (let attempt = 0; ; attempt++) {
        try {
          await reverse();
          break;
        } catch (err) {
          const delay = RETRY_DELAYS_MS[attempt];
          if (delay === undefined) throw err;
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
      undo.pop();
    }
  }

  async function activate(reassemble: (change: ReassemblyChange) => Promise<boolean>) {
    if (undo.length) throw new Error("Previous activation did not finish restoring");
    const backup = await fsp.mkdtemp(path.join(stageDir, "rollback-"));
    try {
      const ok = await reassemble({
        async write() {
          try {
            for (const [idx, pkg] of [...staged, ...retired].entries()) {
              const live = destFor(appPluginsDir, webDistDir, pkg);
              if (fs.existsSync(live))
                await moveForPromotion(live, path.join(backup, String(idx)), undo);
              if (idx < staged.length)
                await moveForPromotion(destFor(plugins, web, pkg), live, undo);
            }
            await snapshotFile(path.join(appPluginsDir, "package.json"), undo);
            await snapshotFile(markerPath, undo);
            await publishMetadata();
            required.splice(0, required.length, ...libraryNames);
            coreOnly = false;
          } catch (err) {
            await restore();
            throw err;
          }
        },
        undo: restore,
      });
      if (!ok) throw new Error("Application activation rejected");
      undo.length = 0;
    } finally {
      if (!undo.length) await fsp.rm(backup, { recursive: true, force: true }).catch(() => {});
      else console.error("[install] backups retained at", backup);
    }
  }

  return {
    appPluginsOptions: {
      required,
      coreOnly: () => coreOnly,
      onboardingPlugins: app ? [app.plugin] : [],
    },
    async start(reassemble) {
      for (const pkg of pending) {
        if (closed) return;
        const download = async () => {
          if (pkg.role !== "web")
            return unpackReleasePin(cfg.registry, pkg, pkgDirAt(plugins, pkg.name));
          const dir = path.join(incoming, "web");
          await fsp.rm(dir, { recursive: true, force: true });
          await unpackReleasePin(cfg.registry, pkg, dir);
          const source = fs.existsSync(path.join(dir, "dist/index.html"))
            ? path.join(dir, "dist")
            : dir;
          await fsp.access(path.join(source, "index.html"));
          await fsp.rename(source, web);
        };
        if (app) await app.step(pkg.name + "@" + pkg.version, download);
        else await download();
      }
      if (closed) return;
      if (app) await app.step(null, () => activate(reassemble));
      else await activate(reassemble);
    },
    close() {
      closed = true;
      app?.close();
    },
  };
}
