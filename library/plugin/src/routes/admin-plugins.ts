/**
 * The administrator's server-wide plugin verbs (05 「插件库」 「安装模型」), whatever Projects they
 * belong to:
 *
 *   GET    /api/admin/plugins/holders?package=…   who would lose it (the confirm's list)
 *   DELETE /api/admin/plugins?package=…           uninstall it from every Agent here, then from
 *                                                 this server (services/plugin-server-uninstall.ts)
 *
 * Both take a person's sign-in: the local API token every Agent's shell holds may not uninstall a
 * plugin from every other Agent.
 */
import { Hono } from "hono";
import type { PluginHoldersResponse, PluginServerUninstallResponse } from "../types.js";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { requireHuman } from "@prismshadow/penguin-library-auth/middleware";
import { PACKAGE_NAME } from "../loader.js";
import type { PluginServerUninstall } from "../plugin-server-uninstall.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";

export function adminPluginRoutes(service: PluginServerUninstall): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(403, "admin_required", "Only an admin can perform this operation.");
    }
    await next();
  });
  const packageOf = (value: string | undefined): string => {
    const name = (value ?? "").trim();
    if (!PACKAGE_NAME.test(name)) {
      throw new HttpError(400, "bad_request", "package must be an npm package name.");
    }
    return name;
  };
  app.get("/holders", async (c) => {
    requireHuman(c);
    return c.json(
      (await service.holders(packageOf(c.req.query("package")))) satisfies PluginHoldersResponse,
    );
  });
  app.delete("/", async (c) => {
    requireHuman(c);
    const pkg = packageOf(c.req.query("package"));
    return c.json(
      (await service.uninstall(pkg, c.var.user.userId)) satisfies PluginServerUninstallResponse,
    );
  });
  return app;
}
