import path from "node:path";
import type { LibraryPlugin } from "@prismshadow/penguin-core";
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { Contributed, Resources } from "@prismshadow/penguin-core/kernel";
import type { DocsContribution } from "@prismshadow/penguin-core/plugin";
import type { LoadedPlugin } from "@prismshadow/penguin-library-plugin/host";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";

/** Contribution slot hosted by `DocsModule` (`DocsModule.entries`). */
export interface DocsSyncSlots {
  /** Pre-generated Markdown reference docs directory shipped inside an active plugin package. */
  entries: DocsContribution;
}

/** Public interface for triggering a `$PENGUIN_HOME/docs` hot-update after plugin mutations. */
@Interface("@prismshadow/penguin-server#DocsSync")
export abstract class DocsSync {
  /** Re-evaluates active plugins and atomically updates `$PENGUIN_HOME/docs` if anything changed. */
  abstract sync(): Promise<DocsSyncResult>;
}

export interface DocsSyncResult {
  updated: boolean;
  skippedReason?: string;
  outDir: string;
  fileCount: number;
  activePlugins: string[];
}

export interface DocsSyncPorts {
  config: { readonly root: string };
  hmr: { readonly resources: Resources; assetsDir(): string | null };
  library: Pick<PluginLibrary, "list">;
  log: { line(text: string): void };
  serverPackageDir?: () => string | null;
  contributed?: readonly Contributed[];
  isDisposed?: () => boolean;
}

export interface CustomWorkbenchRecord {
  name: string;
  agent: string;
  title: string;
  version: string;
  appCenter: boolean;
  tabCount: number;
}

export interface ManagedMarker {
  version: 1;
  fingerprint: string;
  bundleHash: string;
  activePlugins: string[];
  files: string[];
  /** True when at least one active plugin's contributed docs failed to read; forces retry on next sync. */
  degraded?: boolean;
}

export interface ActivePluginRecord {
  packageName: string;
  slug: string;
  name: string;
  version: string;
  title?: string;
  description: string;
  serverModules: boolean;
  skills: string[];
  hooks: boolean;
  workbenches: string[];
  mcpServers: string[];
  agents: string[];
  /** Absolute directory holding pre-generated plugin Markdown docs, when contributed. */
  docsDir?: string;
  loaded?: LoadedPlugin;
  library?: LibraryPlugin;
}

export function isSafeRel(rel: string): boolean {
  return (
    rel.length > 0 &&
    !path.isAbsolute(rel) &&
    rel.split("/").every((s) => s !== "" && s !== "." && s !== ".." && !s.includes("\\"))
  );
}
