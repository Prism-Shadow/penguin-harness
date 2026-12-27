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
  Component,
  Interface,
  Module,
  Use,
  type ClassCtx,
  type Manifest,
  type ModuleDef,
  type ModuleTree,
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
import type { WorkbenchHost, WorkbenchMain } from "./mechanism.js";
import type { WorkbenchPlatformTable } from "./ports.js";
import { readFolder, readState, writeState } from "./store.js";

import { bootWorkbenchPage, parseWorkbenchPackage, workbenchDefs, messageOf } from "./runtime.js";
export { hostDecl, webSlotsDecl } from "./runtime.js";

/** Static metadata read from `<dir>/package.json` without compiling, booting, or reserving a `pageId`. */
export interface WorkbenchDescription {
  readonly id: string;
  readonly name: string;
  readonly version: string | null;
  readonly revision: string;
  readonly manifests: readonly Manifest[];
}

/** One live opened workbench instance bound to a `pageId`. */
export interface WorkbenchPage {
  readonly dir: string;
  readonly pageId: PageSource;
  readonly revision: string;
  readonly manifests: readonly Manifest[];
  readonly tree: ModuleTree;
  /** Root module's `WorkbenchMain` handler, or `null` when the package provides none or after `dispose()`. */
  readonly main: WorkbenchMain | null;
  /** True once `dispose()` has retired this page. */
  readonly disposed: boolean;
  /** Disposes the module tree (idempotent). */
  dispose(): void;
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
   * For stateful swaps across different directories, bind `getState` / `setState` to a shared
   * state store via `createHost` (otherwise the default `state.json` is scoped to `dir`).
   */
  pageId?: PageSource;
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
  /** Boot precompiled ESM folder `<dir>` into a live `WorkbenchPage`. */
  abstract open(dir: string, opts?: WorkbenchOpenOptions): Promise<WorkbenchPage>;
}

/** Reads `package.json`: verifies `"type": "module"`, parses `penguin.modules`, and extracts `main`. */
export async function readWorkbenchPackage(
  dir: string,
): Promise<ReturnType<typeof parseWorkbenchPackage>> {
  return parseWorkbenchPackage(
    JSON.parse(await fs.readFile(path.join(dir, "package.json"), "utf8")),
  );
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
  return workbenchDefs(manifests, await import(pathToFileURL(entry).href), pageId, opts);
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

  async describe(dir: string): Promise<WorkbenchDescription> {
    const resolved = this.resolveDir(dir);
    const id = path.basename(resolved);
    const folder = await readFolder(resolved, id);
    if (folder === null) throw new WorkbenchNotFound(`no workbench at ${resolved}`);
    const { manifests } = await readWorkbenchPackage(resolved);
    return {
      id: folder.id,
      name: folder.pkg.name,
      version: folder.pkg.version,
      revision: folder.revision,
      manifests,
    };
  }

  async open(dir: string, opts: WorkbenchOpenOptions = {}): Promise<WorkbenchPage> {
    if (this.disposed) throw new Error("workbench service disposed");
    const resolved = this.resolveDir(dir);
    const id = path.basename(resolved);
    const folder = await readFolder(resolved, id);
    if (folder === null) throw new WorkbenchNotFound(`no workbench at ${resolved}`);
    const { main: mainField, manifests } = await readWorkbenchPackage(resolved);
    const entry = await resolvePrecompiledEntry(resolved, mainField);
    if (this.disposed) throw new Error("workbench service disposed");

    const pageId = opts.pageId ?? this.allocatePageId();
    const root = await loadWorkbenchDefs(manifests, entry, pageId);
    const table = this.platformTable.table();
    let stateValue: unknown = await readState(resolved);

    const hostCtx: WorkbenchHostContext = {
      id,
      dir: resolved,
      pageId,
      isDisposed: () => this.disposed,
      state: {
        get: () => stateValue,
        set: async (next: unknown) => {
          const normalized = next ?? null;
          await writeState(resolved, normalized);
          stateValue = normalized;
        },
      },
      log: (message: string) => this.log.line(`[workbench ${id}] ${message}`),
    };

    const page = await bootWorkbenchPage(
      root,
      manifests,
      table,
      hostCtx,
      folder.revision,
      opts,
      this.resources,
      (p) => this.live.delete(p),
    );
    if (this.disposed) {
      page.dispose();
      throw new Error("workbench service disposed");
    }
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
