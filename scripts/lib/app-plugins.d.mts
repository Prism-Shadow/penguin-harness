/** Types for scripts/lib/app-plugins.mjs, imported by typechecked server tests. */
export declare const APP_PLUGINS_DIR: string;
export declare const APP_PLUGINS_MANIFEST: string;
export declare const REQUIRED_APP_PLUGINS_DEFINE: string;

export interface LibraryPluginPackage {
  readonly name: string;
  readonly version: string;
  readonly dir: string;
  readonly entry?: string;
}

export declare function libraryPluginPackages(root: string): LibraryPluginPackage[];
export declare function declaredAppPluginNames(root: string): string[];
export declare function buildAppPluginsDefine(root: string): Record<string, string>;
export declare function appPluginsContainerManifest(
  plugins: readonly Pick<LibraryPluginPackage, "name" | "version">[],
): {
  private: true;
  dependencies: Record<string, string>;
};
export declare function assertAppPluginsBuilt(plugins: readonly LibraryPluginPackage[]): void;
export declare function stageAppPlugins(
  destDir: string,
  plugins: readonly LibraryPluginPackage[],
): Promise<Record<string, string>>;
export declare function stageAppPlugin(
  dir: string,
  target: string,
  entryRel?: string,
): Promise<string>;
