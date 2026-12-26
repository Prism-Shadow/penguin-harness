/**
 * Manifest-driven first-launch installer driven inside the existing `boot.ts` product startup:
 * - Never opens a second listener or `HmrHost`, never mutates `process.env`, and never touches
 *   `HMR_TEST_PLUGINS_RESOURCE_ID`.
 * - Validates `manifest.target` and `manifest.main` strictly against the running host.
 * - On an incomplete Home, stages the minimal libraries (`db`, `scope`, `workbench`) and the
 *   verified `@penguinharness/onboarding` package from `manifest.packages`, opens its precompiled
 *   Onboarding Workbench via `Workbench.open()` under `/api/workbenches/onboarding/{ui,api}` only
 *   while `coreOnly` is active, fetches the remaining packages with Retry support, and promotes
 *   in-place via the host's `reassemble()`.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { parseManifest, type ModuleDef } from "@prismshadow/penguin-core/kernel";
import { containedFile } from "@prismshadow/penguin-library-http/contained-file";
import type { LoadedPlugin } from "@prismshadow/penguin-library-plugin/host";
import { AddressError, fetchableAddress } from "@prismshadow/penguin-library-plugin/registry-fetch";
import type { Workbench } from "@prismshadow/penguin-library-workbench/page";
import {
  workbenchApiRouter,
  workbenchUiEntryPath,
} from "@prismshadow/penguin-library-workbench/routes";
import type { ReassemblyChange } from "../hmr/capabilities.js";
import type { AppPluginsRoot } from "../hmr/platform.js";
import { fetchAndExtractPackage } from "./fetch.js";
import {
  HOST_PREFIX,
  parseReleaseManifest,
  type ReleaseManifest,
  type ReleasePackage,
} from "./manifest.js";

/** Minimum libraries staged before booting `CorePlatformModule` to serve the onboarding workbench. */
const ONBOARDING_PREFETCH_PKGS = [
  "@prismshadow/penguin-library-db",
  "@prismshadow/penguin-library-scope",
  "@prismshadow/penguin-library-workbench",
] as const;
const ONBOARDING_PREFETCH_SET = new Set<string>(ONBOARDING_PREFETCH_PKGS);
const ONBOARDING_PKG = "@penguinharness/onboarding";
const INSTALLED_MARKER = "installed-manifest.json";
const HOST_PKG = "@prismshadow/penguin-server";
const BOOTSTRAP_RETRY_DELAYS_MS = [250, 750] as const;
const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);
export const ONBOARDING_WORKBENCH_PREFIX = "/api/workbenches/onboarding";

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
  readonly appPluginsOptions: Pick<
    AppPluginsRoot,
    "required" | "coreOnly" | "coreSpecifiers" | "onboardingPlugins"
  >;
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
    `${JSON.stringify({ private: true, dependencies }, null, 2)}
`,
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
      `${JSON.stringify({ schemaVersion: 1, manifestSha256, version: manifest.version, main: manifest.main }, null, 2)}
`,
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
    const parsed = JSON.parse(fs.readFileSync(markerPath, "utf8")) as {
      manifestSha256?: unknown;
      version?: unknown;
      main?: unknown;
    };
    if (
      parsed.manifestSha256 !== manifestSha256 ||
      parsed.version !== manifest.version ||
      parsed.main !== manifest.main
    ) {
      return false;
    }
  } catch {
    return false;
  }
  for (const pkg of manifest.packages) {
    if (pkg.role === "library") {
      if (!fs.existsSync(path.join(pkgDirAt(appPluginsDir, pkg.name), "package.json"))) {
        return false;
      }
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

function resolveOnboardingWorkbenchDir(pkg: ReleasePackage, pkgDir: string): string {
  let rawRel = "workbenches/onboarding";
  const ifacesPath = path.join(pkgDir, "ifaces.json");
  if (fs.existsSync(ifacesPath)) {
    const parsed = JSON.parse(fs.readFileSync(ifacesPath, "utf8")) as {
      modules?:
        | Array<{ contributes?: Record<string, unknown> }>
        | Record<string, { contributes?: Record<string, unknown> }>;
    };
    const mods = Array.isArray(parsed.modules)
      ? parsed.modules
      : Object.values(parsed.modules ?? {});
    for (const mod of mods) {
      const list = mod.contributes?.["PluginLibraryModule.workbenches"];
      if (!Array.isArray(list)) continue;
      const first = list.find(
        (entry): entry is { path: string } =>
          entry !== null &&
          typeof entry === "object" &&
          typeof (entry as { path?: unknown }).path === "string" &&
          (entry as { path: string }).path.length > 0,
      );
      if (first) {
        rawRel = first.path;
        break;
      }
    }
  }
  const resolved = path.resolve(pkgDir, rawRel);
  const rel = path.relative(pkgDir, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Release entry '${pkg.name}' workbench path '${rawRel}' escapes ${pkgDir}`);
  }
  if (!fs.existsSync(path.join(resolved, "package.json"))) {
    throw new Error(`Release entry '${pkg.name}' declares no workbench package at ${resolved}`);
  }
  return resolved;
}

function mountOnboardingWorkbenchPlugin(
  workbenchDir: string,
  controller: OnboardingController,
): LoadedPlugin {
  const uiPrefix = `${ONBOARDING_WORKBENCH_PREFIX}/ui`;
  const apiPrefix = `${ONBOARDING_WORKBENCH_PREFIX}/api`;
  const mod: ModuleDef = {
    manifest: parseManifest({
      name: "OnboardingWorkbenchRoutes",
      requires: { workbench: { iface: "penguin#Workbench" } },
      provides: {},
      contributes: {
        "HttpModule.routes": [
          { id: "OnboardingWorkbenchRoutes.ui", prefix: uiPrefix, auth: "none", order: 50 },
          { id: "OnboardingWorkbenchRoutes.api", prefix: apiPrefix, auth: "user", order: 50 },
          { id: "OnboardingWorkbenchRoutes.entry", prefix: "/", auth: "none", order: 950 },
        ],
      },
      children: [],
    }),
    async create(ctx) {
      const workbench = ctx.use.workbench as Workbench;
      const page = await workbench.open(workbenchDir, {
        createHost: () => ({
          getState: () => controller.getStatus(),
          async setState(next) {
            if ((next as { action?: unknown } | null)?.action === "retry") {
              const accepted = await controller.requestRetry();
              if (!accepted) {
                throw Object.assign(new Error("Retry is not available"), {
                  code: "retry_unavailable",
                });
              }
            }
          },
        }),
      });
      ctx.effect(() => page.dispose());
      const uiEntryRel = workbenchUiEntryPath(page);
      if (
        uiEntryRel === null ||
        !uiEntryRel.startsWith("ui/") ||
        (await containedFile(page.dir, uiEntryRel)) === null
      ) {
        page.dispose();
        throw new Error(
          `Onboarding workbench at ${page.dir} declares no contained ui/* iframe entry`,
        );
      }
      const ui = new Hono();
      ui.use(
        "/*",
        serveStatic({
          root: path.join(page.dir, "ui"),
          rewriteRequestPath: (p) => p.slice(uiPrefix.length) || "/",
          onFound: (_file, c) => {
            c.header("cache-control", "no-store");
            c.header("x-penguin-page-id", page.pageId);
          },
        }),
      );
      const api = workbenchApiRouter(page, apiPrefix);
      const entry = new Hono();
      entry.get(
        "/",
        () =>
          new Response(null, {
            status: 302,
            headers: {
              location: `${ONBOARDING_WORKBENCH_PREFIX}/${uiEntryRel}`,
              "cache-control": "no-store",
              "x-penguin-page-id": page.pageId,
            },
          }),
      );
      return {
        api: {},
        bind: {
          "OnboardingWorkbenchRoutes.ui": ui,
          "OnboardingWorkbenchRoutes.api": api,
          "OnboardingWorkbenchRoutes.entry": entry,
        },
      };
    },
  };
  return { specifier: ONBOARDING_PKG, modules: [mod], replaces: [] };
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

  const prefetchPkgs: ReleasePackage[] = [];
  for (const coreName of ONBOARDING_PREFETCH_PKGS) {
    const corePkg = manifest.packages.find((p) => p.role === "library" && p.name === coreName);
    if (!corePkg) {
      throw new Error(`Release manifest must include library ${coreName}`);
    }
    prefetchPkgs.push(corePkg);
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

  const downloadAbort = new AbortController();
  const baseFetch = cfg.fetchImpl ?? globalThis.fetch;
  const cancellableFetch: typeof fetch = (input, init) => {
    const signal =
      init?.signal != null
        ? AbortSignal.any([init.signal, downloadAbort.signal])
        : downloadAbort.signal;
    return baseFetch(input, { ...init, signal });
  };
  const fetchOpts = {
    registry: cfg.registry,
    stageDir,
    fetchImpl: cancellableFetch,
  };

  // Stage minimal-core libraries (`db`, `scope`, `workbench`) and the manifest-pinned onboarding
  // package before CorePlatformModule boots. Retry only transient HTTP statuses with a small bound
  // so a single 503 does not strand first boot.
  for (const corePkg of prefetchPkgs) {
    const coreDest = pkgDirAt(appPluginsDir, corePkg.name);
    if (!fs.existsSync(path.join(coreDest, "package.json"))) {
      await fetchBootstrapPackage(corePkg, coreDest, fetchOpts);
    }
  }
  const onboardingDest = destFor(cfg.installDir, appPluginsDir, onboardingPkg);
  if (!fs.existsSync(path.join(onboardingDest, "package.json"))) {
    await fetchBootstrapPackage(onboardingPkg, onboardingDest, fetchOpts);
  }
  const onboardingWorkbenchDir = resolveOnboardingWorkbenchDir(onboardingPkg, onboardingDest);

  const remaining: ReleasePackage[] = manifest.packages.filter(
    (p) =>
      !ONBOARDING_PREFETCH_SET.has(p.name) &&
      p.name !== onboardingPkg.name &&
      (p.role === "library" || p.role === "web" || p.role === "plugin" || p.role === "asset"),
  );

  let status: OnboardingStatus = {
    phase: "installing",
    fetched: ONBOARDING_PREFETCH_PKGS.length,
    total: remaining.length + ONBOARDING_PREFETCH_PKGS.length,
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
      if (closed || status.phase !== "error" || retryWake === null) return false;
      const wake = retryWake;
      retryWake = null;
      const nextPhase = status.failedAt === "booting" ? "booting" : "installing";
      status = { ...status, phase: nextPhase, error: undefined, failedAt: undefined };
      wake();
      return true;
    },
  };

  const onboardingPlugin = mountOnboardingWorkbenchPlugin(onboardingWorkbenchDir, controller);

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
      coreSpecifiers: ONBOARDING_PREFETCH_PKGS,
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
              fetched: index + ONBOARDING_PREFETCH_PKGS.length,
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
              fetched: remaining.length + ONBOARDING_PREFETCH_PKGS.length,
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
              break;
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
      downloadAbort.abort();
      if (retryWake) {
        const w = retryWake;
        retryWake = null;
        w();
      }
      resolveCompleted();
    },
  };
}
