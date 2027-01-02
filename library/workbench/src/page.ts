/**
 * Minimal directory-first Workbench runtime (`Workbench` / `WorkbenchPage` / `WorkbenchModule`).
 *
 * Separates opening one precompiled workbench folder and managing its `pageId` lifecycle from
 * multi-tenant Project/Agent routing, HTTP URL projection (`uiBase`), static file serving,
 * App Center catalogs, watchers, and Git history:
 *
 * - `describe(dir)` reads `<dir>/package.json` statically without compiling, booting, or reserving
 *   a `pageId`.
 * - `open(dir, opts?)` boots a precompiled ESM folder (`package.json#main`) into a live
 *   `WorkbenchPage`, reserving a `pageId` via `ScopeIds` unless the caller supplies one (for
 *   immutable-directory hot reloads: `open(newDir, { pageId: oldPage.pageId, createHost })` bound
 *   to the same shared state store, then `oldPage.dispose()`).
 * - `page.dispose()` disposes the module tree (idempotent).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  bootModules,
  Component,
  Interface,
  Module,
  parseManifest,
  Use,
  type ClassCtx,
  type IfaceDecl,
  type IfaceTable,
  type Manifest,
  type ModuleDef,
  type ModuleTree,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import type { PageSource } from "@prismshadow/amsp/records";
import { containedFile, isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import type { Clock, Log } from "@prismshadow/penguin-library-http/host-ports";
import {
  formatLocalCalendarDate,
  formatServerPageId,
  type ScopeIds,
} from "@prismshadow/penguin-library-scope";
import { WorkbenchNotFound } from "./errors.js";
import type { WorkbenchHost, WorkbenchMain, WorkbenchSiteBuilder } from "./mechanism.js";
import type { WorkbenchPlatformTable } from "./ports.js";
import { hasTsxPages } from "./compile-ui.js";
import { readFolder, readState, UI_DIR, writeState, type WorkbenchFolder } from "./store.js";
import { normalizeLegacyWorkbenchManifest } from "./workbench-compat.js";

const HOST_MODULE = "Host";
const ROOT_MODULE = "Workbench";
const HOST_IFACE = "penguin#WorkbenchHost";
const MAIN_IFACE = "penguin#WorkbenchMain";
const SITE_BUILDER_IFACE = "penguin#WorkbenchSiteBuilder";
const WEB_MODULE = "WebModule";
const WEB_IFACE = "penguin.server#WebShell";
const OPEN_WEB_SLOTS = ["sessionTabs"] as const;

/** Static metadata read from `<dir>/package.json` without compiling, booting, or reserving a `pageId`. */
export interface WorkbenchDescription {
  readonly id: string;
  readonly name: string;
  readonly version: string | null;
  readonly revision: string;
  readonly manifests: readonly Manifest[];
}

/** The resolved runtime shape of a workbench folder. */
export type WorkbenchKind = "plain" | "tsx" | "static";

/** One live opened workbench instance bound to a `pageId`. */
export interface WorkbenchPage {
  readonly kind: WorkbenchKind;
  readonly dir: string;
  /** Relative path inside `dir` holding servable UI files (`".build/<rev>/ui"` for TSX, `"ui"` otherwise). */
  readonly uiSubdir: string;
  readonly pageId: PageSource;
  readonly revision: string;
  readonly manifests: readonly Manifest[];
  readonly tree: ModuleTree;
  /** Root module's `WorkbenchMain` handler, or `null` when the package provides none or after `dispose()`. */
  readonly main: WorkbenchMain | null;
  /** Optional static site builder (`penguin#WorkbenchSiteBuilder`), or `null`. */
  readonly siteBuilder: WorkbenchSiteBuilder | null;
  /** True once `dispose()` has retired this page. */
  readonly disposed: boolean;
  /** Disposes the module tree (idempotent). */
  dispose(): void;
}

/** Factory bound to a resolved workbench directory and type. */
export interface ResolvedWorkbench {
  readonly kind: WorkbenchKind;
  readonly dir: string;
  readonly uiSubdir: string;
  readonly entry: string | null;
  readonly description: WorkbenchDescription;
  open(opts?: WorkbenchOpenOptions): Promise<WorkbenchPage>;
}

/** Optional overrides when resolving a workbench folder. */
export interface WorkbenchResolveOptions {
  /** Override the relative UI subdirectory inside `dir` (e.g. `".build/<rev>/ui"`). */
  uiSubdir?: string;
}

/** Extracts the first safe relative `renderer.iframe.src` declared in `WebModule.sessionTabs`. */
export function workbenchUiEntryPath(page: Pick<WorkbenchPage, "manifests">): string | null {
  for (const manifest of page.manifests) {
    const tabs = manifest.contributes["WebModule.sessionTabs"];
    if (!Array.isArray(tabs)) continue;
    for (const tab of tabs) {
      const src = (tab as { renderer?: { iframe?: { src?: unknown } } } | null)?.renderer?.iframe
        ?.src;
      if (typeof src !== "string") continue;
      const rel = src.trim().replace(/^\.\//, "");
      if (isSafeRelPath(rel)) return rel;
    }
  }
  return null;
}

/** Context handed to `WorkbenchOpenOptions.createHost`. */
export interface WorkbenchHostContext {
  readonly id: string;
  readonly dir: string;
  readonly pageId: PageSource;
  readonly isDisposed: () => boolean;
  readonly state: {
    get(): unknown;
    set(next: unknown): Promise<void>;
  };
  readonly log: (message: string) => void;
}

/** Optional bindings for `Workbench.open`. */
export interface WorkbenchOpenOptions {
  /**
   * Reuse an existing `pageId` when swapping to a new immutable directory (e.g. a compiled
   * `.build/<rev>` or upgraded package folder). When omitted, `Workbench` allocates a fresh ID.
   * For stateful swaps across different directories, reuse the same `stateDir`.
   */
  pageId?: PageSource;
  /** Directory for the default host's state.json. Defaults to the Workbench itself. */
  stateDir?: string;
  /** Resolve the declared main inside a separate build, keeping UI and identity at source. */
  entryRoot?: string;
  /** Override the relative UI subdirectory inside `dir` (e.g. `".build/<rev>/ui"`). */
  uiSubdir?: string;
  /**
   * Override `WorkbenchHost` members published into the workbench tree.
   * Any omitted member falls back to `createMinimalWorkbenchHost(ctx)` (`pageId`, `state.json`, `log`,
   * and clear errors for unavailable Session/Agent/dataDir calls).
   */
  createHost?: (
    ctx: WorkbenchHostContext,
  ) => Partial<Omit<WorkbenchHost, "pageId">> | Promise<Partial<Omit<WorkbenchHost, "pageId">>>;
}

/**
 * Directory-first Workbench opener and live `WorkbenchPage` contract.
 *
 * Parallel to `AgentOpener` in `@prismshadow/penguin-library-session`: the caller chooses the
 * directory on disk; this contract never infers `<root>/projects/<p>/agents/<a>` paths, never
 * rewrites UI URLs (`uiBase`), and never serves static files.
 */
@Interface()
export abstract class Workbench {
  /** Pure static read of `<dir>/package.json`; never compiles, boots, or allocates a `pageId`. */
  abstract describe(dir: string): Promise<WorkbenchDescription>;
  /** Resolve a workbench directory's kind (`"plain" | "tsx" | "static"`) and return a bound opener factory. */
  abstract resolve(dir: string, opts?: WorkbenchResolveOptions): Promise<ResolvedWorkbench>;
  /** Boot folder `<dir>` into a live `WorkbenchPage` (static workbenches open with `main: null`). */
  abstract open(dir: string, opts?: WorkbenchOpenOptions): Promise<WorkbenchPage>;
}

/**
 * Builds a minimal `WorkbenchHost` backed by `pageId`, `state.json`, and `log`.
 * Callers supply partial `overrides` only for the host members they support; unprovided
 * Session/Agent/dataDir members throw a clear error when called.
 */
function createMinimalWorkbenchHost(
  ctx: WorkbenchHostContext,
  overrides: Partial<Omit<WorkbenchHost, "pageId">> = {},
): WorkbenchHost {
  const unavailable = (name: string): never => {
    throw new Error(`WorkbenchHost.${name} is not available in this host`);
  };
  return {
    pageId: ctx.pageId,
    listAgents: overrides.listAgents ?? (() => unavailable("listAgents")),
    createSession: overrides.createSession ?? (() => unavailable("createSession")),
    run: overrides.run ?? (() => unavailable("run")),
    sessionStatus: overrides.sessionStatus ?? (() => unavailable("sessionStatus")),
    sessionTitle: overrides.sessionTitle ?? (() => unavailable("sessionTitle")),
    sessionResult: overrides.sessionResult ?? (() => unavailable("sessionResult")),
    subscribe: overrides.subscribe ?? (() => unavailable("subscribe")),
    dataPaths: overrides.dataPaths ?? (() => unavailable("dataPaths")),
    socketPath: overrides.socketPath ?? (() => unavailable("socketPath")),
    getState: overrides.getState ?? (() => ctx.state.get()),
    setState: overrides.setState ?? ((next) => ctx.state.set(next)),
    log: overrides.log ?? ((message) => ctx.log(message)),
  };
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

interface ParsedPackage {
  main: string | null;
  manifests: Manifest[];
}

/** Reads `package.json`: verifies `"type": "module"`, parses `penguin.modules`, and extracts `main`. */
export async function readWorkbenchPackage(dir: string): Promise<ParsedPackage> {
  const raw = JSON.parse(await fs.readFile(path.join(dir, "package.json"), "utf8")) as {
    type?: unknown;
    main?: unknown;
    penguin?: { modules?: unknown };
  };
  if (raw.type !== "module") {
    throw new Error('package.json must set "type": "module" (a workbench is an ES module)');
  }
  const list = raw.penguin?.modules;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("package.json#penguin.modules must list at least the `Workbench` module");
  }
  const manifests = list.map((doc, i) => {
    try {
      return normalizeLegacyWorkbenchManifest(parseManifest(doc), HOST_IFACE, MAIN_IFACE);
    } catch (err) {
      throw new Error(`package.json#penguin.modules[${i}]: ${messageOf(err)}`);
    }
  });
  return {
    main: typeof raw.main === "string" && raw.main.trim() !== "" ? raw.main.trim() : null,
    manifests,
  };
}

async function resolvePrecompiledEntry(dir: string, main: string | null): Promise<string> {
  if (main === null) {
    throw new Error('package.json must declare "main" pointing to a precompiled ESM entry');
  }
  const rel = main.replace(/^\.\//, "");
  if (!isSafeRelPath(rel)) {
    throw new Error(`package.json#main must be a safe relative path inside the workbench: ${main}`);
  }
  const entry = await containedFile(dir, rel);
  if (entry === null) {
    throw new Error(`package.json#main entry does not exist inside the workbench: ${main}`);
  }
  return entry;
}

/** Pairs declared manifests with the ESM module's default export `{ modules }` and injects `pageId`. */
export async function loadWorkbenchDefs(
  manifests: readonly Manifest[],
  entry: string,
  pageId: PageSource,
  opts: { requireMain?: boolean } = {},
): Promise<ModuleDef> {
  const mod = (await import(pathToFileURL(entry).href)) as {
    default?: { modules?: Record<string, ModuleDef["create"] | { create: ModuleDef["create"] }> };
  };
  const code = mod.default?.modules;
  if (code === null || typeof code !== "object") {
    throw new Error("the default export must be { modules: { <name>: { create } } }");
  }
  const defs = new Map<string, ModuleDef>();
  for (const manifest of manifests) {
    const found = code[manifest.name];
    const rawCreate = typeof found === "function" ? found : found?.create;
    if (typeof rawCreate !== "function") {
      throw new Error(
        `package.json names module '${manifest.name}' but the default export has no create() for it`,
      );
    }
    const bound = typeof found === "function" ? rawCreate : rawCreate.bind(found);
    defs.set(manifest.name, {
      manifest,
      create: (ctx, context) => bound(Object.assign(ctx, { pageId }), context),
    });
  }
  for (const def of defs.values()) {
    def.children = def.manifest.children.map((ref) => {
      const name = typeof ref === "string" ? ref : ref.keyed;
      const child = defs.get(name);
      if (!child) {
        throw new Error(
          `module '${def.manifest.name}' lists child '${name}', which package.json does not declare`,
        );
      }
      return child;
    });
  }
  const root = defs.get(ROOT_MODULE);
  if (!root) {
    throw new Error(`package.json#penguin.modules must include a module named '${ROOT_MODULE}'`);
  }
  if (
    opts.requireMain &&
    !Object.values(root.manifest.provides).some((ref) => ref === MAIN_IFACE)
  ) {
    throw new Error(`module '${ROOT_MODULE}' must provide "${MAIN_IFACE}"`);
  }
  return root;
}

const noResources: Resources = {
  register: () => () => {},
  claim: () => undefined,
};

/** Empty module tree shared by static or unbooted `WorkbenchPage` instances. */
export const EMPTY_WORKBENCH_TREE: ModuleTree = {
  api: () => {
    throw new Error("workbench has no booted modules");
  },
  dispose: () => undefined,
} as unknown as ModuleTree;

/** Classifies a workbench folder into `"tsx"`, `"plain"`, or `"static"`. */
export function resolveWorkbenchKind(
  files: readonly string[],
  hasMain: boolean,
): WorkbenchKind {
  if (hasTsxPages(files)) return "tsx";
  return hasMain ? "plain" : "static";
}

/**
 * Shared workbench factory used by both `DirectoryWorkbench` (describe/resolve/open) and
 * `WorkbenchService.open`: resolves kind, description, entry, and `uiSubdir` once and binds
 * `createPage` to construct the live `WorkbenchPage`.
 */
export function resolveWorkbench(
  folder: WorkbenchFolder,
  manifests: readonly Manifest[],
  opts: { hasMain?: boolean; uiSubdir?: string } = {},
) {
  const hasMain =
    opts.hasMain ?? manifests.some((m) => Object.values(m.provides).includes(MAIN_IFACE));
  const kind = resolveWorkbenchKind(folder.files, hasMain);
  const uiSubdir = opts.uiSubdir ?? UI_DIR;
  const description: WorkbenchDescription = {
    id: folder.id,
    name: folder.pkg.name,
    version: folder.pkg.version,
    revision: folder.revision,
    manifests,
  };
  return {
    kind,
    dir: folder.dir,
    uiSubdir,
    entry: workbenchUiEntryPath({ manifests }),
    description,
    createPage(runtime: {
      pageId: PageSource;
      tree: ModuleTree;
      main: WorkbenchMain | null;
      siteBuilder?: WorkbenchSiteBuilder | null;
      onDispose?: () => void;
    }): WorkbenchPage {
      let disposed = false;
      const siteBuilder = runtime.siteBuilder ?? null;
      return {
        kind,
        dir: folder.dir,
        uiSubdir,
        pageId: runtime.pageId,
        revision: folder.revision,
        manifests,
        tree: runtime.tree,
        get main() {
          return disposed ? null : runtime.main;
        },
        get siteBuilder() {
          return disposed ? null : siteBuilder;
        },
        get disposed() {
          return disposed;
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          runtime.onDispose?.();
        },
      };
    },
  };
}

/** Published `WorkbenchHost` declaration from the host's interface table. */
export function hostDecl(table: IfaceTable): IfaceDecl {
  const decl = table.ifaces[HOST_IFACE];
  if (!decl) throw new Error(`${HOST_IFACE} is not in ifaces.json (regenerate it)`);
  return decl;
}

/** Published `WebModule` slots opened to workbenches from the host's interface table. */
export function webSlotsDecl(table: IfaceTable): IfaceDecl {
  const decl = table.ifaces[WEB_IFACE];
  if (!decl) throw new Error(`${WEB_IFACE} is not in ifaces.json (regenerate it)`);
  const slots: IfaceDecl["slots"] = {};
  for (const name of OPEN_WEB_SLOTS) {
    const slot = decl.slots[name];
    if (!slot) throw new Error(`${WEB_IFACE} declares no slot '${name}' (regenerate it)`);
    slots[name] = slot;
  }
  return { name: "WorkbenchWebSlots", methods: {}, slots };
}

@Component()
export class DirectoryWorkbench implements Workbench {
  @Use() private readonly scopeIds!: ScopeIds;
  @Use() private readonly clock!: Clock;
  @Use() private readonly log!: Log;
  @Use() private readonly platformTable!: WorkbenchPlatformTable;

  private resources: ClassCtx["resources"] | null = null;
  private disposed = false;
  private readonly live = new Set<WorkbenchPage>();

  setup(ctx: ClassCtx): void {
    this.resources = ctx.resources;
    ctx.effect(() => {
      this.disposed = true;
      for (const page of [...this.live]) {
        try {
          page.dispose();
        } catch (err) {
          this.log.line(`[workbench] page dispose error during shutdown: ${messageOf(err)}`);
        }
      }
      this.live.clear();
    });
  }

  private async inspect(dir: string, opts: WorkbenchResolveOptions = {}) {
    const resolved = this.resolveDir(dir);
    const folder = await readFolder(resolved, path.basename(resolved));
    if (folder === null) throw new WorkbenchNotFound(`no workbench at ${resolved}`);
    const { main: mainField, manifests } = await readWorkbenchPackage(resolved);
    const hasMain =
      mainField !== null || manifests.some((m) => Object.values(m.provides).includes(MAIN_IFACE));
    const factory = resolveWorkbench(folder, manifests, { hasMain, uiSubdir: opts.uiSubdir });
    return { factory, mainField };
  }

  async describe(dir: string): Promise<WorkbenchDescription> {
    return (await this.inspect(dir)).factory.description;
  }

  async resolve(dir: string, opts: WorkbenchResolveOptions = {}): Promise<ResolvedWorkbench> {
    const { factory, mainField } = await this.inspect(dir, opts);
    return {
      kind: factory.kind,
      dir: factory.dir,
      uiSubdir: factory.uiSubdir,
      entry: factory.entry,
      description: factory.description,
      open: (openOpts?: WorkbenchOpenOptions) => this.bootResolved(factory, mainField, openOpts),
    };
  }

  async open(dir: string, opts: WorkbenchOpenOptions = {}): Promise<WorkbenchPage> {
    const { factory, mainField } = await this.inspect(dir, opts);
    return this.bootResolved(factory, mainField, opts);
  }

  private async bootResolved(
    factory: ReturnType<typeof resolveWorkbench>,
    mainField: string | null,
    opts: WorkbenchOpenOptions = {},
  ): Promise<WorkbenchPage> {
    if (this.disposed) throw new Error("workbench service disposed");
    const { dir: resolved, kind, description } = factory;
    const { id, manifests } = description;
    if (kind === "static") {
      const pageId = opts.pageId ?? this.allocatePageId();
      const page = factory.createPage({
        pageId,
        tree: EMPTY_WORKBENCH_TREE,
        main: null,
        onDispose: () => this.live.delete(page),
      });
      this.live.add(page);
      return page;
    }
    const entry = await resolvePrecompiledEntry(opts.entryRoot ?? resolved, mainField);
    if (this.disposed) throw new Error("workbench service disposed");

    const pageId = opts.pageId ?? this.allocatePageId();
    const root = await loadWorkbenchDefs(manifests, entry, pageId);
    const table = this.platformTable.table();
    const stateDir = opts.stateDir ?? resolved;
    let stateValue: unknown = await readState(stateDir);
    let pageDisposed = false;

    const hostCtx: WorkbenchHostContext = {
      id,
      dir: resolved,
      pageId,
      isDisposed: () => pageDisposed || this.disposed,
      state: {
        get: () => stateValue,
        set: async (next: unknown) => {
          if (pageDisposed || this.disposed) throw new Error("workbench instance disposed");
          const normalized = next ?? null;
          await writeState(stateDir, normalized);
          stateValue = normalized;
        },
      },
      log: (message: string) => this.log.line(`[workbench ${id}] ${message}`),
    };

    let tree: ModuleTree;
    try {
      const hostOverrides = opts.createHost ? await opts.createHost(hostCtx) : undefined;
      if (this.disposed) throw new Error("workbench service disposed");
      const host = createMinimalWorkbenchHost(hostCtx, hostOverrides);
      tree = await bootModules(root, {
        ifaces: table,
        resources: this.resources ?? noResources,
        published: {
          ifaces: {
            [HOST_MODULE]: { host: hostDecl(table) },
            [WEB_MODULE]: { web: webSlotsDecl(table) },
          },
          values: { [HOST_MODULE]: { host }, [WEB_MODULE]: { web: {} } },
        },
      });
    } catch (err) {
      pageDisposed = true;
      throw err;
    }
    if (this.disposed) {
      pageDisposed = true;
      tree.dispose();
      throw new Error("workbench service disposed");
    }

    let main: WorkbenchMain | null;
    let siteBuilder: WorkbenchSiteBuilder | null;
    try {
      const mainAlias = Object.entries(root.manifest.provides).find(
        ([, ref]) => ref === MAIN_IFACE,
      )?.[0];
      main = mainAlias === undefined ? null : tree.api<WorkbenchMain>(ROOT_MODULE, mainAlias);
      const builderAlias = Object.entries(root.manifest.provides).find(
        ([, ref]) => ref === SITE_BUILDER_IFACE,
      )?.[0];
      siteBuilder =
        builderAlias === undefined
          ? null
          : tree.api<WorkbenchSiteBuilder>(ROOT_MODULE, builderAlias);
    } catch (err) {
      pageDisposed = true;
      tree.dispose();
      throw err;
    }

    const page = factory.createPage({
      pageId,
      tree,
      main,
      siteBuilder,
      onDispose: () => {
        pageDisposed = true;
        this.live.delete(page);
        tree.dispose();
      },
    });
    this.live.add(page);
    return page;
  }

  private resolveDir(dir: string): string {
    if (!dir.trim()) throw new Error("Workbench directory path must be non-empty.");
    return path.resolve(dir);
  }

  private allocatePageId(): PageSource {
    const localDate = formatLocalCalendarDate(this.clock.now());
    const suffix = this.scopeIds.allocateSuffix("page", localDate);
    return formatServerPageId(localDate, suffix);
  }
}

/**
 * Exports the minimal directory-first `Workbench` contract backed by `DirectoryWorkbench`.
 *
 * Requires only `ScopeIds` (`library/scope`), `WorkbenchPlatformTable`, `Clock`, and `Log`.
 */
@Module({
  children: [DirectoryWorkbench],
  exports: [Workbench],
})
export class WorkbenchModule {}
