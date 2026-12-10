/**
 * Admin routes: the users group moved to the auth domain library
 * (@prismshadow/penguin-library-auth/admin-routes, services+routes restack S14); the
 * settings and plugin-config groups stay in the server (they reach the server's proxy and
 * plugin-host capabilities). This file keeps the @Component that composes the three groups
 * into the platform tree and re-exports the moved users group for the server's own import
 * paths.
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { Desktop, Proxy } from "../../hmr/capabilities.js";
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
import { rejectInDesktopMode } from "./desktop.js";
import type { DesktopService } from "@prismshadow/penguin-library-setting/desktop-service";
import type { Admin } from "@prismshadow/penguin-library-auth";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { adminUsersRoutes } from "@prismshadow/penguin-library-auth/admin-routes";

export {
  adminUsersRoutes,
  type AdminUsersResponse,
  type AdminUserCreateResponse,
  type AdminRouteDeps,
} from "@prismshadow/penguin-library-auth/admin-routes";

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
  @Use() private readonly desktop!: Desktop;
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
    this.usersRoutes = adminUsersRoutes({
      adminService: this.admin,
      desktop: this.desktop.current() as DesktopService | null,
      rejectInDesktopMode,
    });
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
