/**
 * Clean M3 manifest installer:
 * 1. Stages `@prismshadow/penguin-library-db` via `@prismshadow/penguin-library-plugin`.
 * 2. Boots the REAL PenguinHarness (`CorePlatformModule`) with `@penguinharness/onboarding`
 *    loaded through real `PluginHost`, real `AuthService` (`/api/auth/claim`), and real `HmrHost`.
 * 3. Downloads and verifies all remaining pinned packages (`library`, `web`, `plugin`, `asset`),
 *    pausing on error until the user clicks Retry in the Onboarding UI.
 * 4. Clears the temporary onboarding plugin and promotes in-place via existing `reassemble()` —
 *    keeping the exact same listener, DB, and authenticated `HttpOnly` session cookie!
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { serve } from "@hono/node-server";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import { HmrHost } from "@prismshadow/penguin-hmr";
import type { Auth } from "@prismshadow/penguin-library-auth";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import { PluginHost, type LoadedPlugin } from "@prismshadow/penguin-library-plugin/host";
import { attachTerminalWebSocket } from "@prismshadow/penguin-library-terminal/ws";
import { bootAppDeps, createApp } from "../app.js";
import { resolveServerConfig } from "../config.js";
import { HMR_TEST_PLUGINS_RESOURCE_ID } from "../hmr/capabilities.js";
import { liveNode } from "../hmr/live-node.js";
import {
  APP_PLUGINS_DIR,
  packagedPlatform,
  PlatformIface,
  platformImpl,
  type PlatformApi,
} from "../hmr/platform.js";
import { attachUpgradeSeam, platformUpgradeDeps } from "../hmr/upgrade-seam.js";
import { fetchAndExtractPackage } from "./fetch.js";
import { parseReleaseManifest, type ReleaseManifest, type ReleasePackage } from "./manifest.js";

const CORE_DB_PKG = "@prismshadow/penguin-library-db";

export interface OnboardingStatus {
  phase: "installing" | "error" | "booting" | "ready";
  fetched: number;
  total: number;
  name: string;
  registry: string;
  homePath: string;
  error?: string;
}

export interface OnboardingController {
  getStatus(): OnboardingStatus;
  requestRetry(): Promise<boolean> | boolean;
}

export interface ManifestInstallOptions {
  manifest: ReleaseManifest | unknown;
  registry: string;
  homeDir: string;
  installDir: string;
  /** Standard plugin factory (e.g. `createOnboardingRuntimePlugin` from `@penguinharness/onboarding`). */
  createOnboardingPlugin: (controller: OnboardingController) => LoadedPlugin;
  host?: string;
  port?: number;
  fetchImpl?: typeof fetch;
  /** Optional delay (ms) between package fetches for demos/visual pacing. */
  paceMs?: number;
  /** Called right after real CorePlatformModule is listening with the real claim URL. */
  onReadyForOnboarding?: (info: { baseUrl: string; claimUrl: string; port: number }) => void;
  /** Called after in-place promotion to full PlatformModule completes. */
  onPromoted?: (info: { baseUrl: string; port: number }) => void;
}

export interface LiveManifestInstall {
  readonly port: number;
  readonly baseUrl: string;
  readonly claimUrl: string;
  readonly completed: Promise<void>;
  getStatus(): OnboardingStatus;
  close(): Promise<void>;
}

function appPluginDest(appPluginsDir: string, pkgName: string): string {
  return path.join(appPluginsDir, ...pkgName.split("/"));
}

async function ensureAppPluginsManifest(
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

export async function startManifestInstall(
  opts: ManifestInstallOptions,
): Promise<LiveManifestInstall> {
  const manifest = parseReleaseManifest(opts.manifest);
  const hostAddr = opts.host ?? "127.0.0.1";
  const stageDir = path.join(opts.installDir, ".stage");
  const appPluginsDir = path.join(opts.installDir, APP_PLUGINS_DIR);
  const webDistDir = path.join(opts.installDir, "web-dist");
  await fsp.mkdir(opts.homeDir, { recursive: true });
  const manifestLibraries = manifest.packages.filter((p) => p.role === "library");
  await ensureAppPluginsManifest(appPluginsDir, manifestLibraries);

  // 1. Ensure `@prismshadow/penguin-library-db` is present so real CorePlatformModule can boot.
  const dbPkg = manifest.packages.find((p) => p.name === CORE_DB_PKG);
  if (!dbPkg) {
    throw new Error(`Release manifest must include ${CORE_DB_PKG}`);
  }
  const dbDest = appPluginDest(appPluginsDir, dbPkg.name);
  if (!fs.existsSync(path.join(dbDest, "package.json"))) {
    await fetchAndExtractPackage(dbPkg, dbDest, {
      registry: opts.registry,
      stageDir,
      ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    });
  }

  // Remaining downloadable packages (libraries besides db + web + optional plugins/assets).
  const remaining: ReleasePackage[] = manifest.packages.filter(
    (p) =>
      p.name !== CORE_DB_PKG &&
      (p.role === "library" || p.role === "web" || p.role === "plugin" || p.role === "asset"),
  );

  let status: OnboardingStatus = {
    phase: "installing",
    fetched: 1,
    total: remaining.length + 1,
    name: remaining[0]?.name ?? "",
    registry: opts.registry,
    homePath: opts.homeDir,
  };
  let retryWake: (() => void) | null = null;
  let closed = false;

  const pluginHost = new PluginHost();
  const onboardingPlugin = opts.createOnboardingPlugin({
    getStatus: () => ({ ...status }),
    requestRetry: () => {
      if (status.phase !== "error" || retryWake === null) return false;
      const wake = retryWake;
      retryWake = null;
      status = { ...status, phase: "installing", error: undefined };
      wake();
      return true;
    },
  });
  pluginHost.use(onboardingPlugin);

  // 2. Boot REAL PenguinHarness in minimal-core mode (`CorePlatformModule`).
  const reassembleRef: { current: (() => Promise<boolean>) | null } = { current: null };
  const prevAllowCore = process.env.PENGUIN_ALLOW_CORE_BOOT;
  process.env.PENGUIN_ALLOW_CORE_BOOT = "1";

  const config = {
    ...resolveServerConfig({ PENGUIN_HOME: opts.homeDir }),
    root: opts.homeDir,
    host: hostAddr,
    port: opts.port ?? 0,
    dbPath: path.join(opts.homeDir, "web.db"),
    webDist: webDistDir,
    seedAdminPassword: null,
  };
  const hmrHost = new HmrHost<PlatformApi>(opts.homeDir, {
    ...packagedPlatform,
    iface: PlatformIface,
    impl: {
      create: (ctx, context, children) =>
        platformImpl.create(ctx, context, children, (r) => {
          reassembleRef.current = () => r();
        }),
    },
  });

  const deps = await bootAppDeps(
    config,
    [],
    undefined,
    pluginHost,
    hmrHost,
    undefined,
    appPluginsDir,
  );
  const app = createApp(deps);

  // 3. Seed real admin + mint real one-time /api/auth/claim token (ZERO edits to library/auth).
  const liveAuth = liveNode<Auth>(deps, "IdentityModule", "Auth");
  await liveAuth().seedAdmin();
  const claimToken = liveAuth().mintFirstLogin();
  if (!claimToken) {
    throw new Error("AuthService did not mint a first-login claim token");
  }

  // 4. Bind real HTTP server + real WebSocket upgrade seams on the requested host/port.
  const server = serve({
    fetch: app.fetch,
    hostname: hostAddr,
    port: opts.port ?? 0,
  });
  const log = (line: string) => console.log(line);
  attachTerminalWebSocket(server as http.Server, {
    hmr: deps.hmr,
    ...originRule(deps.config),
    get authService() {
      return liveAuth();
    },
    desktopLink: deps.desktopLink,
    log,
  });
  attachUpgradeSeam(server as http.Server, platformUpgradeDeps(deps.hmr, log));
  await new Promise<void>((resolve, reject) => {
    server.once("listening", () => resolve());
    server.once("error", reject);
  });
  const port = (server.address() as AddressInfo).port;
  config.port = port;
  const publicHost = hostAddr === "127.0.0.1" || hostAddr === "0.0.0.0" ? "localhost" : hostAddr;
  const baseUrl = `http://${publicHost}:${port}`;
  const claimUrl = `${baseUrl}/api/auth/claim?token=${encodeURIComponent(claimToken)}`;
  opts.onReadyForOnboarding?.({ baseUrl, claimUrl, port });

  // 5. Background installation loop with Retry support -> in-place `reassemble()` promotion.
  const completed = (async () => {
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
        if (opts.paceMs && opts.paceMs > 0) {
          await new Promise((r) => setTimeout(r, opts.paceMs));
        }
        if (closed) return;

        const dest =
          pkg.role === "library"
            ? appPluginDest(appPluginsDir, pkg.name)
            : pkg.role === "web"
              ? path.join(opts.installDir, ".web-pkg")
              : path.join(opts.installDir, "packages", ...pkg.name.split("/"));

        try {
          await fetchAndExtractPackage(pkg, dest, {
            registry: opts.registry,
            stageDir,
            ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
          });
          if (pkg.role === "web") {
            const distSrc = fs.existsSync(path.join(dest, "dist", "index.html"))
              ? path.join(dest, "dist")
              : dest;
            await fsp.rm(webDistDir, { recursive: true, force: true });
            await fsp.cp(distSrc, webDistDir, { recursive: true });
          }
          index += 1;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          status = {
            ...status,
            phase: "error",
            name: `${pkg.name}@${pkg.version}`,
            error: message,
          };
          await new Promise<void>((resolve) => {
            retryWake = resolve;
          });
        }
      }

      if (closed) return;
      status = {
        ...status,
        phase: "booting",
        fetched: remaining.length + 1,
        name: "Starting PenguinHarness…",
        error: undefined,
      };
      const pace = opts.paceMs ?? 0;
      if (pace > 0) {
        await new Promise((r) => setTimeout(r, Math.min(pace * 2, 600)));
      }

      // Clear temporary onboarding runtime plugin so full webDist takes over `/` cleanly,
      // then promote CorePlatformModule -> full PlatformModule in-place via existing reassemble()!
      hmrHost.resources.register(HMR_TEST_PLUGINS_RESOURCE_ID, null);
      const reassemble = reassembleRef.current;
      if (reassemble === null) {
        throw new Error("Harness reassemble handle not available");
      }
      const ok = await reassemble();
      if (!ok) {
        throw new Error("Harness failed to promote to full PlatformModule");
      }
      status = {
        ...status,
        phase: "ready",
        name: "PenguinHarness is ready",
      };
      opts.onPromoted?.({ baseUrl, port });
    } finally {
      if (prevAllowCore === undefined) delete process.env.PENGUIN_ALLOW_CORE_BOOT;
      else process.env.PENGUIN_ALLOW_CORE_BOOT = prevAllowCore;
    }
  })();

  return {
    port,
    baseUrl,
    claimUrl,
    completed,
    getStatus: () => ({ ...status }),
    async close() {
      closed = true;
      if (retryWake) {
        const w = retryWake;
        retryWake = null;
        w();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
      try {
        deps.hmr.dispose();
        deps.channels.dispose();
        deps.db.close();
      } catch {}
    },
  };
}
