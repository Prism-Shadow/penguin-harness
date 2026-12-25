/** Types for scripts/lib/app-plugins.mjs, imported by typechecked server tests. */
export interface LibraryPluginPackage {
  name: string;
  version: string;
  dir: string;
  entry: string;
  files: string[];
}

export declare const APP_PLUGINS_DIR: string;
export declare const APP_PLUGINS_MANIFEST: string;
export declare const REQUIRED_APP_PLUGINS_DEFINE: string;

export declare function declaredAppPluginNames(root: string): string[];
export declare function libraryPluginPackages(root: string): LibraryPluginPackage[];
export declare function buildAppPluginsDefine(root: string): Record<string, string>;
export declare function buildLibraryPlugin(
  pluginDir: string,
  root: string,
  env?: NodeJS.ProcessEnv,
): void;
export declare function stageAppPlugins(
  destDir: string,
  plugins: readonly LibraryPluginPackage[],
): Promise<Record<string, string>>;
