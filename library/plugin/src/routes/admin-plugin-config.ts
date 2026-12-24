/**
 * Admin plugin-configuration routes (admin only, 403 for non-admins):
 * GET /api/admin/plugin-config — every declared settings group, its schema and its values
 * (secrets masked); PUT /api/admin/plugin-config { name, values } — one group's update,
 * validated against its schema (see plugin/config.ts applyUpdate), stored, and handed to the
 * declaring module's watchers so it applies without a restart; POST
 * /api/admin/plugin-config/action { name, action } — runs one group's action (what a deployment
 * must DO on the machine, like creating the Windows sandbox's local accounts) and answers what
 * happened, together with the groups as they stand afterwards; GET
 * /api/admin/plugin-config/icon?plugin=<specifier> — a loaded plugin's icon, which an entry names
 * (`pluginIcon`) for the page of a plugin the plugin library does not list.
 *
 * Both writes take a person's sign-in (requireHuman, 403 `human_required`): the local API token
 * every Agent's shell holds may read the settings but never change them or run their actions —
 * otherwise an Agent could loosen its own sandbox or switch on a plugin's riskier powers. This
 * narrows the token; it is not a boundary (see requireHuman).
 */
import { Hono } from "hono";
import type { IconImage } from "@prismshadow/penguin-core";
import type { PluginConfigActionResponse, PluginConfigEntry } from "../types.js";
import { requireHuman } from "@prismshadow/penguin-library-auth/middleware";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { PluginConfigError } from "../config.js";
import type { PluginConfigAdmin } from "../config-page.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { iconResponse } from "@prismshadow/penguin-library-http/icon-response";
import { badRequest, readJson, requireString } from "@prismshadow/penguin-library-http/validate";

/** GET / PUT /api/admin/plugin-config's answer: every declared group as it stands. */
export interface PluginConfigResponse {
  plugins: PluginConfigEntry[];
}

/**
 * PUT /api/admin/plugin-config — one group's update. Every named field is validated
 * against its type; an omitted field keeps its stored value; a secret sent as the masked
 * value keeps the stored one, and `null` or `""` clears any field. 400 `plugin_config_invalid`
 * on a value that does not fit or a required field left empty, or the field's own
 * `patternErrorCode` on one outside its pattern, both with the `field` (and that `value`) in
 * `details`; 404 `plugin_config_unknown` for a name no group answers to.
 */
export interface PluginConfigUpdateRequest {
  name: string;
  values: Record<string, unknown>;
}

export interface PluginConfigRouteDeps {
  /** A loaded plugin's icon by its specifier; undefined when it is not loaded or has none. */
  icon?: (plugin: string) => IconImage | undefined;
}

export function adminPluginConfigRoutes(
  store: PluginConfigAdmin,
  deps: PluginConfigRouteDeps = {},
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(403, "admin_required", "Only an admin can perform this operation.");
    }
    await next();
  });

  app.get("/", (c) => c.json({ plugins: store.describe() } satisfies PluginConfigResponse));

  app.get("/icon", (c) => {
    const plugin = c.req.query("plugin");
    if (plugin === undefined || plugin === "") throw badRequest("plugin is required.");
    return iconResponse(deps.icon?.(plugin));
  });

  app.put("/", async (c) => {
    requireHuman(c);
    const body = await readJson(c);
    const name = requireString(body, "name", { minLen: 1, maxLen: 214 });
    const values = (body as { values?: unknown }).values;
    if (values === null || typeof values !== "object" || Array.isArray(values)) {
      throw badRequest("values must be an object of fields.");
    }
    try {
      await store.set(name, values as Record<string, unknown>);
    } catch (err) {
      if (err instanceof PluginConfigError) {
        if (err.field === null) throw new HttpError(404, "plugin_config_unknown", err.message);
        throw new HttpError(400, err.code, err.message, undefined, {
          field: err.field,
          ...(err.value !== undefined ? { value: err.value } : {}),
        });
      }
      throw err;
    }
    return c.json({ plugins: store.describe() } satisfies PluginConfigResponse);
  });

  app.post("/action", async (c) => {
    requireHuman(c);
    const body = await readJson(c);
    const name = requireString(body, "name", { minLen: 1, maxLen: 214 });
    const action = requireString(body, "action", { minLen: 1, maxLen: 214 });
    try {
      const result = await store.run(name, action);
      return c.json({ ...result, plugins: store.describe() } satisfies PluginConfigActionResponse);
    } catch (err) {
      if (err instanceof PluginConfigError) {
        throw new HttpError(404, "plugin_config_unknown", err.message);
      }
      throw err;
    }
  });

  return app;
}
