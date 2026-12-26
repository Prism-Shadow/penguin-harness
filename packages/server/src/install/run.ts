/**
 * Manifest-driven first-launch installer driven inside the existing `boot.ts` product startup:
 * - Never opens a second listener or `HmrHost`, never mutates `process.env`, and never touches
 *   `HMR_TEST_PLUGINS_RESOURCE_ID`.
 * - Validates `manifest.target` and `manifest.main` strictly against the running host.
 * - On an incomplete Home, stages `@prismshadow/penguin-library-db` and the verified onboarding
 *   plugin from `manifest.packages`, mounts that plugin only while `coreOnly` is active, fetches
 *   the remaining packages with Retry support, and promotes in-place via the host's `reassemble()`.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Hono } from "hono";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import { AddressError, fetchableAddress } from "@prismshadow/penguin-library-plugin/registry-fetch";
import type { LoadedPlugin } from "@prismshadow/penguin-library-plugin/host";
import type { ReassemblyChange } from "../hmr/capabilities.js";
import type { AppPluginsRoot } from "../hmr/platform.js";
import { fetchAndExtractPackage } from "./fetch.js";
import {
  HOST_PREFIX,
  parseReleaseManifest,
  type ReleaseManifest,
  type ReleasePackage,
} from "./manifest.js";

const CORE_DB_PKG = "@prismshadow/penguin-library-db";
const ONBOARDING_PKG = "@penguinharness/onboarding";
const INSTALLED_MARKER = "installed-manifest.json";
const HOST_PKG = "@prismshadow/penguin-server";
const BOOTSTRAP_RETRY_DELAYS_MS = [250, 750] as const;
const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);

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

async function writeAppPluginsManifest(
  appPluginsDir: string,
  libraries: readonly ReleasePackage[],
): Promise<void> {
  await fsp.mkdir(appPluginsDir, { recursive: true });
  const dependencies = Object.fromEntries(
    [...libraries].sort((a, b) => a.name.localeCompare(b.name)).map((p) => [p.name, p.version]),
  );
  await fsp.writeFile(
    path.join(appPluginsDir, "package.json"),
    `${JSON.stringify({ private: true, dependencies }, null, 2)}\n`,
    "utf8",
  );
}

async function writeInstalledMarker(
  installDir: string,
  manifestSha256: string,
  manifest: ReleaseManifest,
): Promise<void> {
  const target = path.join(installDir, INSTALLED_MARKER);
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    await fsp.writeFile(
      tmp,
      `${JSON.stringify({ schemaVersion: 1, manifestSha256, version: manifest.version, main: manifest.main }, null, 2)}\n`,
      "utf8",
    );
    await fsp.rename(tmp, target);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

function manifestMatchesMarker(
  installDir: string,
  appPluginsDir: string,
  webDistDir: string,
  manifestSha256: string,
  manifest: ReleaseManifest,
): boolean {
  const markerPath = path.join(installDir, INSTALLED_MARKER);
  if (!fs.existsSync(markerPath)) return false;
  try {
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8")) as {
      schemaVersion?: unknown;
      manifestSha256?: unknown;
    };
    if (marker.schemaVersion !== 1 || marker.manifestSha256 !== manifestSha256) return false;
  } catch {
    return false;
  }
  for (const pkg of manifest.packages) {
    if (pkg.role === "library") {
      if (!fs.existsSync(path.join(pkgDirAt(appPluginsDir, pkg.name), "package.json")))
        return false;
    } else if (pkg.role === "web") {
      if (!fs.existsSync(path.join(webDistDir, "index.html"))) return false;
    } else if (pkg.role === "plugin" || pkg.role === "asset") {
      if (
        !fs.existsSync(path.join(installDir, "packages", ...pkg.name.split("/"), "package.json"))
      ) {
        return false;
      }
    }
  }
  return true;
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
  const mod = (await import(pathToFileURL(entry).href)) as {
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

function destFor(installDir: string, appPluginsDir: string, pkg: ReleasePackage): string {
  if (pkg.role === "library") return pkgDirAt(appPluginsDir, pkg.name);
  if (pkg.role === "web") return path.join(installDir, ".web-pkg");
  return pkgDirAt(path.join(installDir, "packages"), pkg.name);
}

async function fetchBootstrapPackage(
  pkg: ReleasePackage,
  destDir: string,
  opts: Parameters<typeof fetchAndExtractPackage>[2],
): Promise<void> {
  const maxAttempts = BOOTSTRAP_RETRY_DELAYS_MS.length + 1;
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
      if (attempt >= BOOTSTRAP_RETRY_DELAYS_MS.length) {
        throw new Error(
          `${pkg.name}@${pkg.version}: ${err.message} after ${maxAttempts} attempts; continue with your installed launcher and PENGUIN_HOME, PENGUIN_RELEASE_MANIFEST, and PENGUIN_RELEASE_REGISTRY set`,
          { cause: err },
        );
      }
      const delayMs = BOOTSTRAP_RETRY_DELAYS_MS[attempt]!;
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

  if (manifestMatchesMarker(cfg.installDir, appPluginsDir, webDistDir, manifestSha256, manifest)) {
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

  await writeAppPluginsManifest(appPluginsDir, manifestLibraries);

  const fetchOpts = {
    registry: cfg.registry,
    stageDir,
    ...(cfg.fetchImpl ? { fetchImpl: cfg.fetchImpl } : {}),
  };

  // Stage minimal-core DB and the manifest-pinned onboarding entry before CorePlatformModule boots.
  // Retry only transient HTTP statuses with a small bound so a single 503 does not strand first boot.
  const dbDest = pkgDirAt(appPluginsDir, dbPkg.name);
  if (!fs.existsSync(path.join(dbDest, "package.json"))) {
    await fetchBootstrapPackage(dbPkg, dbDest, fetchOpts);
  }
  const onboardingDest = destFor(cfg.installDir, appPluginsDir, onboardingPkg);
  if (!fs.existsSync(path.join(onboardingDest, "package.json"))) {
    await fetchBootstrapPackage(onboardingPkg, onboardingDest, fetchOpts);
  }

  const remaining: ReleasePackage[] = manifest.packages.filter(
    (p) =>
      p.name !== CORE_DB_PKG &&
      p.name !== onboardingPkg.name &&
      (p.role === "library" || p.role === "web" || p.role === "plugin" || p.role === "asset"),
  );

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

  const onboardingPlugin = await loadOnboardingPlugin(onboardingPkg, onboardingDest, controller);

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
            const dest = destFor(cfg.installDir, appPluginsDir, pkg);
            try {
              await fetchAndExtractPackage(pkg, dest, fetchOpts);
              if (pkg.role === "web") {
                const distSrc = fs.existsSync(path.join(dest, "dist", "index.html"))
                  ? path.join(dest, "dist")
                  : dest;
                await fsp.rm(webDistDir, { recursive: true, force: true });
                await fsp.cp(distSrc, webDistDir, { recursive: true });
              }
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
            try {
              const markerPath = path.join(cfg.installDir, INSTALLED_MARKER);
              let prevMarker: Buffer | null = null;
              let wroteMarker = false;
              let undoError: unknown;
              const ok = await reassemble({
                write: async () => {
                  try {
                    prevMarker = await fsp.readFile(markerPath);
                  } catch (err) {
                    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
                      prevMarker = null;
                    }
                  }
                  await writeInstalledMarker(cfg.installDir, manifestSha256, manifest);
                  wroteMarker = true;
                  mode = "full";
                },
                undo: async () => {
                  mode = "core";
                  if (wroteMarker) {
                    wroteMarker = false;
                    if (prevMarker !== null) {
                      const tmp = `${markerPath}.${process.pid}.restore.tmp`;
                      try {
                        await fsp.writeFile(tmp, prevMarker);
                        await fsp.rename(tmp, markerPath);
                      } catch (err) {
                        undoError = err;
                        console.warn(
                          `[install] failed to restore previous ${INSTALLED_MARKER} after aborted promotion:`,
                          err,
                        );
                        await fsp.rm(tmp, { force: true }).catch(() => {});
                      }
                    } else {
                      try {
                        await fsp.rm(markerPath, { force: true });
                      } catch (err) {
                        undoError = err;
                        console.warn(
                          `[install] failed to remove ${INSTALLED_MARKER} after aborted promotion:`,
                          err,
                        );
                      }
                    }
                  }
                },
              });
              if (!ok) {
                if (undoError !== undefined) {
                  throw new Error(
                    `Harness failed to promote to full PlatformModule, and could not roll back ${INSTALLED_MARKER}: ${undoError instanceof Error ? undoError.message : String(undoError)}`,
                    { cause: undoError },
                  );
                }
                throw new Error("Harness failed to promote to full PlatformModule");
              }
              status = { ...status, phase: "ready", name: "PenguinHarness is ready" };
              return;
            } catch (err) {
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
