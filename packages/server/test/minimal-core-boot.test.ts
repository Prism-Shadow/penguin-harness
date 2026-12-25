/**
 * Verifies that after stacking the decoupling PRs (#2242 -> #2243 -> #2021 -> #2022 -> M1 -> M2),
 * the REAL PenguinHarness boots cleanly with ONLY `@prismshadow/penguin-library-db` installed
 * (zero edits to `packages/hmr` or `library/auth`, zero `standalone.ts` workbench runner):
 *
 * 1. Real AuthService + /api/auth/claim signs the browser in with a real HttpOnly cookie.
 * 2. A standard plugin loaded via PluginHost serves an authenticated route on HttpModule.routes.
 * 3. Real /api/hmr/* routes are already live.
 * 4. Once the remaining 20 libraries arrive on disk, existing `reassemble()` promotes in-place
 *    to the full PlatformModule — and the exact same session cookie already authenticates /api/me!
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import type { ModuleDef } from "@prismshadow/penguin-core/kernel";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { Auth } from "@prismshadow/penguin-library-auth";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { HmrHost } from "@prismshadow/penguin-hmr";
import { bootAppDeps, createApp } from "../src/app.js";
import { resolveServerConfig } from "../src/config.js";
import {
  APP_PLUGINS_DIR,
  packagedPlatform,
  PlatformIface,
  platformImpl,
  type PlatformApi,
} from "../src/hmr/platform.js";
import { libraryPluginPackages, stageAppPlugins } from "../../../scripts/lib/app-plugins.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie");
  if (!raw) throw new Error("expected Set-Cookie header");
  return raw.split(";")[0]!;
}

describe("minimal real Harness core boot -> in-place reassemble", { timeout: 60_000 }, () => {
  it("boots real Harness with only library-db, authenticates via /api/auth/claim, serves plugin routes, then promotes via reassemble()", async () => {
    const work = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-minimal-core-"));
    const prevEnv = process.env.PENGUIN_ALLOW_CORE_BOOT;
    process.env.PENGUIN_ALLOW_CORE_BOOT = "1";
    let deps: Awaited<ReturnType<typeof bootAppDeps>> | undefined;
    try {
      const allLibs = libraryPluginPackages(REPO_ROOT);
      const dbOnly = allLibs.filter((p) => p.name === "@prismshadow/penguin-library-db");
      expect(dbOnly).toHaveLength(1);
      const appPluginsDir = path.join(work, APP_PLUGINS_DIR);
      await stageAppPlugins(appPluginsDir, dbOnly);

      const pluginHost = new PluginHost();
      pluginHost.use({
        specifier: "@penguinharness/onboarding",
        modules: [
          {
            manifest: parseManifest({
              name: "OnboardingProbeRoutes",
              requires: {},
              provides: {},
              contributes: {
                "HttpModule.routes": [
                  { id: "OnboardingProbeRoutes.routes", prefix: "/api/onboarding", auth: "user", order: 50 },
                ],
              },
              children: [],
            }),
            create() {
              const r = new Hono<AppEnv>();
              r.get("/status", (c) => c.json({ ok: true, user: c.var.user.userId }));
              return { api: {}, bind: { "OnboardingProbeRoutes.routes": r } };
            },
          } satisfies ModuleDef,
        ],
        replaces: [],
      });

      let reassembleFn: (() => Promise<boolean>) | null = null;
      const root = path.join(work, "home");
      await fs.mkdir(root, { recursive: true });
      const config = {
        ...resolveServerConfig({ PENGUIN_HOME: root }),
        root,
        dbPath: path.join(root, "web.db"),
        webDist: path.join(work, "no-web-yet"),
        seedAdminPassword: null,
      };
      const host = new HmrHost<PlatformApi>(root, {
        ...packagedPlatform,
        iface: PlatformIface,
        impl: {
          create: (ctx, context, children) =>
            platformImpl.create(ctx, context, children, (r) => {
              reassembleFn = () => r();
            }),
        },
      });
      deps = await bootAppDeps(config, [], undefined, pluginHost, host, undefined, appPluginsDir);
      const app = createApp(deps);

      // 1. Real AuthService works with ZERO edits to library/auth
      const auth = deps.tree.api<Auth>("IdentityModule", "Auth");
      await auth.seedAdmin();
      const firstLoginToken = auth.mintFirstLogin();
      expect(firstLoginToken).toBeTruthy();

      // 2. Real /api/health works
      const health = await app.request("/api/health");
      expect(health.status).toBe(200);

      // 3. Real /api/auth/claim sets real HttpOnly session cookie and redirects to /
      const claim = await app.request(
        `/api/auth/claim?token=${encodeURIComponent(firstLoginToken!)}`,
        { redirect: "manual" },
      );
      expect(claim.status).toBe(302);
      expect(claim.headers.get("location")).toBe("/");
      const cookie = cookieFrom(claim);

      // 4. Standard plugin route via PluginHost + HttpModule.routes enforces real cookie auth
      expect((await app.request("/api/onboarding/status")).status).toBe(401);
      const statusRes = await app.request("/api/onboarding/status", {
        headers: { cookie },
      });
      expect(statusRes.status).toBe(200);
      expect(await statusRes.json()).toEqual({ ok: true, user: "admin" });

      // 5. Real /api/hmr/* endpoint is already live with zero edits to packages/hmr
      const probeRes = await app.request("/api/hmr/assets/probe", {
        method: "POST",
        headers: {
          cookie,
          "content-type": "application/json",
          origin: "http://localhost",
        },
        body: JSON.stringify({ hashes: [] }),
      });
      expect(probeRes.status).toBe(200);
      expect(await probeRes.json()).toEqual({ missing: [] });

      // 6. Stage all 21 real libraries on disk and promote in-place via existing reassemble()
      await stageAppPlugins(appPluginsDir, allLibs);
      expect(reassembleFn).not.toBeNull();
      const promoted = await reassembleFn!();
      expect(promoted).toBe(true);

      // 7. Full PlatformModule is now live — exact same session cookie signs into /api/me!
      const meRes = await app.request("/api/me", { headers: { cookie } });
      expect(meRes.status).toBe(200);
      const meBody = (await meRes.json()) as { user: { userId: string; passwordIsInitial: boolean } };
      expect(meBody.user.userId).toBe("admin");
      expect(meBody.user.passwordIsInitial).toBe(true);

      // Projects API (from newly mounted ProjectsModule) also responds with the same cookie
      const projRes = await app.request("/api/projects", { headers: { cookie } });
      expect(projRes.status).toBe(200);
    } finally {
      if (prevEnv === undefined) delete process.env.PENGUIN_ALLOW_CORE_BOOT;
      else process.env.PENGUIN_ALLOW_CORE_BOOT = prevEnv;
      try {
        deps?.hmr.dispose();
        deps?.channels.dispose();
        deps?.db.close();
      } catch {}
      await fs.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  });
});
