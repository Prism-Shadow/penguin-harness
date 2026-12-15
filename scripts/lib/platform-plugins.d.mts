/** Types for scripts/lib/platform-plugins.mjs, imported by typechecked server tests. */
export interface PlatformPluginPackage {
  name: string;
  version: string;
  dir: string;
  files: string[];
}

export declare const PLATFORM_PLUGIN_PAYLOAD_DIR: string;
export declare const PLATFORM_PLUGIN_PAYLOAD_MANIFEST: string;

export declare function platformPluginPackages(root: string): PlatformPluginPackage[];
export declare function buildPlatformPlugin(
  pluginDir: string,
  root: string,
  env?: NodeJS.ProcessEnv,
): void;
export declare function stagePlatformPlugins(
  prefixDir: string,
  plugins: readonly PlatformPluginPackage[],
): Promise<Record<string, string>>;
export declare function stagePlatformPluginPayload(
  payloadDir: string,
  plugins: readonly PlatformPluginPackage[],
): Promise<Record<string, string>>;
