/** Types for scripts/lib/app-plugins.mjs, imported by typechecked server tests. */
export interface LibraryPluginPackage {
  name: string;
  version: string;
  dir: string;
  entry: string;
  files: string[];
}

export interface PackedNpmLibraryPlugin {
  role: "library";
  name: string;
  version: string;
  integrity: string;
  blobKey: string;
  blobPath: string;
  filename: string;
  size: number;
}

export declare const APP_PLUGINS_DIR: string;
export declare const APP_PLUGINS_MANIFEST: string;
export declare const APP_PLUGINS_HOST_REL: string;
export declare const REQUIRED_APP_PLUGINS_DEFINE: string;

export declare function declaredAppPluginNames(root: string): string[];
export declare function libraryPluginPackages(root: string): LibraryPluginPackage[];
export declare function buildAppPluginsDefine(root: string): Record<string, string>;
export declare function libraryPluginManifest(
  plugin: Pick<LibraryPluginPackage, "name" | "version">,
): Record<string, unknown>;
export declare function appPluginsContainerManifest(
  plugins: ReadonlyArray<Pick<LibraryPluginPackage, "name" | "version">>,
): { private: true; dependencies: Record<string, string> };
export declare function buildLibraryPlugin(
  pluginDir: string,
  root: string,
  env?: NodeJS.ProcessEnv,
): void;
export declare function stageAppPlugins(
  destDir: string,
  plugins: readonly LibraryPluginPackage[],
  options?: { bodies?: boolean },
): Promise<Record<string, string>>;
export declare function packNpmLibraryPlugin(
  plugin: LibraryPluginPackage,
  outDir: string,
  env?: NodeJS.ProcessEnv,
): Promise<PackedNpmLibraryPlugin>;
export declare function packNpmLibraryPlugins(options: {
  root?: string;
  outDir: string;
  plugins?: readonly LibraryPluginPackage[];
  build?: boolean;
  env?: NodeJS.ProcessEnv;
}): Promise<PackedNpmLibraryPlugin[]>;
