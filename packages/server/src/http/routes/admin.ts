/**
 * Admin routes: user management (`GET|POST /api/admin/users`,
 * `POST /api/admin/users/:userId/password`, `DELETE /api/admin/users/:userId`) composed
 * beside the settings and plugin-config groups under `/api/admin`. Only the built-in admin
 * can use these (403 for non-admins), on every server — the desktop app's included.
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { Proxy } from "../../hmr/capabilities.js";
import { adminSettingsRoutes } from "@prismshadow/penguin-library-setting/admin-settings-routes";
import { adminPluginConfigRoutes } from "@prismshadow/penguin-library-plugin/routes/admin-plugin-config";
import { PluginConfigAdmin } from "@prismshadow/penguin-library-plugin/config-page";
import { pluginHostFrom, pluginPackageDisplayOf } from "@prismshadow/penguin-library-plugin/host";
import { normalizeProxyUrl } from "../../net/proxy.js";
import {
  PROXY_PROBE_TARGETS,
  probeProxyReachabilityOf,
  proxyProbeTarget,
} from "../../services/proxy-probe.js";
import type { Admin } from "@prismshadow/penguin-library-principal";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { pathParam, readJson, requireString } from "@prismshadow/penguin-library-http/validate";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { AdminUserCreateResponse, AdminUsersResponse } from "../../api/types.js";

function adminUsersRoutes(adminService: Admin): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(403, "admin_required", "Only an admin can perform this operation.");
    }
    await next();
  });

  app.get("/", (c) => {
    return c.json({ users: adminService.listUsers() } satisfies AdminUsersResponse);
  });

  app.post("/", async (c) => {
    const body = await readJson(c);
    const userId = requireString(body, "userId", { label: "userId" });
    const password = requireString(body, "password", { label: "password" });
    const user = await adminService.createUser(userId, password, c.var.byPerson !== true);
    return c.json({ user } satisfies AdminUserCreateResponse, 201);
  });

  app.post("/:userId/password", async (c) => {
    const body = await readJson(c);
    const password = requireString(body, "password", { label: "password" });
    await adminService.resetPassword(pathParam(c, "userId"), password, c.var.byPerson !== true);
    return c.body(null, 204);
  });

  app.delete("/:userId", async (c) => {
    await adminService.deleteUser(pathParam(c, "userId"), c.var.byPerson === true);
    return c.body(null, 204);
  });

  return app;
}

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "admin-api.users",
        prefix: "/api/admin/users",
        auth: "user",
        order: 30,
      },
      {
        id: "admin-api.settings",
        prefix: "/api/admin/settings",
        auth: "user",
        order: 40,
      },
      {
        id: "admin-api.plugin-config",
        prefix: "/api/admin/plugin-config",
        auth: "user",
        order: 45,
      },
    ],
  },
})
export class AdminRoutes {
  @Use() private readonly admin!: Admin;
  @Use() private readonly proxy!: Proxy;
  @Use() private readonly settings!: Settings;
  @Use() private readonly pluginConfigAdmin!: PluginConfigAdmin;
  @Bind("admin-api.users") usersRoutes!: Hono<AppEnv>;
  @Bind("admin-api.settings") settingsRoutes!: Hono<AppEnv>;
  @Bind("admin-api.plugin-config") pluginConfigRoutes!: Hono<AppEnv>;
  setup({ resources }: ClassCtx) {
    this.pluginConfigRoutes = adminPluginConfigRoutes(this.pluginConfigAdmin, {
      // The host is claimed per request: the plugins of this generation are recorded after setup.
      icon: (plugin) => pluginPackageDisplayOf(pluginHostFrom(resources), plugin).icon,
    });
    this.usersRoutes = adminUsersRoutes(this.admin);
    this.settingsRoutes = adminSettingsRoutes({
      proxyControl: (settings) => this.proxy.apply(settings),
      serverSettingsRepo: this.settings,
      // The moved group's server-side values: the proxy address normalizer and the
      // reachability probe live in server packages this library cannot depend on.
      normalizeProxyUrl,
      proxyProbeTargets: PROXY_PROBE_TARGETS,
      proxyProbeTarget,
      probeProxyReachabilityOf,
    });
  }
}
