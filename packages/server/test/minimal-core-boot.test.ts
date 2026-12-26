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
import { readPluginsLock } from "@prismshadow/penguin-library-plugin/plugins-lock";
import { applySchemas } from "@prismshadow/penguin-library-db";
import { PROJECTS_SCHEMA } from "@prismshadow/penguin-library-project";
import type { Auth, Users } from "@prismshadow/penguin-library-auth";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { HmrHost } from "@prismshadow/penguin-hmr";
import { bootAppDeps, createApp } from "../src/app.js";
import { resolveServerConfig } from "../src/config.js";
import { pendingInitialProjectPath } from "../src/pending-initial-project.js";
import {
  APP_PLUGINS_DIR,
  packagedPlatform,
  PlatformIface,
  platformImpl,
  type PlatformApi,
} from "../src/hmr/platform.js";
import type { ReassemblyChange } from "../src/hmr/capabilities.js";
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
                  {
                    id: "OnboardingProbeRoutes.routes",
                    prefix: "/api/onboarding",
                    auth: "user",
                    order: 50,
                  },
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

      // 1. Real AuthService works with ZERO edits to library/auth; CoreInitialProjectHook persists
      //    only the seeded admin identity for deferred initial Project creation.
      const auth = deps.tree.api<Auth>("IdentityModule", "Auth");
      const users = deps.tree.api<Users>("IdentityModule", "Users");
      const pendingPath = pendingInitialProjectPath(root);

      // Failure control: if Core cannot persist the handoff marker, seedAdmin() rolls back admin.
      await fs.mkdir(pendingPath);
      await expect(auth.seedAdmin()).rejects.toThrow();
      expect(users.count()).toBe(0);
      expect(
        (await fs.readdir(root)).filter(
          (f) => f.includes("pending-initial-project") && f !== "pending-initial-project.json",
        ),
      ).toEqual([]);
      await fs.rmdir(pendingPath);

      await auth.seedAdmin();
      expect((await fs.stat(pendingPath)).mode & 0o777).toBe(0o600);
      const pendingRaw = await fs.readFile(pendingPath, "utf8");
      const pending = JSON.parse(pendingRaw) as Record<string, unknown>;
      expect(Object.keys(pending).sort()).toEqual(["createdAt", "isAdmin", "userId", "version"]);
      expect(pending.version).toBe(1);
      expect(pending.userId).toBe("admin");
      expect(pending.isAdmin).toBe(true);
      expect(typeof pending.createdAt).toBe("string");
      await expect(fs.stat(path.join(root, "projects", "default_project"))).rejects.toThrow();

      // Re-running seedAdmin() in Core leaves the pending marker untouched.
      await auth.seedAdmin();
      expect(await fs.readFile(pendingPath, "utf8")).toBe(pendingRaw);

      const firstLoginToken = auth.mintFirstLogin();
      expect(firstLoginToken).toBeTruthy();

      // 2. Real /api/version enforces auth before claim, and plugins.lock is deferred until full promotion
      expect((await app.request("/api/version")).status).toBe(401);
      expect(await readPluginsLock(root)).toBeNull();

      // 3. Real /api/auth/claim sets real HttpOnly session cookie and redirects to /
      const claim = await app.request(
        `/api/auth/claim?token=${encodeURIComponent(firstLoginToken!)}`,
        { redirect: "manual" },
      );
      expect(claim.status).toBe(302);
      expect(claim.headers.get("location")).toBe("/");
      const cookie = cookieFrom(claim);
      expect((await app.request("/api/version", { headers: { cookie } })).status).toBe(200);

      // 4. Standard plugin route via PluginHost + HttpModule.routes enforces real cookie auth
      expect((await app.request("/api/onboarding/status")).status).toBe(401);
      const statusRes = await app.request("/api/onboarding/status", {
        headers: { cookie },
      });
      expect(statusRes.status).toBe(200);
      expect(await statusRes.json()).toEqual({ ok: true, user: "admin" });

      // 4b. Full-server admin endpoints stay absent in Core (no Projects/Settings/PluginConfig)
      for (const adminPath of [
        "/api/admin/users",
        "/api/admin/settings",
        "/api/admin/plugin-config",
      ]) {
        expect((await app.request(adminPath, { headers: { cookie } })).status).toBe(404);
      }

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
      const lock = await readPluginsLock(root);
      expect(lock).not.toBeNull();
      expect(lock!.plugins.length).toBeGreaterThanOrEqual(allLibs.length);

      // 7. Full PlatformModule is now live — exact same session cookie signs into /api/me!
      const meRes = await app.request("/api/me", { headers: { cookie } });
      expect(meRes.status).toBe(200);
      const meBody = (await meRes.json()) as {
        user: { userId: string; passwordIsInitial: boolean };
      };
      expect(meBody.user.userId).toBe("admin");
      expect(meBody.user.passwordIsInitial).toBe(true);

      // Projects API provisioned default_project from the marker and cleared it; admin APIs respond too.
      const projRes = await app.request("/api/projects", { headers: { cookie } });
      expect(projRes.status).toBe(200);
      const projBody = (await projRes.json()) as { projects: Array<{ projectId: string }> };
      expect(projBody.projects.map((p) => p.projectId)).toEqual(["default_project"]);
      await expect(fs.stat(pendingPath)).rejects.toThrow();
      for (const adminPath of [
        "/api/admin/users",
        "/api/admin/settings",
        "/api/admin/plugin-config",
      ]) {
        expect((await app.request(adminPath, { headers: { cookie } })).status).toBe(200);
      }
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

  it("keeps Onboarding when caller selects coreOnly even with all libraries present, restores it via change.undo() on failed promotion, and promotes on Retry", async () => {
    const work = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-core-retry-"));
    let deps: Awaited<ReturnType<typeof bootAppDeps>> | undefined;
    try {
      const allLibs = libraryPluginPackages(REPO_ROOT);
      const appPluginsDir = path.join(work, APP_PLUGINS_DIR);
      await stageAppPlugins(appPluginsDir, allLibs);

      let mode: "core" | "full" = "core";
      let phase: "booting" | "error" | "ready" = "booting";
      let retryCount = 0;

      const onboardingPlugin = {
        specifier: "@penguinharness/onboarding",
        modules: [
          {
            manifest: parseManifest({
              name: "OnboardingRetryProbeRoutes",
              requires: {},
              provides: {},
              contributes: {
                "HttpModule.routes": [
                  {
                    id: "OnboardingRetryProbeRoutes.routes",
                    prefix: "/api/onboarding",
                    auth: "user",
                    order: 50,
                  },
                ],
              },
              children: [],
            }),
            create() {
              const r = new Hono<AppEnv>();
              r.get("/status", (c) => c.json({ phase, user: c.var.user.userId }));
              r.post("/retry", (c) => {
                if (phase !== "error") return c.json({ error: "not_in_error_state" }, 409);
                retryCount += 1;
                phase = "booting";
                return c.json({ ok: true }, 202);
              });
              return { api: {}, bind: { "OnboardingRetryProbeRoutes.routes": r } };
            },
          } satisfies ModuleDef,
        ],
        replaces: [],
      };

      let reassembleFn: ((change?: ReassemblyChange) => Promise<boolean>) | null = null;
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
              reassembleFn = (change) => r(change);
            }),
        },
      });
      deps = await bootAppDeps(config, [], undefined, undefined, host, undefined, appPluginsDir, {
        required: allLibs.map((p) => p.name),
        coreOnly: () => mode === "core",
        onboardingPlugins: [onboardingPlugin],
      });
      const app = createApp(deps);

      const auth = deps.tree.api<Auth>("IdentityModule", "Auth");
      await auth.seedAdmin();
      const token = auth.mintFirstLogin();
      const claim = await app.request(`/api/auth/claim?token=${encodeURIComponent(token!)}`, {
        redirect: "manual",
      });
      const cookie = cookieFrom(claim);

      // Even though all 21 package.json files are present, caller-selected coreOnly keeps Onboarding mounted.
      expect((await app.request("/api/onboarding/status", { headers: { cookie } })).status).toBe(
        200,
      );

      // Force the first full PlatformModule boot to fail by moving one required package manifest aside.
      const settingPkg = path.join(
        appPluginsDir,
        "@prismshadow",
        "penguin-library-setting",
        "package.json",
      );
      const settingPkgBak = `${settingPkg}.bak`;
      await fs.rename(settingPkg, settingPkgBak);

      const change: ReassemblyChange = {
        write: async () => {
          mode = "full";
        },
        undo: async () => {
          mode = "core";
        },
      };

      const firstPromote = await reassembleFn!(change);
      expect(firstPromote).toBe(false);
      expect(mode).toBe("core");
      phase = "error";

      // Same listener/app/cookie still serves Onboarding and accepts same-origin Retry after rollback.
      const statusAfterFail = await app.request("/api/onboarding/status", { headers: { cookie } });
      expect(statusAfterFail.status).toBe(200);
      expect(await statusAfterFail.json()).toEqual({ phase: "error", user: "admin" });

      const retryRes = await app.request("/api/onboarding/retry", {
        method: "POST",
        headers: { cookie, origin: "http://localhost", "content-type": "application/json" },
        body: "{}",
      });
      expect(retryRes.status).toBe(202);
      expect(retryCount).toBe(1);

      // Restore the missing package manifest, then fail initial Project DB write: promotion must
      // still roll back, keep pending-initial-project.json intact, and keep Onboarding live.
      await fs.rename(settingPkgBak, settingPkg);
      const pendingPath = pendingInitialProjectPath(root);
      applySchemas(deps.db, [PROJECTS_SCHEMA]);
      deps.db.exec(
        "CREATE TRIGGER fail_default_project BEFORE INSERT ON projects WHEN NEW.project_id = 'default_project' BEGIN SELECT RAISE(ABORT, 'injected default project db failure'); END;",
      );
      const dbFailPromote = await reassembleFn!(change);
      expect(dbFailPromote).toBe(false);
      expect(mode).toBe("core");
      expect((await app.request("/api/onboarding/status", { headers: { cookie } })).status).toBe(
        200,
      );
      expect(await fs.readFile(pendingPath, "utf8")).toContain('"userId": "admin"');

      // Drop the DB fault and retry promotion in-place: default_project is created and marker cleared.
      deps.db.exec("DROP TRIGGER fail_default_project;");
      const secondPromote = await reassembleFn!(change);
      expect(secondPromote).toBe(true);
      expect(mode).toBe("full");

      expect((await app.request("/api/onboarding/status", { headers: { cookie } })).status).toBe(
        404,
      );
      await expect(fs.stat(pendingPath)).rejects.toThrow();
      const projRes = await app.request("/api/projects", { headers: { cookie } });
      expect(projRes.status).toBe(200);
      expect(
        ((await projRes.json()) as { projects: Array<{ projectId: string }> }).projects.map(
          (p) => p.projectId,
        ),
      ).toEqual(["default_project"]);
      const meRes = await app.request("/api/me", { headers: { cookie } });
      expect(meRes.status).toBe(200);
    } finally {
      try {
        deps?.hmr.dispose();
        deps?.channels.dispose();
        deps?.db.close();
      } catch {}
      await fs.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  });
});
