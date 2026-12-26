/**
 * Manifest-driven first-launch and delta installer driven inside the existing `boot.ts` startup:
 * - Never opens a second listener or `HmrHost`, never mutates `process.env`, and never touches
 *   `HMR_TEST_PLUGINS_RESOURCE_ID`.
 * - Validates `manifest.target` and `manifest.main` strictly against the running host.
 * - Stages incoming updates under `<installDir>/.stage/incoming/` without mutating an existing
 *   live `<installDir>/app-plugins` or `<installDir>/web-dist` before `reassemble(change)` runs,
 *   and swaps/restores all replaced directories, `app-plugins/package.json`, and
 *   `installed-manifest.json` atomically inside `change.write()` / `change.undo()`.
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
import { fetchAndExtractPackage, INSTALL_RECEIPT_FILE, type InstallReceipt } from "./fetch.js";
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
const WEB_INSTALL_RECEIPT = ".web-install.json";
const HOST_PKG = "@prismshadow/penguin-server";
const BOOTSTRAP_RETRY_DELAYS_MS = [250, 750] as const;
const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);
export const ONBOARDING_WORKBENCH_PREFIX = "/api/workbenches/onboarding";

interface InstalledPackageEntry {
  readonly version: string;
  readonly integrity: string;
}

interface InstalledMarker {
  readonly schemaVersion: 1;
  readonly manifestSha256: string;
  readonly version: string;
  readonly main: string;
  readonly packages?: Record<string, InstalledPackageEntry>;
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

function destFor(appPluginsDir: string, webDistDir: string, pkg: ReleasePackage): string {
  if (pkg.role === "web") return webDistDir;
  return pkgDirAt(appPluginsDir, pkg.name);
}

function appPluginsManifestContent(libraries: readonly ReleasePackage[]): string {
  const dependencies = Object.fromEntries(
    [...libraries].sort((a, b) => a.name.localeCompare(b.name)).map((p) => [p.name, p.version]),
  );
  return `${JSON.stringify({ private: true, dependencies }, null, 2)}\n`;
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
  const tmp = `${pkgJsonPath}.${process.pid}.tmp`;
  try {
    await fsp.writeFile(tmp, content, "utf8");
    await fsp.rename(tmp, pkgJsonPath);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

function installedPackagesMap(manifest: ReleaseManifest): Record<string, InstalledPackageEntry> {
  const out: Record<string, InstalledPackageEntry> = {};
  for (const pkg of manifest.packages) {
    if (
      pkg.role === "library" ||
      pkg.role === "web" ||
      pkg.role === "plugin" ||
      pkg.role === "asset"
    ) {
      out[pkg.name] = { version: pkg.version, integrity: pkg.integrity };
    }
  }
  return out;
}

function readInstalledPackages(installDir: string): Record<string, InstalledPackageEntry> {
  const markerPath = path.join(installDir, INSTALLED_MARKER);
  if (!fs.existsSync(markerPath)) return {};
  try {
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8")) as Partial<InstalledMarker>;
    if (marker.schemaVersion !== 1 || !marker.packages || typeof marker.packages !== "object") {
      return {};
    }
    const out: Record<string, InstalledPackageEntry> = {};
    for (const [name, entry] of Object.entries(marker.packages)) {
      if (
        entry !== null &&
        typeof entry === "object" &&
        typeof entry.version === "string" &&
        typeof entry.integrity === "string"
      ) {
        out[name] = { version: entry.version, integrity: entry.integrity };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function readReceiptFile(receiptPath: string): InstallReceipt | null {
  if (!fs.existsSync(receiptPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(receiptPath, "utf8")) as Partial<InstallReceipt>;
    if (
      typeof parsed.name === "string" &&
      typeof parsed.version === "string" &&
      typeof parsed.integrity === "string"
    ) {
      return { name: parsed.name, version: parsed.version, integrity: parsed.integrity };
    }
    return null;
  } catch {
    return null;
  }
}

function receiptPathFor(
  pkg: ReleasePackage,
  installDir: string,
  appPluginsDir: string,
): string | null {
  if (pkg.role === "web") return path.join(installDir, WEB_INSTALL_RECEIPT);
  if (pkg.role === "library" || pkg.role === "plugin" || pkg.role === "asset") {
    return path.join(pkgDirAt(appPluginsDir, pkg.name), INSTALL_RECEIPT_FILE);
  }
  return null;
}

async function writeWebInstallReceipt(installDir: string, pkg: ReleasePackage): Promise<void> {
  const target = path.join(installDir, WEB_INSTALL_RECEIPT);
  const tmp = `${target}.${process.pid}.tmp`;
  const receipt: InstallReceipt = {
    name: pkg.name,
    version: pkg.version,
    integrity: pkg.integrity,
  };
  try {
    await fsp.writeFile(tmp, `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o644 });
    await fsp.rename(tmp, target);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

function packageMatchesInstalled(
  pkg: ReleasePackage,
  installed: Record<string, InstalledPackageEntry>,
  installDir: string,
  appPluginsDir: string,
  webDistDir: string,
): boolean {
  if (pkg.role === "web") {
    if (!fs.existsSync(path.join(webDistDir, "index.html"))) return false;
  } else if (pkg.role === "library" || pkg.role === "plugin" || pkg.role === "asset") {
    if (!fs.existsSync(path.join(pkgDirAt(appPluginsDir, pkg.name), "package.json"))) return false;
  } else {
    return true;
  }
  const receiptPath = receiptPathFor(pkg, installDir, appPluginsDir);
  const receipt = receiptPath !== null ? readReceiptFile(receiptPath) : null;
  if (receipt !== null) {
    return (
      receipt.name === pkg.name &&
      receipt.version === pkg.version &&
      receipt.integrity === pkg.integrity
    );
  }
  const prev = installed[pkg.name];
  return prev !== undefined && prev.version === pkg.version && prev.integrity === pkg.integrity;
}

async function writeInstalledMarker(
  installDir: string,
  manifestSha256: string,
  manifest: ReleaseManifest,
): Promise<void> {
  const target = path.join(installDir, INSTALLED_MARKER);
  const tmp = `${target}.${process.pid}.tmp`;
  const body: InstalledMarker = {
    schemaVersion: 1,
    manifestSha256,
    version: manifest.version,
    main: manifest.main,
    packages: installedPackagesMap(manifest),
  };
  try {
    await fsp.writeFile(tmp, `${JSON.stringify(body, null, 2)}\n`, "utf8");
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
  manifestLibraries: readonly ReleasePackage[],
): boolean {
  const markerPath = path.join(installDir, INSTALLED_MARKER);
  if (!fs.existsSync(markerPath)) return false;
  try {
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8")) as Partial<InstalledMarker>;
    if (
      marker.schemaVersion !== 1 ||
      marker.manifestSha256 !== manifestSha256 ||
      marker.version !== manifest.version ||
      marker.main !== manifest.main
    ) {
      return false;
    }
  } catch {
    return false;
  }
  if (!appPluginsManifestMatches(appPluginsDir, manifestLibraries)) return false;
  const installed = readInstalledPackages(installDir);
  for (const pkg of manifest.packages) {
    if (pkg.role === "runtime" || pkg.role === "host") continue;
    if (Object.keys(installed).length > 0) {
      if (!packageMatchesInstalled(pkg, installed, installDir, appPluginsDir, webDistDir)) {
        return false;
      }
    } else if (pkg.role === "web") {
      if (!fs.existsSync(path.join(webDistDir, "index.html"))) return false;
    } else if (!fs.existsSync(path.join(pkgDirAt(appPluginsDir, pkg.name), "package.json"))) {
      return false;
    }
  }
  return true;
}

function hasBootableCore(appPluginsDir: string): boolean {
  for (const name of ONBOARDING_PREFETCH_PKGS) {
    if (!fs.existsSync(path.join(pkgDirAt(appPluginsDir, name), "package.json"))) return false;
  }
  try {
    const deps = (
      JSON.parse(fs.readFileSync(path.join(appPluginsDir, "package.json"), "utf8")) as {
        dependencies?: Record<string, unknown>;
      }
    ).dependencies;
    return ONBOARDING_PREFETCH_PKGS.every(
      (name) => typeof deps?.[name] === "string" && deps[name].length > 0,
    );
  } catch {
    return false;
  }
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

async function readOptionalFile(filePath: string): Promise<Buffer | null> {
  try {
    return await fsp.readFile(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

async function restoreOptionalFile(filePath: string, prev: Buffer | null): Promise<void> {
  if (prev !== null) {
    const tmp = `${filePath}.${process.pid}.restore.tmp`;
    try {
      await fsp.mkdir(path.dirname(filePath), { recursive: true });
      await fsp.writeFile(tmp, prev);
      await fsp.rename(tmp, filePath);
    } catch (err) {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
  } else {
    await fsp.rm(filePath, { force: true });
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

  if (
    manifestMatchesMarker(
      cfg.installDir,
      appPluginsDir,
      webDistDir,
      manifestSha256,
      manifest,
      manifestLibraries,
    )
  ) {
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

  const installedPackages = readInstalledPackages(cfg.installDir);
  const prefetchNeedsFetch = prefetchPkgs.filter(
    (p) =>
      !packageMatchesInstalled(p, installedPackages, cfg.installDir, appPluginsDir, webDistDir),
  );
  const onboardingNeedsFetch = !packageMatchesInstalled(
    onboardingPkg,
    installedPackages,
    cfg.installDir,
    appPluginsDir,
    webDistDir,
  );
  const remaining: ReleasePackage[] = manifest.packages.filter(
    (p) =>
      !ONBOARDING_PREFETCH_SET.has(p.name) &&
      p.name !== onboardingPkg.name &&
      (p.role === "library" || p.role === "web" || p.role === "plugin" || p.role === "asset") &&
      !packageMatchesInstalled(p, installedPackages, cfg.installDir, appPluginsDir, webDistDir),
  );

  // All installable packages already match version, integrity, and on-disk presence:
  // refresh container/marker metadata and prune retired directories without any downloads.
  if (prefetchNeedsFetch.length === 0 && !onboardingNeedsFetch && remaining.length === 0) {
    await writeAppPluginsManifest(appPluginsDir, manifestLibraries);
    await writeInstalledMarker(cfg.installDir, manifestSha256, manifest);
    await pruneRetiredAppPlugins(appPluginsDir, manifest);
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

  const incomingRoot = path.join(stageDir, "incoming");
  const incomingAppPlugins = path.join(incomingRoot, "app-plugins");
  const incomingWebDist = path.join(incomingRoot, "web-dist");
  await fsp.rm(incomingRoot, { recursive: true, force: true });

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

  const stagedPackages: ReleasePackage[] = [];
  const liveCoreReady = hasBootableCore(appPluginsDir);
  if (!liveCoreReady) {
    // Brand-new or incomplete Home: place minimal Core libraries (`db`, `scope`, `workbench`) so
    // `CorePlatformModule` + Onboarding Workbench can boot, and list only them in
    // `app-plugins/package.json` until full promotion commits in `change.write()`.
    for (const corePkg of prefetchNeedsFetch) {
      await fetchBootstrapPackage(corePkg, destFor(appPluginsDir, webDistDir, corePkg), fetchOpts);
    }
    await writeAppPluginsManifest(appPluginsDir, prefetchPkgs);
  } else if (prefetchNeedsFetch.length > 0) {
    // Existing Home upgrading core libraries: keep V1's live `app-plugins` untouched until
    // `change.write()`.
    for (const corePkg of prefetchNeedsFetch) {
      await fetchBootstrapPackage(
        corePkg,
        destFor(incomingAppPlugins, incomingWebDist, corePkg),
        fetchOpts,
      );
      stagedPackages.push(corePkg);
    }
  }

  let onboardingLoadDir = destFor(appPluginsDir, webDistDir, onboardingPkg);
  if (onboardingNeedsFetch) {
    const incomingOnboardingDir = destFor(incomingAppPlugins, incomingWebDist, onboardingPkg);
    await fetchBootstrapPackage(onboardingPkg, incomingOnboardingDir, fetchOpts);
    stagedPackages.push(onboardingPkg);
    onboardingLoadDir = incomingOnboardingDir;
  }
  const onboardingWorkbenchDir = resolveOnboardingWorkbenchDir(onboardingPkg, onboardingLoadDir);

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
              fetched: remaining.length + ONBOARDING_PREFETCH_PKGS.length,
              name: "Starting PenguinHarness…",
              error: undefined,
            };
            const backupRoot = path.join(
              stageDir,
              `rollback-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            );
            try {
              const markerPath = path.join(cfg.installDir, INSTALLED_MARKER);
              const appPluginsPkgJsonPath = path.join(appPluginsDir, "package.json");
              const webReceiptPath = path.join(cfg.installDir, WEB_INSTALL_RECEIPT);
              const stagedWebPkg = stagedPackages.find((p) => p.role === "web");
              let prevMarker: Buffer | null = null;
              let prevAppPluginsPkgJson: Buffer | null = null;
              let prevWebReceipt: Buffer | null = null;
              let committedWrite = false;
              let undoError: unknown;
              const swapped: Array<{
                livePath: string;
                incomingPath: string;
                backupPath: string | null;
                movedIncoming: boolean;
              }> = [];

              const rollbackSwapped = async (): Promise<void> => {
                await restoreOptionalFile(markerPath, prevMarker);
                await restoreOptionalFile(appPluginsPkgJsonPath, prevAppPluginsPkgJson);
                if (stagedWebPkg !== undefined) {
                  await restoreOptionalFile(webReceiptPath, prevWebReceipt);
                }
                for (let i = swapped.length - 1; i >= 0; i -= 1) {
                  const item = swapped[i]!;
                  if (item.movedIncoming && fs.existsSync(item.livePath)) {
                    await fsp.mkdir(path.dirname(item.incomingPath), { recursive: true });
                    await fsp.rm(item.incomingPath, { recursive: true, force: true });
                    await fsp.rename(item.livePath, item.incomingPath);
                  }
                  if (item.backupPath !== null && fs.existsSync(item.backupPath)) {
                    await fsp.mkdir(path.dirname(item.livePath), { recursive: true });
                    await fsp.rename(item.backupPath, item.livePath);
                  }
                }
                swapped.length = 0;
                await fsp.rm(backupRoot, { recursive: true, force: true }).catch(() => {});
              };

              const ok = await reassemble({
                write: async () => {
                  prevMarker = await readOptionalFile(markerPath);
                  prevAppPluginsPkgJson = await readOptionalFile(appPluginsPkgJsonPath);
                  prevWebReceipt =
                    stagedWebPkg !== undefined ? await readOptionalFile(webReceiptPath) : null;
                  try {
                    for (const [idx, pkg] of stagedPackages.entries()) {
                      const livePath = destFor(appPluginsDir, webDistDir, pkg);
                      const incomingPath = destFor(incomingAppPlugins, incomingWebDist, pkg);
                      const entry = {
                        livePath,
                        incomingPath,
                        backupPath: null as string | null,
                        movedIncoming: false,
                      };
                      swapped.push(entry);
                      if (fs.existsSync(livePath)) {
                        const backupPath = path.join(backupRoot, String(idx));
                        await fsp.mkdir(path.dirname(backupPath), { recursive: true });
                        await fsp.rename(livePath, backupPath);
                        entry.backupPath = backupPath;
                      }
                      await fsp.mkdir(path.dirname(livePath), { recursive: true });
                      await fsp.rename(incomingPath, livePath);
                      entry.movedIncoming = true;
                    }
                    if (stagedWebPkg !== undefined) {
                      await writeWebInstallReceipt(cfg.installDir, stagedWebPkg);
                    }
                    await writeAppPluginsManifest(appPluginsDir, manifestLibraries);
                    await writeInstalledMarker(cfg.installDir, manifestSha256, manifest);
                    committedWrite = true;
                    mode = "full";
                  } catch (err) {
                    mode = "core";
                    await rollbackSwapped().catch((rbErr) => {
                      console.warn(
                        "[install] failed to roll back staged install state after write error:",
                        rbErr,
                      );
                    });
                    throw err;
                  }
                },
                undo: async () => {
                  mode = "core";
                  if (!committedWrite) return;
                  committedWrite = false;
                  try {
                    await rollbackSwapped();
                  } catch (err) {
                    undoError = err;
                    console.warn(
                      `[install] failed to restore previous install state after aborted promotion:`,
                      err,
                    );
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
              await fsp.rm(backupRoot, { recursive: true, force: true }).catch(() => {});
              await fsp.rm(incomingRoot, { recursive: true, force: true }).catch(() => {});
              await pruneRetiredAppPlugins(appPluginsDir, manifest).catch(() => {});
              status = { ...status, phase: "ready", name: "PenguinHarness is ready" };
              break;
            } catch (err) {
              await fsp.rm(backupRoot, { recursive: true, force: true }).catch(() => {});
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
