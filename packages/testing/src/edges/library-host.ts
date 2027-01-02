/**
 * Configure the plugin library's host across both the Vite module graph copy of `penguin-core`
 * and (when injected workspace packages place a physical snapshot under `.pnpm`) the raw Node
 * loader copy beside `@prismshadow/penguin-library-plugin`.
 */
import {
  useInstalledPluginPrefix,
  useLibraryHost,
  usePreinstallExclusions,
  usePushedPluginLibrary,
} from "@prismshadow/penguin-core";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export function setupLibraryHost(hostDir: string, metaUrl: string): void {
  usePushedPluginLibrary(null);
  useInstalledPluginPrefix(null);
  useLibraryHost(hostDir);
  usePreinstallExclusions([]);

  try {
    const requireOf = createRequire(metaUrl);
    const pluginPackageJson = requireOf.resolve("@prismshadow/penguin-library-plugin/package.json");
    const snapshotRequire = createRequire(pluginPackageJson);
    const nodeCopy = snapshotRequire(
      join(dirname(pluginPackageJson), "..", "penguin-core", "dist", "index.js"),
    ) as {
      usePushedPluginLibrary(dir: string | null): void;
      useInstalledPluginPrefix(prefix: string | null): void;
      useLibraryHost(dir: string | null): void;
      usePreinstallExclusions(names: readonly string[]): void;
    };
    nodeCopy.usePushedPluginLibrary(null);
    nodeCopy.useInstalledPluginPrefix(null);
    nodeCopy.useLibraryHost(hostDir);
    nodeCopy.usePreinstallExclusions([]);
  } catch {
    // No injected snapshot beside the host: the module graph's copy is the only instance.
  }
}
