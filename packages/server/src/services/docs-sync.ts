/**
 * Server assembly module for `$PENGUIN_HOME/docs` hot-updates (`DocsModule`).
 *
 * Hosts the `DocsModule.entries` contribution slot (declared via `DocsSyncSlots`) so booted
 * server-module plugins contribute their pre-generated `docs/` directories directly through the
 * kernel; all sync logic lives in `@prismshadow/penguin-library-docs`.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import { createDocsSync, DocsSync } from "@prismshadow/penguin-library-docs";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";
import type { Config, Hmr, Log } from "../hmr/capabilities.js";

export {
  collectActivePlugins,
  createDocsSync,
  DocsSync,
  docsSyncSettled,
  pluginSlugOf,
  resolveContributedPluginDocs,
  resolveDocsBundleDir,
  syncHomeDocs,
} from "@prismshadow/penguin-library-docs";
export type {
  ActivePluginRecord,
  DocsSyncPorts,
  DocsSyncResult,
  DocsSyncSlots,
} from "@prismshadow/penguin-library-docs";

function serverPackageDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.basename(here) === "services"
    ? path.resolve(here, "../..")
    : path.resolve(here, "..");
}

/**
 * Provides the `DocsSync` service and hosts the `DocsModule.entries` slot for booted plugin
 * documentation directories.
 */
@Module({ name: "DocsModule" })
export class DocsModule {
  @Use() private readonly config!: Config;
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly library!: PluginLibrary;
  @Use() private readonly log!: Log;
  @Provide() docsSync!: DocsSync;

  setup(ctx: ClassCtx) {
    let disposed = false;
    ctx.effect(() => {
      disposed = true;
    });
    this.docsSync = createDocsSync({
      config: this.config,
      hmr: this.hmr,
      library: this.library,
      log: this.log,
      serverPackageDir,
      contributed: ctx.contributions.entries ?? [],
      isDisposed: () => disposed,
    });
  }
}
