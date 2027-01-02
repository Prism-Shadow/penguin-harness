import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { Hono } from "hono";
import { parseManifest, type ModuleDef } from "@prismshadow/penguin-core/kernel";
import { containedFile } from "@prismshadow/penguin-library-http/contained-file";
import type { LoadedPlugin } from "@prismshadow/penguin-library-plugin/host";
import type { ReleaseApplication } from "@prismshadow/penguin-library-plugin/release";
import type { Workbench } from "@prismshadow/penguin-library-workbench/page";
import {
  workbenchApiRouter,
  workbenchUiEntryPath,
} from "@prismshadow/penguin-library-workbench/routes";

/** Serve the release entry until the full platform replaces the core. */
export function releaseWorkbench(app: ReleaseApplication): LoadedPlugin {
  const prefix = "/api/workbenches/" + basename(app.dir);
  const routes: ModuleDef = {
    manifest: parseManifest({
      name: "ReleaseWorkbench",
      requires: { workbench: { iface: "penguin#Workbench" } },
      provides: {},
      contributes: {
        "HttpModule.routes": [
          { id: "ReleaseWorkbench.api", prefix: prefix + "/api", auth: "user", order: 50 },
          { id: "ReleaseWorkbench.page", prefix: "/", auth: "none", order: 950 },
        ],
      },
      children: [],
    }),
    async create(ctx) {
      const page = await (ctx.use.workbench as Workbench).open(app.dir, {
        createHost: () => ({ getState: app.getState, setState: app.setState }),
      });
      ctx.effect(() => page.dispose());
      const entry = workbenchUiEntryPath(page);
      const file = entry && (await containedFile(page.dir, entry));
      if (!file) throw new Error("Release Workbench has no UI entry");
      const html = await readFile(file, "utf8");
      const ui = new Hono();
      const url = prefix + "/" + entry;
      ui.get("/", (c) => c.redirect(url));
      ui.get(url, (c) => c.html(html, { headers: { "cache-control": "no-store" } }));
      return {
        api: {},
        bind: {
          "ReleaseWorkbench.api": workbenchApiRouter(page, prefix + "/api"),
          "ReleaseWorkbench.page": ui,
        },
      };
    },
  };
  return { specifier: app.specifier, modules: [routes], replaces: [] };
}
