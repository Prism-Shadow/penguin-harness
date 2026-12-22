/**
 * Docs sync as a packaged library plugin (`@prismshadow/penguin-library-docs`):
 * provides `DocsModule` (`DocsSync` service and `DocsModule.entries` contribution slot)
 * over the host's runtime capabilities.
 */
import type { ClassCtx, Resources } from "@prismshadow/penguin-core/kernel";
import { Interface, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";
import { createDocsSync } from "./docs-sync.js";
import type { DocsSync } from "./types.js";

/** Host locator port providing the data root and server package directory (`DocsBundleLocator` in `RuntimeModule` satisfies this structurally). */
@Interface()
export abstract class DocsPluginLocator {
  abstract dataRoot(): string;
  abstract serverPackageDir(): string | null;
}

/** Host HMR port providing the cross-generation resource registry and active assets directory (`Hmr` in `RuntimeModule` satisfies this structurally). */
@Interface()
export abstract class DocsPluginHmr {
  abstract resources: Resources;
  abstract assetsDir(): string | null;
}

/** Host log port (`Log` in `RuntimeModule` satisfies this structurally). */
@Interface()
export abstract class DocsPluginLog {
  abstract line(text: string): void;
}

/**
 * Provides the `DocsSync` service and hosts the `DocsModule.entries` slot for booted plugin
 * documentation directories.
 */
@Module({ name: "DocsModule" })
export class DocsModule {
  @Use() private readonly locator!: DocsPluginLocator;
  @Use() private readonly hmr!: DocsPluginHmr;
  @Use() private readonly library!: PluginLibrary;
  @Use() private readonly log!: DocsPluginLog;
  @Provide() docsSync!: DocsSync;

  setup(ctx: ClassCtx) {
    let disposed = false;
    ctx.effect(() => {
      disposed = true;
    });
    const locator = this.locator;
    this.docsSync = createDocsSync({
      config: {
        get root() {
          return locator.dataRoot();
        },
      },
      hmr: this.hmr,
      library: this.library,
      log: this.log,
      serverPackageDir: () => locator.serverPackageDir(),
      contributed: ctx.contributions.entries ?? [],
      isDisposed: () => disposed,
    });
  }
}

export default { modules: [DocsModule] } satisfies Plugin;
