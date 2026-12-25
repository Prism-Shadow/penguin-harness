/**
 * The administrator's server-wide plugin verbs (05 「插件库」 「安装模型」), whatever Projects they
 * belong to:
 *
 *   GET    /api/admin/plugins/holders?package=…   who would lose it, and the workbench data each
 *                                                 keeps (the confirm's list)
 *   DELETE /api/admin/plugins?package=…[&deleteData=1]
 *                                                 uninstall it from every Agent here, then from
 *                                                 this server (plugin-server-uninstall.ts); the
 *                                                 workbenches' data stays unless deleteData=1
 *
 * Both take a person's sign-in: the local API token every Agent's shell holds may not uninstall a
 * plugin from every other Agent.
 */
import { Hono } from "hono";
import type {
  PluginHoldersResponse,
  PluginServerUninstallResponse,
} from "@prismshadow/penguin-library-plugin/types";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { requireHuman } from "@prismshadow/penguin-library-auth/middleware";
import { PACKAGE_NAME } from "@prismshadow/penguin-library-plugin/loader";
import type { PluginServerUninstall } from "@prismshadow/penguin-library-plugin/plugin-server-uninstall";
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
    const deleteData = c.req.query("deleteData") === "1";
    return c.json(
      (await service.uninstall(pkg, c.var.user.userId, {
        deleteData,
      })) satisfies PluginServerUninstallResponse,
    );
  });
  return app;
}
