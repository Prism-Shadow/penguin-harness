/**
 * Manifest-driven first-launch and delta installer driven inside the existing `boot.ts` startup:
 * - Never opens a second listener or `HmrHost`, never mutates `process.env`, and never touches
 *   `HMR_TEST_PLUGINS_RESOURCE_ID`.
 * - Validates `manifest.target` and `manifest.main` strictly against the running host.
 * - Stages incoming updates under `<installDir>/.stage/incoming/` without mutating an existing
 *   live `<installDir>/app-plugins` or `<installDir>/web-dist` before `reassemble(change)` runs,
 *   and swaps/restores all replaced directories, `app-plugins/package.json`, and
 *   `installed-manifest.json` atomically inside `change.write()` / `change.undo()`.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Hono } from "hono";
import { atomicWriteFile } from "@prismshadow/penguin-core/atomic-write";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import { AddressError, fetchableAddress } from "@prismshadow/penguin-library-plugin/registry-fetch";
import type { LoadedPlugin } from "@prismshadow/penguin-library-plugin/host";
import { appPluginsContainerManifest } from "../../../../scripts/lib/app-plugins.mjs";
import type { ReassemblyChange } from "../hmr/capabilities.js";
import type { AppPluginsRoot } from "../hmr/platform.js";
import { fetchAndExtractPackage, INSTALL_RECEIPT_FILE, type InstallReceipt } from "./fetch.js";
import {
  HOST_PREFIX,
  parseReleaseManifest,
  type ReleaseManifest,
  type ReleasePackage,
} from "../../../../scripts/lib/release-manifest.mjs";

const CORE_DB_PKG = "@prismshadow/penguin-library-db";
const ONBOARDING_PKG = "@penguinharness/onboarding";
const INSTALLED_MARKER = "installed-manifest.json";
const HOST_PKG = "@prismshadow/penguin-server";
const RETRY_DELAYS_MS = [250, 750] as const;
const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);

// Libraries carry their own receipt through a directory swap. The web root is public,
// so its pin lives only in the Home marker. Older markers kept a map of every pin.
interface InstalledMarker {
  schemaVersion: 1;
  manifestSha256: string;
  web?: ReleasePackage;
  packages?: Record<string, Pick<ReleasePackage, "version" | "integrity">>;
}

export interface OnboardingStatus {
  phase: "installing" | "error" | "booting" | "ready";
  fetched: number;
  total: number;
  name: string;
  registry: string;
  homePath: string;
  error?: string;
  failedAt?: "installing" | "booting";
}

export interface OnboardingController {
  getStatus(): OnboardingStatus;
  requestRetry(): Promise<boolean> | boolean;
}

export interface ManifestInstallConfig {
  readonly manifestPath: string;
  readonly registry: string;
  readonly homeDir: string;
  readonly installDir: string;
  readonly requiredAppPlugins?: readonly string[];
  readonly fetchImpl?: typeof fetch;
}

export interface PreparedManifestInstall {
  readonly needsInstall: boolean;
  readonly appPluginsDir: string;
  readonly webDistDir: string;
  readonly appPluginsOptions: Pick<AppPluginsRoot, "required" | "coreOnly" | "onboardingPlugins">;
  readonly completed: Promise<void>;
  getStatus(): OnboardingStatus;
  start(reassemble: (change?: ReassemblyChange) => Promise<boolean>): void;
  close(): void;
}

function pkgDirAt(base: string, pkgName: string): string {
  return path.join(base, ...pkgName.split("/"));
}

function destFor(appPluginsDir: string, webDistDir: string, pkg: ReleasePackage): string {
  if (pkg.role === "web") return webDistDir;
  return pkgDirAt(appPluginsDir, pkg.name);
}

function appPluginsManifestContent(libraries: readonly ReleasePackage[]): string {
  return `${JSON.stringify(appPluginsContainerManifest(libraries), null, 2)}\n`;
}

function appPluginsManifestMatches(
  appPluginsDir: string,
  libraries: readonly ReleasePackage[],
): boolean {
  const pkgJsonPath = path.join(appPluginsDir, "package.json");
  if (!fs.existsSync(pkgJsonPath)) return false;
  try {
    return fs.readFileSync(pkgJsonPath, "utf8") === appPluginsManifestContent(libraries);
  } catch {
    return false;
  }
}

async function writeAppPluginsManifest(
  appPluginsDir: string,
  libraries: readonly ReleasePackage[],
): Promise<void> {
  await fsp.mkdir(appPluginsDir, { recursive: true });
  const pkgJsonPath = path.join(appPluginsDir, "package.json");
  const content = appPluginsManifestContent(libraries);
  if (fs.existsSync(pkgJsonPath) && fs.readFileSync(pkgJsonPath, "utf8") === content) return;
  await atomicWriteFile(pkgJsonPath, content);
}

function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

function packageMatchesInstalled(
  pkg: ReleasePackage,
  marker: InstalledMarker | undefined,
  current: boolean,
  appPluginsDir: string,
  webDistDir: string,
): boolean {
  if (pkg.role === "runtime" || pkg.role === "host") return true;
  const web = pkg.role === "web";
  const dir = destFor(appPluginsDir, webDistDir, pkg);
  if (!fs.existsSync(path.join(dir, web ? "index.html" : "package.json"))) return false;
  const receipt = web
    ? marker?.web
    : readJson<InstallReceipt>(path.join(dir, INSTALL_RECEIPT_FILE));
  if (receipt && receipt.name !== pkg.name) return false;
  const pin = receipt ?? marker?.packages?.[pkg.name];
  if (pin) return pin.version === pkg.version && pin.integrity === pkg.integrity;
  // Before receipts, only an exact whole-release match was reusable.
  return current && !marker?.packages && !marker?.web;
}

function hasBootableCoreDb(appPluginsDir: string): boolean {
  const file = path.join(appPluginsDir, "package.json");
  const deps = readJson<{ dependencies?: Record<string, unknown> }>(file)?.dependencies;
  const db = deps?.[CORE_DB_PKG];
  return (
    typeof db === "string" &&
    db.length > 0 &&
    fs.existsSync(path.join(appPluginsDir, CORE_DB_PKG, "package.json"))
  );
}

async function pruneRetiredAppPlugins(
  appPluginsDir: string,
  manifest: ReleaseManifest,
): Promise<void> {
  if (!fs.existsSync(appPluginsDir)) return;
  const keep = new Set(
    manifest.packages
      .filter((p) => p.role === "library" || p.role === "plugin" || p.role === "asset")
      .map((p) => p.name),
  );
  for (const entry of await fsp.readdir(appPluginsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith("@")) {
      const scopeDir = path.join(appPluginsDir, entry.name);
      const children = await fsp.readdir(scopeDir, { withFileTypes: true });
      for (const child of children) {
        if (!child.isDirectory()) continue;
        const fullName = `${entry.name}/${child.name}`;
        if (!keep.has(fullName)) {
          await fsp.rm(path.join(scopeDir, child.name), { recursive: true, force: true });
        }
      }
      if ((await fsp.readdir(scopeDir)).length === 0) {
        await fsp.rmdir(scopeDir).catch(() => {});
      }
    } else if (!keep.has(entry.name)) {
      await fsp.rm(path.join(appPluginsDir, entry.name), { recursive: true, force: true });
    }
  }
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

function resolveOnboardingPackage(manifest: ReleaseManifest): ReleasePackage {
  const hostTarget = `${process.platform}-${process.arch}`;
  if (manifest.target !== hostTarget) {
    throw new Error(
      `Release manifest target '${manifest.target}' does not match host '${hostTarget}'`,
    );
  }
  const mainPkg = manifest.packages.find((p) => p.name === manifest.main)!;
  if (mainPkg.role === "plugin") {
    return mainPkg;
  }
  if (mainPkg.role === "host") {
    const expectedHost = `${HOST_PREFIX}${manifest.target}`;
    if (mainPkg.name !== expectedHost && mainPkg.name !== HOST_PKG) {
      throw new Error(
        `Release manifest main '${mainPkg.name}' does not match running host '${expectedHost}'`,
      );
    }
    const onboarding = manifest.packages.find(
      (p) => p.role === "plugin" && p.name === ONBOARDING_PKG,
    );
    if (!onboarding) {
      throw new Error(`Release manifest with host main must include plugin ${ONBOARDING_PKG}`);
    }
    return onboarding;
  }
  throw new Error(
    `Release manifest main '${mainPkg.name}' (role '${mainPkg.role}') cannot be started by this host`,
  );
}

function resolveRuntimeEntry(pkgDir: string): string {
  const meta = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")) as {
    main?: unknown;
    exports?: Record<string, unknown>;
  };
  const runtimeExport = meta.exports?.["./runtime"];
  const rawRel =
    typeof runtimeExport === "string"
      ? runtimeExport
      : runtimeExport !== null && typeof runtimeExport === "object" && "import" in runtimeExport
        ? (runtimeExport as { import?: unknown }).import
        : meta.main;
  if (typeof rawRel !== "string" || rawRel.length === 0) {
    throw new Error(`Package at ${pkgDir} declares no ./runtime or main entry`);
  }
  const resolved = path.resolve(pkgDir, rawRel);
  const rel = path.relative(pkgDir, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Package entry '${rawRel}' escapes ${pkgDir}`);
  }
  return resolved;
}

async function loadOnboardingPlugin(
  pkg: ReleasePackage,
  pkgDir: string,
  controller: OnboardingController,
): Promise<LoadedPlugin> {
  const entry = resolveRuntimeEntry(pkgDir);
  const entryUrl = `${pathToFileURL(entry).href}?v=${encodeURIComponent(`${pkg.version}-${pkg.integrity}`)}`;
  const mod = (await import(entryUrl)) as {
    createOnboardingRuntimePlugin?: (
      ctrl: OnboardingController,
      createRouter: () => unknown,
      parse: typeof parseManifest,
    ) => LoadedPlugin;
  };
  if (typeof mod.createOnboardingRuntimePlugin !== "function") {
    throw new Error(`Release entry '${pkg.name}' does not export createOnboardingRuntimePlugin`);
  }
  return mod.createOnboardingRuntimePlugin(controller, () => new Hono(), parseManifest);
}

async function fetchBootstrapPackage(
  pkg: ReleasePackage,
  destDir: string,
  opts: Parameters<typeof fetchAndExtractPackage>[2],
): Promise<void> {
  const maxAttempts = RETRY_DELAYS_MS.length + 1;
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fetchAndExtractPackage(pkg, destDir, opts);
      return;
    } catch (err) {
      const transient =
        err instanceof AddressError &&
        err.status !== null &&
        TRANSIENT_HTTP_STATUSES.has(err.status);
      if (!transient) throw err;
      if (attempt >= RETRY_DELAYS_MS.length) {
        throw new Error(
          `${pkg.name}@${pkg.version}: ${err.message} after ${maxAttempts} attempts; continue with your installed launcher and PENGUIN_HOME, PENGUIN_RELEASE_MANIFEST, and PENGUIN_RELEASE_REGISTRY set`,
          { cause: err },
        );
      }
      const delayMs = RETRY_DELAYS_MS[attempt]!;
      console.warn(
        `[install] transient HTTP ${err.status} fetching ${pkg.name}@${pkg.version} (attempt ${attempt + 1}/${maxAttempts}); retrying in ${delayMs}ms`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

/**
 * Resolves `PENGUIN_RELEASE_MANIFEST` + `PENGUIN_RELEASE_REGISTRY` for `boot.ts`.
 * When all manifest packages are already verified on disk, returns `needsInstall: false`
 * so normal full `PlatformModule` boot proceeds without mounting Onboarding.
 */
export async function prepareManifestInstall(
  cfg: ManifestInstallConfig,
): Promise<PreparedManifestInstall> {
  if (!fetchableAddress(cfg.registry)) {
    throw new Error(`Refused release registry address: ${cfg.registry}`);
  }
  const rawBytes = await fsp.readFile(cfg.manifestPath);
  const manifestSha256 = createHash("sha256").update(rawBytes).digest("hex");
  const manifest = parseReleaseManifest(JSON.parse(rawBytes.toString("utf8")));
  const onboardingPkg = resolveOnboardingPackage(manifest);

  const appPluginsDir = path.join(cfg.installDir, "app-plugins");
  const webDistDir = path.join(cfg.installDir, "web-dist");
  const stageDir = path.join(cfg.installDir, ".stage");
  const manifestLibraries = manifest.packages.filter((p) => p.role === "library");
  const libraryNames = manifestLibraries.map((p) => p.name);

  if (cfg.requiredAppPlugins && cfg.requiredAppPlugins.length > 0) {
    const missing = cfg.requiredAppPlugins.filter((name) => !libraryNames.includes(name));
    if (missing.length > 0) {
      throw new Error(
        `Release manifest is missing required library packages: ${missing.join(", ")}`,
      );
    }
  }

  const dbPkg = manifest.packages.find((p) => p.role === "library" && p.name === CORE_DB_PKG);
  if (!dbPkg) {
    throw new Error(`Release manifest must include library ${CORE_DB_PKG}`);
  }

  const markerPath = path.join(cfg.installDir, INSTALLED_MARKER);
  const saved = readJson<InstalledMarker>(markerPath);
  const marker = saved?.schemaVersion === 1 ? saved : undefined;
  const current =
    marker?.manifestSha256 === manifestSha256 &&
    appPluginsManifestMatches(appPluginsDir, manifestLibraries);
  const changed = manifest.packages.filter(
    (pkg) => !packageMatchesInstalled(pkg, marker, current, appPluginsDir, webDistDir),
  );

  async function publishMetadata() {
    await writeAppPluginsManifest(appPluginsDir, manifestLibraries);
    const { schemaVersion, version, main } = manifest;
    const web = manifest.packages.find((pkg) => pkg.role === "web");
    const next = { schemaVersion, version, main, manifestSha256, web };
    await atomicWriteFile(markerPath, `${JSON.stringify(next, null, 2)}\n`);
  }

  if (changed.length === 0) {
    if (!current) {
      await publishMetadata();
      await pruneRetiredAppPlugins(appPluginsDir, manifest);
    }
    const readyStatus: OnboardingStatus = {
      phase: "ready",
      fetched: manifest.packages.length,
      total: manifest.packages.length,
      name: "PenguinHarness is ready",
      registry: cfg.registry,
      homePath: cfg.homeDir,
    };
    return {
      needsInstall: false,
      appPluginsDir,
      webDistDir,
      appPluginsOptions: { required: libraryNames },
      completed: Promise.resolve(),
      getStatus: () => ({ ...readyStatus }),
      start: () => {},
      close: () => {},
    };
  }

  const dbNeedsFetch = changed.includes(dbPkg);
  const onboardingNeedsFetch = changed.includes(onboardingPkg);
  const remaining = changed.filter((pkg) => pkg !== dbPkg && pkg !== onboardingPkg);
  const incomingRoot = path.join(stageDir, "incoming");
  const incomingAppPlugins = path.join(incomingRoot, "app-plugins");
  const incomingWebDist = path.join(incomingRoot, "web-dist");
  await fsp.rm(incomingRoot, { recursive: true, force: true });

  const fetchOpts = {
    registry: cfg.registry,
    stageDir,
    ...(cfg.fetchImpl ? { fetchImpl: cfg.fetchImpl } : {}),
  };

  const stagedPackages: ReleasePackage[] = [];
  const liveCoreReady = hasBootableCoreDb(appPluginsDir);
  if (!liveCoreReady) {
    // Brand-new or incomplete Home: place minimal Core DB so CorePlatformModule can boot, and list
    // only CORE_DB_PKG in app-plugins/package.json until full promotion commits in change.write().
    if (dbNeedsFetch) {
      await fetchBootstrapPackage(dbPkg, destFor(appPluginsDir, webDistDir, dbPkg), fetchOpts);
    }
    await writeAppPluginsManifest(appPluginsDir, [dbPkg]);
  } else if (dbNeedsFetch) {
    // Existing Home upgrading DB: keep V1's live app-plugins untouched until change.write().
    await fetchBootstrapPackage(
      dbPkg,
      destFor(incomingAppPlugins, incomingWebDist, dbPkg),
      fetchOpts,
    );
    stagedPackages.push(dbPkg);
  }

  let onboardingLoadDir = destFor(appPluginsDir, webDistDir, onboardingPkg);
  if (onboardingNeedsFetch) {
    const incomingOnboardingDir = destFor(incomingAppPlugins, incomingWebDist, onboardingPkg);
    await fetchBootstrapPackage(onboardingPkg, incomingOnboardingDir, fetchOpts);
    stagedPackages.push(onboardingPkg);
    onboardingLoadDir = incomingOnboardingDir;
  }

  let status: OnboardingStatus = {
    phase: "installing",
    fetched: 1,
    total: remaining.length + 1,
    name: remaining[0]?.name ?? "",
    registry: cfg.registry,
    homePath: cfg.homeDir,
  };
  let retryWake: (() => void) | null = null;
  let closed = false;
  let mode: "core" | "full" = "core";
  let started = false;
  let resolveCompleted!: () => void;
  const completed = new Promise<void>((resolve) => {
    resolveCompleted = resolve;
  });

  const controller: OnboardingController = {
    getStatus: () => ({ ...status }),
    requestRetry: () => {
      if (status.phase !== "error" || retryWake === null) return false;
      const wake = retryWake;
      retryWake = null;
      const nextPhase = status.failedAt === "booting" ? "booting" : "installing";
      status = { ...status, phase: nextPhase, error: undefined, failedAt: undefined };
      wake();
      return true;
    },
  };

  const onboardingPlugin = await loadOnboardingPlugin(onboardingPkg, onboardingLoadDir, controller);

  const waitForRetry = async (
    failedAt: "installing" | "booting",
    name: string,
    err: unknown,
  ): Promise<void> => {
    const message = err instanceof Error ? err.message : String(err);
    status = { ...status, phase: "error", failedAt, name, error: message };
    await new Promise<void>((resolve) => {
      retryWake = resolve;
    });
  };

  return {
    needsInstall: true,
    appPluginsDir,
    webDistDir,
    appPluginsOptions: {
      required: libraryNames,
      coreOnly: () => mode === "core",
      onboardingPlugins: [onboardingPlugin],
    },
    completed,
    getStatus: () => ({ ...status }),
    start(reassemble: (change?: ReassemblyChange) => Promise<boolean>): void {
      if (started || closed) return;
      started = true;
      void (async () => {
        try {
          let index = 0;
          while (index < remaining.length) {
            if (closed) return;
            const pkg = remaining[index]!;
            status = {
              ...status,
              phase: "installing",
              fetched: index + 1,
              name: `${pkg.name}@${pkg.version}`,
              error: undefined,
            };
            const dest = destFor(incomingAppPlugins, incomingWebDist, pkg);
            try {
              await fetchAndExtractPackage(pkg, dest, fetchOpts);
              stagedPackages.push(pkg);
              index += 1;
            } catch (err) {
              if (closed) return;
              await waitForRetry("installing", `${pkg.name}@${pkg.version}`, err);
            }
          }

          while (!closed) {
            status = {
              ...status,
              phase: "booting",
              fetched: remaining.length + 1,
              name: "Starting PenguinHarness…",
              error: undefined,
            };
            const backupRoot = path.join(
              stageDir,
              `rollback-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            );
            const undo: Array<() => Promise<void>> = [];
            const restore = async () => {
              mode = "core";
              // The old tree can already be disposed: never wait for its HTTP retry route.
              let failures = 0;
              while (undo.length) {
                try {
                  await undo[undo.length - 1]!();
                  undo.pop();
                } catch (err) {
                  const delay = RETRY_DELAYS_MS[failures++];
                  if (delay === undefined) throw err;
                  status = { ...status, name: "Restoring previous installation" };
                  await new Promise((resolve) => setTimeout(resolve, delay));
                }
              }
              await fsp.rm(backupRoot, { recursive: true, force: true }).catch(() => {});
            };
            try {
              const ok = await reassemble({
                write: async () => {
                  try {
                    for (const [idx, pkg] of stagedPackages.entries()) {
                      const live = destFor(appPluginsDir, webDistDir, pkg);
                      const incoming = destFor(incomingAppPlugins, incomingWebDist, pkg);
                      if (fs.existsSync(live)) {
                        await moveForPromotion(live, path.join(backupRoot, String(idx)), undo);
                      }
                      await moveForPromotion(incoming, live, undo);
                    }
                    await snapshotFile(path.join(appPluginsDir, "package.json"), undo);
                    await snapshotFile(markerPath, undo);
                    await publishMetadata();
                    mode = "full";
                  } catch (err) {
                    await restore();
                    throw err;
                  }
                },
                undo: restore,
              });
              if (!ok) throw new Error("Harness failed to promote to full PlatformModule");
              await fsp.rm(backupRoot, { recursive: true, force: true }).catch(() => {});
              await fsp.rm(incomingRoot, { recursive: true, force: true }).catch(() => {});
              await pruneRetiredAppPlugins(appPluginsDir, manifest).catch(() => {});
              status = { ...status, phase: "ready", name: "PenguinHarness is ready" };
              return;
            } catch (err) {
              // A failed rollback or an ambiguous activation must not delete the last good copy.
              if (undo.length) {
                console.error("[install] backups retained at", backupRoot, err);
                status = { ...status, phase: "error", failedAt: "booting", error: String(err) };
                return;
              }
              if (closed) return;
              await waitForRetry("booting", "PenguinHarness", err);
            }
          }
        } finally {
          resolveCompleted();
        }
      })();
    },
    close(): void {
      closed = true;
      if (retryWake !== null) {
        const wake = retryWake;
        retryWake = null;
        wake();
      }
      if (!started) resolveCompleted();
    },
  };
}
