/**
 * Node test module for `library/plugin`.
 *
 * Contributes the real plugin library, system-app, config, and index modules, and owns the
 * `NpmPluginPackages` system-edge replacement so tests never invoke npm. Kept free of
 * React/DOM/web imports; the web half lives in `test/web-testing.ts`.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { PluginConfigPage } from "../src/config-page.js";
import { PluginConfigProvider } from "../src/config.js";
import { PluginLibraryModule } from "../src/library-module.js";
import type { PluginPackages } from "../src/mechanisms.js";
import { NpmPluginPackages } from "../src/packages.js";
import { PluginIndexModule } from "../src/plugin.js";
import { SystemAppModule } from "../src/system-app-modules.js";

/** Options understood by {@link PluginTestModule} when composing edge replacements. */
export interface PluginTestOptions {
  /** Test double: how plugin packages reach the data root's prefix, so a test never runs npm. */
  pluginPackages?: PluginPackages;
}

@Module()
export class PluginTestModule {
  @Bind("default") readonly default: TestEnricher<PluginTestOptions> = {
    domain: "library/plugin",
    modules: [
      PluginLibraryModule,
      SystemAppModule,
      PluginConfigProvider,
      PluginConfigPage,
      PluginIndexModule,
    ],
    edgeReplacements: (opts) =>
      opts.pluginPackages !== undefined ? [[NpmPluginPackages, opts.pluginPackages]] : [],
  };
}
