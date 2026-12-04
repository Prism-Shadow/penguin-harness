import type ts from "typescript";
import type { PluginTableDep, PluginTableFeature } from "../plugin/table.js";

export type Ts = typeof ts;

export interface CliOptions {
  readonly projects: string[];
  readonly outPath: string;
  readonly componentsOut: string | null;
  readonly checkOnly: boolean;
  readonly rootModulesOnly: boolean;
  readonly sourceRoots: string[];
  /** `--project-sources <dir>`: directories whose source files are projected although they sit under node_modules. */
  readonly projectSourceRoots: string[];
  readonly excludeGlobs: string[];
}

export interface RefToken {
  readonly $id?: ts.Symbol;
  readonly $name?: string;
}

export interface ModuleClassEntry {
  readonly node: ts.ClassDeclaration;
  readonly meta: Record<string, unknown>;
  readonly file: string;
  readonly kind: "module" | "component";
  readonly className: string;
}

export interface PendingIface {
  readonly symbol: ts.Symbol;
  readonly decl: ts.Declaration;
  readonly key: string;
}

export interface PendingChild {
  readonly m: ManifestEntry;
  readonly sym?: ts.Symbol;
  readonly file: string;
  readonly name?: string;
  readonly ordinal: number;
}

export interface SlotCompanion {
  readonly symbol: ts.Symbol;
  readonly decl: ts.InterfaceDeclaration;
  readonly owner: string;
  readonly sf: ts.SourceFile;
}

export interface ManifestEntry {
  name: string;
  kind: "module" | "component";
  requires: Record<string, { iface: string; from?: string }>;
  provides: Record<string, string>;
  contributes: Record<string, unknown>;
  children: unknown[];
  context?: unknown;
  exports?: string[];
}

export interface PluginDecl {
  modules: string[];
  replaces: string[];
}

export interface BrowserDecl {
  entry: string;
  modules: string[];
  replaces: string[];
}

export interface NameResolvers {
  packageNameOf(fileName: string): string | null;
  moduleNameOf(fileName: string): string;
  packageOf(fileName: string): string;
}

export interface GenState {
  readonly ts: Ts;
  readonly options: CliOptions;
  readonly names: NameResolvers;
  readonly warnings: string[];
  readonly errors: string[];
  readonly fatalErrors: string[];
  readonly table: Record<string, Record<string, unknown>>;
  readonly exportAliases: Map<string, string>;
  readonly ownerByKey: Map<string, { id: string; loc: string }>;
  readonly implementationDeps: string[];
  readonly types: Record<string, unknown>;
  readonly manifests: Record<string, ManifestEntry>;
  pluginDecl: PluginDecl | null;
  browserDecl: BrowserDecl | null;
  features?: Record<string, PluginTableFeature>;
  byFeature?: string[];
  deps?: PluginTableDep[];
  ownPackage: string | null | undefined;
  readonly moduleNameByClassName: Map<string, string>;
  moduleNameBySymbol: Map<ts.Symbol, string>;
  readonly pendingChildren: PendingChild[];
  readonly moduleClasses: Map<ts.Symbol, ModuleClassEntry>;
  readonly namedNodes: Set<string>;
  readonly manifestOwner: Map<string, string>;
  projectsFile(sf: ts.SourceFile): boolean;
  isExternalHostSource(sf: ts.SourceFile): boolean;
}
