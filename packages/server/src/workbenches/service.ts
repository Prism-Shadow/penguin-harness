/**
 * WorkbenchService: boots every workbench folder of an Agent as a module tree of its own.
 *
 * A workbench is a plugin package: hand-written manifests in `package.json#penguin.modules`
 * and an `index.ts` whose default export pairs them with code. Its root module must be
 * named `Workbench` and provide `WorkbenchMain`; the server publishes `WorkbenchHost` to the
 * tree as module `Host`, and the slots it opens to workbenches under the platform's own
 * module names (today `WebModule.sessionTabs`), so a workbench contributes a tab the way a
 * plugin does and the host scopes it to the Agent.
 *
 * Three checks run before any create(), and a failure of any keeps the previous instance
 * serving with the problem named: the source is type-checked under `strict` against the
 * types the harness wrote into the folder when the workbench was new (./harness-types.ts,
 * ./compile.ts); those are compared with this platform's, both ways, by the compiler
 * (../plugin/iface-check.ts); and the tree is checked like any other — wiring, slots,
 * contribution shapes. A `ui/` with TSX pages adds one more: the pages are type-checked
 * against the page runtime this server serves them with (./compile-ui.ts).
 *
 * Loading is by content: the folder's revision (store.ts) names the directory the source
 * is emitted into, so an edited workbench is a new import URL rather than a hit in the ESM
 * cache, and every successful load commits the folder to the Agent State repository
 * (./repo.ts) as a version the Agent (or the user) can roll back to. A watcher on the Agent
 * State's `workbenches/` folder reloads on change, debounced, and the users of the Project
 * hear `workbench_building` when a load starts and `workbench_updated` when it ends.
 *
 * Two switches decide whether a workbench runs, each an empty marker file (./store.ts): its own
 * (`<id>/.disabled`) and the Agent's (`workbenches/.disabled`). Only with both off-markers absent
 * is it loaded; otherwise it is listed from its folder, every serving route refuses it, and no
 * listing, watcher event or request loads it. The markers are dot entries the watcher ignores,
 * so a switch takes effect through setEnabled / setAgentEnabled, which unload or load at once.
 */
import type { AppCenterUnavailable } from "../api/types.js";
import type {
  ServerEvent,
  AgentIndex,
  Members,
  Projects,
} from "@prismshadow/penguin-library-project";

import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { bootModules, Component, parseManifest, Use } from "@prismshadow/penguin-core/kernel";
import type {
  ClassCtx,
  IfaceDecl,
  IfaceTable,
  Manifest,
  ModuleDef,
  ModuleTree,
} from "@prismshadow/penguin-core/kernel";
import {
  agentDir,
  installedPlugin,
  listInstalledWorkbenches,
  PLUGIN_NAME_PATTERN,
  SYSTEM_AGENT_ID,
  userText,
  workbenchCacheDir,
  workbenchDataDir,
  workbenchStateDir,
} from "@prismshadow/penguin-core";
import type { IconImage } from "@prismshadow/penguin-core";
import table from "../ifaces.json" with { type: "json" };
import { HttpError } from "../http/errors.js";
import type { Channels, Clock, Config, Hmr, Log, Paths } from "../hmr/capabilities.js";
import { userChannelKey } from "../http/routes/events.js";
import type { AgentConfig } from "../mechanisms/agents.js";
import type { Traces } from "@prismshadow/penguin-library-trace";
import { workbenchResult } from "./result.js";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type {
  WorkbenchApprovalMode,
  WorkbenchDataLevel,
  WorkbenchHost,
  Workbenches,
} from "../mechanisms/workbenches.js";
import type {
  AppCenterShortcut,
  WorkbenchTabIcon,
  WorkbenchInfo,
  WorkbenchInput,
  WorkbenchRecord,
  WorkbenchRequest,
  WorkbenchResponse,
  WorkbenchTab,
  WorkbenchUiFile,
  WorkbenchUiRuntime,
  WorkbenchUiRuntimeFile,
  WorkbenchVersion,
} from "@prismshadow/penguin-library-workbench";
import { ScheduleSessionCreator, ScheduleTaskRunner } from "../runtime/scheduler.js";
import {
  agentShortcuts,
  appCenterIconRef,
  AppCenterManifestInvalid,
  readAppCenterIcon,
  readAppCenterManifest,
  writeAppCenterShow,
  type AppCenterManifest,
} from "./app-center.js";
import {
  ensureDir,
  levelFolders,
  removeBelow,
  socketPathIn,
  type WorkbenchPlace,
} from "./data-dirs.js";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  acquireAgentStateLease,
  drainAgentStateAccess,
  drainAgentWorkbenchSlots,
  exitAgentStateAccess,
  getWorkbenchSlotSeq,
  isAgentStateHeld,
  migrateWorkbenches,
  outsideWorkbenchSlot,
  whileAgentMigrationHeld,
  withAgentStateAccess,
  withWorkbenchSlot,
} from "./migrate.js";
import {
  clearDeleteIntent,
  deleteIntentDir,
  fsyncDir,
  parseDeleteIntent,
  writeDeleteIntent,
} from "./fs-lock.js";

/** Async-scoped set of canonical workbench FIFO keys currently held by THIS call stack (R6 #6). */
const workbenchSlotScope = new AsyncLocalStorage<ReadonlySet<string>>();
import { WorkbenchSubscriptions } from "./subscribe.js";
import {
  BUILD_DIR,
  compileWorkbench,
  pruneBuilds,
  readLoadStatus,
  writeLoadStatus,
} from "./compile.js";
import { compileWorkbenchUi, hasTsxPages, type UiBuild } from "./compile-ui.js";
import { installHarnessTypes, readHarnessTable } from "./harness-types.js";
import { checkIfaces, ifaceQuestions } from "../plugin/iface-check.js";
import { loadTypeScript, nodeTypesRoot } from "../plugin/typescript.js";
import { openUiRuntime, requireUiRuntime, type UiRuntime, type WebFiles } from "./ui-runtime.js";
import { AgentStateRepo, agentStateRepoDir } from "./repo.js";
import { onAgentStateEngineReady, type AgentStateEngines } from "./engines.js";
import type { VersionAuthor } from "./git-identity.js";
import {
  hasExactEntry,
  HIDDEN_FROM_SIDEBAR,
  isSafeRelPath,
  isSwitchedOff,
  isTempName,
  isWorkbenchId,
  listFolders,
  readExactFolder,
  readFolder,
  readLoadedSource,
  readState,
  recoverInterruptedRestore,
  isSourcePath,
  restoreSource,
  restoreSourceFromDir,
  STATE_FILE,
  TMP_SUFFIX,
  UI_DIR,
  workbenchesDir,
  writeState,
  writeSwitch,
  type WorkbenchFolder,
} from "./store.js";

const PKG = "@prismshadow/penguin-server";
export const HOST_MODULE = "Host";
export const ROOT_MODULE = "Workbench";
export const HOST_IFACE = `${PKG}#WorkbenchHost`;
export const MAIN_IFACE = `${PKG}#WorkbenchMain`;
/** The platform module whose slots the host opens to workbenches, and the slots it opens. */
export const WEB_MODULE = "WebModule";
export const WEB_IFACE = `${PKG}#WebShell`;
export const TABS_SLOT = "sessionTabs";
const OPEN_WEB_SLOTS = [TABS_SLOT] as const;
/** A burst of file writes (an editor, a git checkout, a rollback) becomes one reload. */
const WATCH_SETTLE_MS = 300;
/** What `createSession` takes as `approvalMode`: the two modes that never wait for a person. */
const WORKBENCH_APPROVAL_MODES: readonly WorkbenchApprovalMode[] = ["allow-all", "deny-all"];

interface Loaded {
  /** Monotonic cache-generation stamp preventing stale `list()` eviction or disposed resurrection. */
  gen: number;
  folder: WorkbenchFolder;
  tree: ModuleTree | null;
  revoke?: () => void;
  main: { handle(request: WorkbenchRequest): Promise<WorkbenchResponse> } | null;
  tabs: WorkbenchTab[];
  loadedAt: string;
  error: string | null;
  /**
   * The revision whose `.build/<revision>/ui/` holds the SERVING instance's compiled pages —
   * the previous one's while `error` is set — or null when its pages are served as written.
   */
  uiBuild: string | null;
  /** What the folder's package.json declares for the App Center, as read for this load. */
  appCenter: AppCenterManifest;
}

function key(projectId: string, agentId: string, workbenchId: string): string {
  return `${projectId}/${agentId}/${workbenchId}`;
}

/** Where a workbench's folder sits in the Agent State repository. */
function repoPath(workbenchId: string): string {
  return `workbenches/${workbenchId}`;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Reads `package.json`: the manifests, and that the package is an ES module. */
async function readManifests(folder: WorkbenchFolder): Promise<Manifest[]> {
  const raw = JSON.parse(
    await fs.promises.readFile(path.join(folder.dir, "package.json"), "utf8"),
  ) as {
    type?: unknown;
    penguin?: { modules?: unknown };
  };
  if (raw.type !== "module") {
    throw new Error('package.json must set "type": "module" (a workbench is an ES module)');
  }
  const list = raw.penguin?.modules;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("package.json#penguin.modules must list at least the `Workbench` module");
  }
  return list.map((doc, i) => {
    try {
      return parseManifest(doc);
    } catch (err) {
      throw new Error(`package.json#penguin.modules[${i}]: ${messageOf(err)}`);
    }
  });
}

/**
 * A workbench that loads and shows nothing is the quietest way to get this wrong: the pages are
 * written, the load is green, and no tab appears, because a page is only a file until the
 * manifest contributes a tab for it. The author is usually an Agent with nothing but these
 * files and the load status, so the status says it, with the entry to add.
 */
export function loadHints(
  uiRev: string | null,
  tabs: readonly WorkbenchTab[],
  error: string | null,
): string[] {
  if (error !== null || uiRev === null || tabs.length > 0) return [];
  const entry = {
    key: "main",
    title: "<tab title>",
    renderer: { iframe: { src: `${UI_DIR}/index.html` } },
  };
  return [
    `${UI_DIR}/ has pages but the manifest contributes no tab, so nothing shows beside the chat. ` +
      `In package.json, under penguin.modules[0] (the module named Workbench), set ` +
      `"contributes": ${JSON.stringify({ [`${WEB_MODULE}.${TABS_SLOT}`]: [entry] })} — ` +
      `one entry per tab, src a file under ${UI_DIR}/.`,
  ];
}

/**
 * The tabs the manifests contribute to `WebModule.sessionTabs`, with each page's path (in
 * the folder, under `ui/`) turned into the URL it is served from. The slot's shape was
 * checked with the tree; where a page may live is this host's rule.
 */
function contributedTabs(manifests: readonly Manifest[], uiBase: string): WorkbenchTab[] {
  const tabs: WorkbenchTab[] = [];
  const keys = new Set<string>();
  for (const m of manifests) {
    for (const entry of m.contributes[`${WEB_MODULE}.${TABS_SLOT}`] ?? []) {
      const tab = entry as unknown as WorkbenchTab;
      // A declared launcher label survives only when it is a non-blank string; anything else
      // falls back to the tab's title at manifest time.
      const declared = (entry as { shortName?: unknown }).shortName;
      if (typeof declared === "string" && declared.trim() !== "") tab.shortName = declared.trim();
      else delete tab.shortName;
      if (keys.has(tab.key)) {
        throw new Error(
          `contribution '${tab.id}': another tab of this workbench already has the key '${tab.key}'`,
        );
      }
      keys.add(tab.key);
      if (!("iframe" in tab.renderer)) {
        tabs.push(tab);
        continue;
      }
      const src = tab.renderer.iframe.src;
      if (!isSafeRelPath(src) || !src.startsWith(`${UI_DIR}/`)) {
        throw new Error(
          `contribution '${tab.id}': renderer.iframe.src must be a file under ${UI_DIR}/ (got '${src}')`,
        );
      }
      const rest = src
        .slice(UI_DIR.length + 1)
        .split("/")
        .map(encodeURIComponent)
        .join("/");
      tabs.push({
        ...tab,
        renderer: {
          iframe: {
            src: `${uiBase}/${rest}`,
            ...(tab.renderer.iframe.pointerLock === true ? { pointerLock: true } : {}),
          },
        },
      });
    }
  }
  return tabs;
}

/**
 * The workbench's app icon for its PWA manifest: the icon of the first tab that names one
 * (the tab is the thing a person opens and installs), else null — the manifest falls back to
 * the workbench's own plugin icon, then the main app's penguin.
 */
export function contributedAppIcon(tabs: readonly WorkbenchTab[]): WorkbenchTabIcon | null {
  return tabs.find((t) => t.icon !== undefined)?.icon ?? null;
}

/** Pairs the manifests with the emitted default export, by name. */
async function loadDefs(manifests: readonly Manifest[], entry: string): Promise<ModuleDef> {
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
    const create = typeof found === "function" ? found : found?.create;
    if (typeof create !== "function") {
      throw new Error(
        `package.json names module '${manifest.name}' but the default export has no create() for it`,
      );
    }
    defs.set(manifest.name, { manifest, create });
  }
  for (const def of defs.values()) {
    def.children = def.manifest.children.map((ref) => {
      const name = typeof ref === "string" ? ref : ref.keyed;
      const child = defs.get(name);
      if (!child)
        throw new Error(
          `module '${def.manifest.name}' lists child '${name}', which package.json does not declare`,
        );
      return child;
    });
  }
  const root = defs.get(ROOT_MODULE);
  if (!root)
    throw new Error(`package.json#penguin.modules must include a module named '${ROOT_MODULE}'`);
  if (!Object.values(root.manifest.provides).some((ref) => ref === MAIN_IFACE)) {
    throw new Error(`module '${ROOT_MODULE}' must provide "${MAIN_IFACE}"`);
  }
  return root;
}

const STREAM_DISPOSE = Symbol("workbench.stream.dispose");

type DisposableStream = AsyncIterable<Uint8Array | string> & {
  [STREAM_DISPOSE]?: () => Promise<void>;
};

/**
 * Unified bounded cancellation/disposal entrypoint for workbench response streams — used by
 * exclusive holds, HTTP disconnects, bodiless/HEAD responses, and response construction errors (R9 Major #9).
 */
export async function disposeWorkbenchStream(
  stream: AsyncIterable<Uint8Array | string>,
  existingIterator?: AsyncIterator<Uint8Array | string> | null,
): Promise<void> {
  const custom = (stream as DisposableStream)[STREAM_DISPOSE];
  if (typeof custom === "function") {
    await custom();
    return;
  }
  try {
    const it = existingIterator ?? stream[Symbol.asyncIterator]();
    await Promise.resolve(it.return?.(undefined));
  } catch {
    // ignore disposal error on plain streams
  }
}

/**
 * Sweeps durable DELETE intents under `<agentDir>/.workbench-migration/deleting/` BEFORE exposing
 * workbenches/history OR reusing a workbench ID during plugin install/update (R9 Server Major #5).
 */
export async function sweepPendingWorkbenchDeletes(
  root: string,
  projectId: string,
  agentId: string,
  opts: {
    onlyId?: string;
    engine?: (() => import("@prismshadow/penguin-core/plugin").GitEngine | undefined) | undefined;
    isRemoving?: (workbenchId: string) => boolean;
    log?: (line: string) => void;
    runInSlot?: (workbenchId: string, fn: () => Promise<void>) => Promise<void>;
  } = {},
): Promise<void> {
  const agent = agentDir(root, projectId, agentId);
  const dir = deleteIntentDir(agent);
  let names: string[];
  if (opts.onlyId !== undefined) {
    names = [`${opts.onlyId}.json`];
  } else {
    try {
      names = (await fs.promises.readdir(dir)).sort();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return;
      throw err;
    }
  }
  const base = workbenchesDir(root, projectId, agentId);
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const wbId = name.slice(0, -".json".length);
    if (!isWorkbenchId(wbId)) continue;
    if (opts.isRemoving?.(wbId)) continue;
    const exec = async () => {
      if (opts.isRemoving?.(wbId)) return;
      const intentFile = path.join(dir, name);
      let raw: string;
      try {
        raw = await fs.promises.readFile(intentFile, "utf8");
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "ENOTDIR") return;
        throw err;
      }
      const intent = parseDeleteIntent(raw, wbId);
      if (intent === null) {
        opts.log?.(`[workbenches] ${projectId}/${agentId}/${wbId}: ignoring invalid delete intent`);
        return;
      }
      const stagedPath = path.join(base, intent.trashName);
      const livePath = path.join(base, wbId);
      const stagedExists = await fs.promises.lstat(stagedPath).then(
        () => true,
        (e: NodeJS.ErrnoException) => {
          if (e.code === "ENOENT" || e.code === "ENOTDIR") return false;
          throw e;
        },
      );
      const liveExists = await hasExactEntry(base, wbId);

      if (intent.phase === "aborting") {
        if (stagedExists && !liveExists) {
          await fs.promises.rename(stagedPath, livePath);
          await fsyncDir(base);
        }
        await clearDeleteIntent(agent, wbId);
        return;
      }
      // If the process stopped AFTER writing the intent but BEFORE the staging rename ever happened,
      // the live folder is untouched and nothing was staged: retire the intent without stripping
      // Git history or auxiliary data (R10 Server Major #2).
      if (liveExists && !stagedExists) {
        await clearDeleteIntent(agent, wbId);
        return;
      }
      // phase === "deleting": roll forward Git removal, staged folder removal, AND aux dir cleanup
      // BEFORE retiring the durable intent record (R9 Major #5, R10 Major #2).
      let hasStateRepo = false;
      try {
        await fs.promises.access(agentStateRepoDir(agent));
        hasStateRepo = true;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== "ENOENT" && code !== "ENOTDIR") throw err;
      }
      if (hasStateRepo) {
        const eng = opts.engine?.();
        if (!eng) {
          if (opts.onlyId !== undefined) {
            throw new Error(
              `cannot finish pending DELETE for ${wbId}: no Agent State engine is ready`,
            );
          }
          return;
        }
        const repo = new AgentStateRepo({
          gitdir: agentStateRepoDir(agent),
          now: () => new Date(),
          log: (line) => opts.log?.(`[workbenches] ${line}`),
          engine: eng,
        });
        await repo.removePath(repoPath(wbId), `workbench ${wbId}: removed`);
      }
      await fs.promises.rm(stagedPath, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
      await fsyncDir(base);
      for (const [parentBase, auxDir] of [
        [agent, workbenchDataDir(root, projectId, agentId, wbId)],
        [agent, workbenchCacheDir(root, projectId, agentId, wbId)],
        [root, workbenchStateDir(root, projectId, agentId, wbId)],
      ] as const) {
        await removeBelow(parentBase, auxDir);
      }
      await clearDeleteIntent(agent, wbId);
    };
    if (opts.runInSlot) {
      await opts.runInSlot(wbId, exec);
    } else {
      await withWorkbenchSlot(agent, wbId, exec);
    }
  }
}

@Component()
export class WorkbenchService implements Workbenches {
  @Use() private readonly paths!: Paths;
  @Use() private readonly config!: Config;
  @Use() private readonly clock!: Clock;
  @Use() private readonly log!: Log;
  @Use() private readonly channels!: Channels;
  @Use() private readonly members!: Members;
  @Use() private readonly projects!: Projects;
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly agents!: AgentIndex;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly sessionIndex!: SessionIndex;
  @Use() private readonly traces!: Traces;
  @Use() private readonly runner!: ScheduleTaskRunner;
  @Use() private readonly sessions!: ScheduleSessionCreator;
  @Use() private readonly engines!: AgentStateEngines;

  private readonly loaded = new Map<string, Loaded>();
  private readonly watchers = new Map<string, { close(): void }>();
  private readonly pending = new Map<string, NodeJS.Timeout>();
  /** The load in flight per workbench: a load takes a compiler run, so two can overlap. */
  private readonly loading = new Map<string, Promise<Loaded>>();
  /** The revision the newest queued load will load, while one is queued (see reloadIfChanged). */
  private readonly loadingRevision = new Map<string, string>();
  /** Workbenches whose folder is being deleted: the watcher schedules no reload for them. */
  private readonly removing = new Set<string>();
  private resources: ClassCtx["resources"] | null = null;
  private disposed = false;
  /**
   * The Agent State repository; its writes stay in order across instances (./repo.ts). The
   * deployment's contributed engine writes and reads versions; with none ready, this is the
   * error, said as it is (./engines.ts).
   */
  private repo(projectId: string, agentId: string): AgentStateRepo {
    return new AgentStateRepo({
      gitdir: agentStateRepoDir(agentDir(this.paths.root, projectId, agentId)),
      now: () => this.clock.now(),
      log: (line) => this.log.line(`[workbenches] ${projectId}/${agentId}: ${line}`),
      engine: this.engines.current(),
    });
  }

  /** A read of the repository that fails is logged and answered as an error the caller can retry. */
  private async fromRepo<T>(k: string, read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (err) {
      this.log.line(`[workbenches] ${k}: history not read: ${messageOf(err)}`);
      throw new HttpError(
        500,
        "workbench_history_unreadable",
        `The workbench's history could not be read: ${messageOf(err)}`,
      );
    }
  }

  /** Monotonic generation assigned to each Loaded entry (Major #4). */
  private nextLoadedGen = 1;
  /** Shared FIFO sequence number of the current `loading` entry for `k` (R9 Major #6). */
  private readonly loadingSeq = new Map<string, number>();
  /** Coalesced in-flight deferred first-record retry promises per workbench key (R9 Minor #2). */
  private readonly pendingRecordInFlight = new Set<string>();
  /**
   * Per-workbench shared state cell & ordered write queue across reload handoffs so an
   * acknowledged `host.setState()` from an old generation is never lost or overwritten (R5 Major #3).
   */
  private readonly stateCells = new Map<string, { value: unknown; queue: Promise<void> }>();
  /** Loaded workbenches whose initial revision could not be recorded yet because no Git engine was ready (R7 Minor #15). */
  private readonly pendingRecord = new Map<
    string,
    {
      projectId: string;
      agentId: string;
      workbenchId: string;
      revision: string;
      by?: VersionAuthor;
    }
  >();

  private getStateCell(k: string): { value: unknown; queue: Promise<void> } {
    let cell = this.stateCells.get(k);
    if (!cell) {
      cell = { value: null, queue: Promise.resolve() };
      this.stateCells.set(k, cell);
    }
    return cell;
  }

  /**
   * Admits an operation on `(projectId, agentId)` through the shared per-Agent admission gate in
   * `./migrate.ts` (unifying service ops, ZIP uploads, plugin installs, and migrations, with full
   * re-entrant child lifetime tracking — R5 Majors #1 & #2).
   */
  private withAgentOp<T>(projectId: string, agentId: string, fn: () => Promise<T>): Promise<T> {
    return withAgentStateAccess(agentDir(this.paths.root, projectId, agentId), fn);
  }

  /**
   * Single strict FIFO serializer per workbench key `k` for loads, rollbacks, removals, toggles,
   * evictions, and unloads. Advances `wbQueueSeq` on every enqueue so same-revision coalescing
   * never jumps ahead of a queued removal or rollback (R5 Major #6).
   */
  private enqueueWorkbench<T>(k: string, fn: () => Promise<T>): Promise<T> {
    if (workbenchSlotScope.getStore()?.has(k)) return fn();
    const [projectId, agentId, workbenchId] = k.split("/") as [string, string, string];
    const dir = agentDir(this.paths.root, projectId, agentId);
    // Delegate directly to the single shared per-workbench FIFO queue (R9 Major #6, Minor #1).
    return withWorkbenchSlot(dir, workbenchId, () => {
      const next = new Set(workbenchSlotScope.getStore());
      next.add(k);
      return workbenchSlotScope.run(next, fn);
    });
  }

  private reclaimStateCellIfIdle(k: string): void {
    if (this.loaded.has(k) || this.loading.has(k)) return;
    const cell = this.stateCells.get(k);
    if (!cell) return;
    void cell.queue.finally(() => {
      if (this.stateCells.get(k) === cell && !this.loaded.has(k) && !this.loading.has(k)) {
        this.stateCells.delete(k);
      }
    });
  }

  private async sweepPendingDeletes(
    projectId: string,
    agentId: string,
    onlyId?: string,
  ): Promise<void> {
    await sweepPendingWorkbenchDeletes(this.paths.root, projectId, agentId, {
      onlyId,
      engine: this.engines !== undefined ? () => this.engines!.current() : undefined,
      isRemoving: (wbId) => this.removing.has(key(projectId, agentId, wbId)),
      log: (line) => this.log.line(line),
      runInSlot: (wbId, fn) => this.enqueueWorkbench(key(projectId, agentId, wbId), fn),
    });
  }

  private async hasAgentStateRepoStrict(agent: string): Promise<boolean> {
    try {
      await fs.promises.access(agentStateRepoDir(agent));
      return true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return false;
      throw err;
    }
  }

  private flushPendingRecord(k: string): void {
    const entry = this.pendingRecord.get(k);
    if (!entry || this.disposed || this.pendingRecordInFlight.has(k)) return;
    this.pendingRecordInFlight.add(k);
    // Escape BOTH workbenchSlotScope and sharedWorkbenchScope so a detached retry triggered from
    // inside `reconcileInSlot` queues cleanly at the tail of the shared FIFO instead of running
    // unawaited inline while the slot hands off to DELETE (R9 Server Major #6, Minor #2).
    const schedule = () =>
      workbenchSlotScope.exit(() =>
        outsideWorkbenchSlot(
          () =>
            void this.withAgentOp(entry.projectId, entry.agentId, () =>
              this.enqueueWorkbench(k, async () => {
                if (this.disposed) return;
                const pending = this.pendingRecord.get(k);
                if (!pending || pending.revision !== entry.revision) return;
                const currentLoaded = this.loaded.get(k);
                if (!currentLoaded || currentLoaded.folder.revision !== entry.revision) {
                  this.pendingRecord.delete(k);
                  return;
                }
                await this.migrate(entry.projectId, entry.agentId);
                const files = await readLoadedSource(currentLoaded.folder);
                if (files === null) return;
                await this.repo(entry.projectId, entry.agentId).commitPath(
                  repoPath(currentLoaded.folder.id),
                  files,
                  `workbench ${currentLoaded.folder.id} @${currentLoaded.folder.revision}`,
                  { by: entry.by },
                );
                this.pendingRecord.delete(k);
              }),
            )
              .catch(() => undefined)
              .finally(() => {
                this.pendingRecordInFlight.delete(k);
              }),
        ),
      );
    schedule();
  }

  /**
   * Every way into an Agent's workbenches comes through here, so it waits out an import first.
   * Asked on every access, not once: until the old place is a link, a workbench can still be
   * written there and is moved in once it settles (./migrate-state.ts). Absent or linked, it
   * costs a few stats, and concurrent callers share a run.
   */
  private migrate(projectId: string, agentId: string): Promise<void> {
    return this.withAgentOp(projectId, agentId, () =>
      migrateWorkbenches(agentDir(this.paths.root, projectId, agentId), () =>
        this.engines.current(),
      ),
    );
  }

  setup(ctx: ClassCtx) {
    this.resources = ctx.resources;
    const unsubReady =
      this.engines !== undefined
        ? onAgentStateEngineReady(this.engines, () => {
            if (this.disposed || this.pendingRecord.size === 0) return;
            for (const k of [...this.pendingRecord.keys()]) {
              this.flushPendingRecord(k);
            }
          })
        : null;
    ctx.effect(() => {
      this.disposed = true;
      unsubReady?.();
      this.pendingRecord.clear();
      // First revoke EVERY loaded host generation synchronously so no timer or sibling can act
      // even if an earlier tree's disposer throws, then isolate each watcher/tree teardown (R6 #10).
      for (const l of this.loaded.values()) {
        try {
          l.revoke?.();
        } catch {
          // ignore
        }
      }
      for (const t of this.pending.values()) clearTimeout(t);
      this.pending.clear();
      for (const w of this.watchers.values()) {
        try {
          w.close();
        } catch (err) {
          this.log.line(`[workbenches] watcher close failed during shutdown: ${messageOf(err)}`);
        }
      }
      this.watchers.clear();
      for (const [k, l] of this.loaded) {
        try {
          l.tree?.dispose();
        } catch (err) {
          this.log.line(`[workbenches] ${k}: dispose failed during shutdown: ${messageOf(err)}`);
        }
      }
      this.loaded.clear();
    });
  }

  async list(projectId: string, agentId: string): Promise<WorkbenchInfo[]> {
    return this.withAgentOp(projectId, agentId, async () => {
      if (!(await this.agentConfig.exists(projectId, agentId))) return [];
      await this.migrate(projectId, agentId);
      await this.sweepPendingDeletes(projectId, agentId);
      this.watch(projectId, agentId);
      const base = workbenchesDir(this.paths.root, projectId, agentId);
      // Capture generation before reading folders so a stale list() never disposes a workbench
      // created or loaded concurrently after this snapshot (Major #4).
      const snapGen = this.nextLoadedGen;
      const folders = await listFolders(base);
      const all = !(await isSwitchedOff(base));
      const out: WorkbenchInfo[] = [];
      for (const folder of folders) {
        try {
          const { info, unloaded } = await this.settle(projectId, agentId, folder, all);
          // A marker written by hand is only seen here: what it unloaded is news to open pages.
          if (unloaded) this.notify(projectId, agentId, info);
          out.push(info);
        } catch (err) {
          // Folder was removed concurrently after `listFolders` snapshotted it (Major #4).
          if (err instanceof WorkbenchNotFound) continue;
          throw err;
        }
      }
      // Folders that went away drop their instances through the per-workbench FIFO queue,
      // rechecking disk absence inside the slot so a stale list() never disposes rollback's
      // working fallback while `package.json` is transiently moved aside (R5 Major #7).
      const alive = new Set(folders.map((f) => key(projectId, agentId, f.id)));
      for (const [k, l] of [...this.loaded]) {
        if (k.startsWith(`${projectId}/${agentId}/`) && !alive.has(k) && l.gen < snapGen) {
          await this.enqueueWorkbench(k, async () => {
            const currentLoaded = this.loaded.get(k);
            if (!currentLoaded || currentLoaded.gen >= snapGen) return;
            try {
              const live = await readExactFolder(base, currentLoaded.folder.id);
              if (live === null) {
                this.forget(projectId, agentId, currentLoaded.folder.id);
              }
            } catch {
              // Transient EACCES/EMFILE reading package.json must never evict a working runtime (R7 Minor #16).
            }
          });
        }
      }
      return out;
    });
  }

  async one(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchInfo | null> {
    if (!isWorkbenchId(workbenchId)) return null;
    return this.withAgentOp(projectId, agentId, async () => {
      if (!(await this.agentConfig.exists(projectId, agentId))) return null;
      await this.migrate(projectId, agentId);
      await this.sweepPendingDeletes(projectId, agentId, workbenchId);
      this.watch(projectId, agentId);
      const base = workbenchesDir(this.paths.root, projectId, agentId);
      const folder = await readExactFolder(base, workbenchId);
      if (folder === null) return null;
      const { info, unloaded } = await this.settle(
        projectId,
        agentId,
        folder,
        !(await isSwitchedOff(base)),
      );
      if (unloaded) this.notify(projectId, agentId, info);
      return info;
    });
  }

  async agentEnabled(projectId: string, agentId: string): Promise<boolean> {
    await this.migrate(projectId, agentId);
    return !(await isSwitchedOff(workbenchesDir(this.paths.root, projectId, agentId)));
  }

  /**
   * What the install manifest needs, read from the folder alone — NO migrate, NO watcher,
   * NO load: an anonymous request (the manifest's auth-less gate) must not be able to run
   * the folder's compile/boot lifecycle, only look at its `package.json`. The registration
   * here is the folder's declaration, not a loaded instance: tabs carry their renderer as
   * declared, `loadedAt` is this read's time, `error`/`hints` stay empty — the manifest uses
   * none of them, and anything that wants the live instance asks {@link list}.
   */
  async describe(projectId: string, agentId: string, workbenchId: string): Promise<WorkbenchInfo> {
    if (!isWorkbenchId(workbenchId)) throw new WorkbenchNotFound("no such workbench");
    const folder = await readExactFolder(
      workbenchesDir(this.paths.root, projectId, agentId),
      workbenchId,
      { readOnly: true },
    );
    if (folder === null) throw new WorkbenchNotFound("no such workbench");
    let tabs: WorkbenchTab[];
    try {
      tabs = contributedTabs(await readManifests(folder), uiBase(projectId, agentId, folder.id));
    } catch {
      // A folder that declares nothing loadable is not a workbench the manifest can name:
      // the same 404 the session-gated routes answer for an unknown id.
      throw new WorkbenchNotFound("no such workbench");
    }
    return {
      id: folder.id,
      name: folder.pkg.name,
      version: folder.pkg.version,
      revision: folder.revision,
      uiRev: folder.uiRev,
      tabs,
      loadedAt: this.clock.now().toISOString(),
      error: null,
      hints: [],
    };
  }

  async reload(
    projectId: string,
    agentId: string,
    workbenchId: string,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    return this.withAgentOp(projectId, agentId, async () => {
      const folder = await this.folder(projectId, agentId, workbenchId);
      if (!(await this.runs(projectId, agentId, folder))) throw new WorkbenchDisabled(workbenchId);
      return this.info(
        projectId,
        agentId,
        workbenchId,
        await this.load(projectId, agentId, folder, by),
      );
    });
  }

  private async reconcileInSlot(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    all: boolean,
    by?: VersionAuthor,
  ): Promise<{ info: WorkbenchInfo; loaded: boolean; unloaded: boolean }> {
    const k = key(projectId, agentId, folder.id);
    if (all && !(await isSwitchedOff(folder.dir))) {
      const current = this.loaded.get(k);
      if (current && current.folder.revision === folder.revision) {
        if (this.pendingRecord.has(k)) this.flushPendingRecord(k);
        return {
          info: await this.info(projectId, agentId, folder.id, current),
          loaded: false,
          unloaded: false,
        };
      }
      this.publish(projectId, {
        type: "workbench_building",
        projectId,
        agentId,
        workbenchId: folder.id,
      });
      const fresh = await this.loadNow(projectId, agentId, folder, by);
      return {
        info: await this.info(projectId, agentId, folder.id, fresh),
        loaded: true,
        unloaded: false,
      };
    }
    const unloaded = this.unload(k);
    const info = await this.idleInfo(
      projectId,
      agentId,
      folder,
      !(await isSwitchedOff(folder.dir)),
      await readAppCenterManifest(folder.dir, folder.id),
    );
    return { info, loaded: false, unloaded };
  }

  async withWorkbenchSlot<T>(
    projectId: string,
    agentId: string,
    workbenchId: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const k = key(projectId, agentId, workbenchId);
    return this.withAgentOp(projectId, agentId, () =>
      this.enqueueWorkbench(k, async () => {
        // Recheck Agent existence INSIDE admission so a waiting writer cannot recreate a deleted Agent (R6 #5).
        await this.agentConfig.requireExists(projectId, agentId);
        return work();
      }),
    );
  }

  async reloadIfEnabled(
    projectId: string,
    agentId: string,
    workbenchId: string,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    const k = key(projectId, agentId, workbenchId);
    const run = async (): Promise<WorkbenchInfo> => {
      const folder = await this.folder(projectId, agentId, workbenchId);
      const all = await this.agentEnabled(projectId, agentId);
      if (all && !(await isSwitchedOff(folder.dir))) {
        this.publish(projectId, {
          type: "workbench_building",
          projectId,
          agentId,
          workbenchId: folder.id,
        });
        const loaded = await this.loadNow(projectId, agentId, folder, by);
        return this.info(projectId, agentId, folder.id, loaded);
      }
      return (await this.reconcileInSlot(projectId, agentId, folder, false, by)).info;
    };
    return this.withAgentOp(projectId, agentId, () =>
      workbenchSlotScope.getStore()?.has(k) ? run() : this.enqueueWorkbench(k, run),
    );
  }

  async setEnabled(
    projectId: string,
    agentId: string,
    workbenchId: string,
    enabled: boolean,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    const k = key(projectId, agentId, workbenchId);
    return this.withAgentOp(projectId, agentId, () =>
      // Put exact lookup, switch write, AND reconcile inside ONE canonical-ID FIFO slot (R6 #6).
      this.enqueueWorkbench(k, async () => {
        const folder = await this.folder(projectId, agentId, workbenchId);
        await writeSwitch(folder.dir, enabled);
        const all = await this.agentEnabled(projectId, agentId);
        const { info, loaded } = await this.reconcileInSlot(projectId, agentId, folder, all, by);
        if (!loaded) this.notify(projectId, agentId, info);
        return info;
      }),
    );
  }

  async setAgentEnabled(
    projectId: string,
    agentId: string,
    enabled: boolean,
  ): Promise<{ workbenches: WorkbenchInfo[]; enabled: boolean }> {
    return this.withAgentOp(projectId, agentId, async () => {
      await this.agentConfig.requireExists(projectId, agentId);
      await this.migrate(projectId, agentId);
      const base = workbenchesDir(this.paths.root, projectId, agentId);
      await writeSwitch(base, enabled);
      const workbenches: WorkbenchInfo[] = [];
      for (const folder of await listFolders(base)) {
        const { info, loaded } = await this.settle(projectId, agentId, folder, enabled);
        if (!loaded) this.notify(projectId, agentId, info);
        workbenches.push(info);
      }
      return { workbenches, enabled };
    });
  }

  /**
   * The watcher's reload: only when the content differs from what is loaded, or from what the
   * load in flight is loading. An event is a hint, not an edit — Windows reports a `change` on
   * a directory when a file in it is read or written (the workbench's own state, `.build/`, and
   * a load's own reads of the folder), and reloading on those tore the tree down under the
   * request that had just written its state, or loaded the same folder twice over. The
   * revision is the content hash, so an edit always differs.
   *
   * A workbench this process has not loaded is compared with the revision its status file says
   * last loaded: the App Center watches Agents whose workbenches it only reads, and its own
   * reads would otherwise compile, on Windows, every workbench it lists.
   */
  private async reloadIfChanged(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<void> {
    return this.withAgentOp(projectId, agentId, async () => {
      if (this.disposed) return;
      const folder = await this.folder(projectId, agentId, workbenchId);
      if (!(await this.runs(projectId, agentId, folder))) return;
      const k = key(projectId, agentId, workbenchId);
      const current = this.loading.has(k)
        ? this.loadingRevision.get(k)
        : (this.loaded.get(k)?.folder.revision ?? (await readLoadStatus(folder.dir))?.revision);
      if (current === folder.revision || this.disposed) return;
      await this.load(projectId, agentId, folder);
    });
  }

  async dispatch(
    projectId: string,
    agentId: string,
    workbenchId: string,
    request: WorkbenchRequest,
  ): Promise<WorkbenchResponse> {
    const dir = agentDir(this.paths.root, projectId, agentId);
    // Keep Agent admission held across `main.handle(request)` AND extend an admitted, cancelable
    // lease over any returned async stream until completion, error, or cancellation (R6 Major #3).
    return this.withAgentOp(projectId, agentId, async () => {
      const loaded = await this.current(projectId, agentId, workbenchId);
      if (loaded.main === null) {
        return { status: 503, body: { error: loaded.error ?? "workbench is not loaded" } };
      }
      const res = await loaded.main.handle(request);
      if (res.stream === undefined) return res;
      const underlying = res.stream;
      const STREAM_DRAIN_GRACE_MS = 2000;
      let consumed = false;
      let activeIter: AsyncIterator<Uint8Array | string> | null = null;
      const inFlightSteps = new Set<Promise<unknown>>();
      let returnPromise: Promise<IteratorResult<Uint8Array | string>> | null = null;
      let iterDone = false;
      let released = false;
      let disposePromise: Promise<void> | null = null;
      const abortCtrl = new AbortController();

      const releaseLease = () => {
        if (released) return;
        released = true;
        activeIter = null;
        lease.release();
      };

      const maybeRelease = () => {
        if ((iterDone || abortCtrl.signal.aborted) && inFlightSteps.size === 0) {
          releaseLease();
        }
      };

      const trackStep = <T>(p: Promise<T>): Promise<T> => {
        inFlightSteps.add(p);
        void p.then(
          () => {
            inFlightSteps.delete(p);
            maybeRelease();
          },
          () => {
            inFlightSteps.delete(p);
            maybeRelease();
          },
        );
        return p;
      };

      const invokeReturnOnce = (
        it: AsyncIterator<Uint8Array | string>,
        value?: unknown,
      ): Promise<IteratorResult<Uint8Array | string>> => {
        if (returnPromise !== null) return returnPromise;
        if (!it.return) {
          returnPromise = Promise.resolve({ done: true as const, value: undefined });
          return returnPromise;
        }
        try {
          returnPromise = trackStep(Promise.resolve(lease.run(() => it.return!(value))));
        } catch (err) {
          returnPromise = Promise.reject(err);
        }
        return returnPromise;
      };

      // Single unified cancellation & disposal path for exclusive holds, client disconnects,
      // bodiless/HEAD responses, and pre-first-pull cancellation (R9 Server Major #9).
      const disposeStream = (): Promise<void> => {
        if (disposePromise !== null) return disposePromise;
        if (!abortCtrl.signal.aborted) abortCtrl.abort();
        iterDone = true;
        disposePromise = (async () => {
          try {
            let it = activeIter;
            if (it === null && !consumed && !released) {
              consumed = true;
              try {
                it = lease.run(() => underlying[Symbol.asyncIterator]());
                activeIter = it;
              } catch {
                it = null;
              }
            }
            if (it !== null) {
              void invokeReturnOnce(it, undefined).catch(() => undefined);
            }
            if (inFlightSteps.size > 0) {
              let timer: ReturnType<typeof setTimeout> | null = null;
              await Promise.race([
                Promise.allSettled([...inFlightSteps]),
                new Promise<void>((resolve) => {
                  timer = setTimeout(resolve, STREAM_DRAIN_GRACE_MS);
                  timer.unref();
                }),
              ]);
              if (timer !== null) clearTimeout(timer);
            }
          } finally {
            releaseLease();
          }
        })();
        return disposePromise;
      };

      const lease = acquireAgentStateLease(dir, () => {
        void disposeStream();
      });

      const wrappedStream: DisposableStream = {
        [STREAM_DISPOSE]: disposeStream,
        [Symbol.asyncIterator](): AsyncIterator<Uint8Array | string> {
          if (consumed) {
            throw new Error("workbench response stream can only be consumed once");
          }
          consumed = true;
          if (abortCtrl.signal.aborted) {
            iterDone = true;
            void disposeStream();
            return {
              next: () => Promise.resolve({ done: true as const, value: undefined }),
              return: () => Promise.resolve({ done: true as const, value: undefined }),
            };
          }
          let inner: AsyncIterator<Uint8Array | string>;
          try {
            inner = lease.run(() => underlying[Symbol.asyncIterator]());
          } catch (err) {
            iterDone = true;
            maybeRelease();
            throw err;
          }
          activeIter = inner;
          const markDone = () => {
            iterDone = true;
            activeIter = null;
            if (disposePromise === null) maybeRelease();
          };
          return {
            async next() {
              if (iterDone || abortCtrl.signal.aborted) {
                markDone();
                return { done: true as const, value: undefined };
              }
              // Attach ONE removable abort listener for the current in-flight read only so memory
              // stays O(1) across long-lived streams (R9 Server Minor #5).
              let onAbort: (() => void) | null = null;
              try {
                const stepPromise = trackStep(Promise.resolve(lease.run(() => inner.next())));
                void stepPromise.catch(() => undefined);
                const abortRace = new Promise<{ kind: "canceled" }>((resolve) => {
                  if (abortCtrl.signal.aborted) {
                    resolve({ kind: "canceled" });
                    return;
                  }
                  onAbort = () => resolve({ kind: "canceled" });
                  abortCtrl.signal.addEventListener("abort", onAbort, { once: true });
                });
                const raced = await Promise.race([
                  stepPromise.then((step) => ({ kind: "step" as const, step })),
                  abortRace,
                ]);
                if (raced.kind === "canceled" || abortCtrl.signal.aborted) {
                  markDone();
                  return { done: true as const, value: undefined };
                }
                if (raced.step.done) markDone();
                return raced.step;
              } catch (err) {
                // Route pull failures through the bounded disposer so custom iterators still get
                // `.return()` cleanup even though ReadableStream.controller.error skips cancel() (R10 Minor #2).
                await disposeStream();
                if (abortCtrl.signal.aborted && iterDone) {
                  throw err;
                }
                throw err;
              } finally {
                if (onAbort !== null) {
                  abortCtrl.signal.removeEventListener("abort", onAbort);
                }
              }
            },
            async return() {
              await disposeStream();
              return { done: true as const, value: undefined };
            },
            async throw(err?: unknown) {
              try {
                if (inner.throw) {
                  return await trackStep(Promise.resolve(lease.run(() => inner.throw!(err))));
                }
                throw err;
              } finally {
                markDone();
              }
            },
          };
        },
      };
      return { ...res, stream: wrappedStream };
    });
  }

  async uiFile(
    projectId: string,
    agentId: string,
    workbenchId: string,
    rel: string,
  ): Promise<(WorkbenchUiFile & { bytesBase64: string }) | null> {
    if (!isWorkbenchId(workbenchId)) return null;
    return this.withAgentOp(projectId, agentId, async () => {
      await this.migrate(projectId, agentId);
      const base = workbenchesDir(this.paths.root, projectId, agentId);
      if (!(await hasExactEntry(base, workbenchId))) return null;
      const dir = path.join(base, workbenchId);
      await this.refuseIfOff(projectId, agentId, workbenchId, dir);
      // No default document: which page a tab shows is what its contribution says.
      if (!isSafeRelPath(rel)) return null;
      const onDisk = path.join(dir, UI_DIR, rel);
      if (await isFile(onDisk)) {
        // Read the file bytes INSIDE admission so an archive overwrite cannot swap files between
        // lookup and route read (R6 Major #2).
        const bytesBase64 = (await fs.promises.readFile(onDisk)).toString("base64");
        if (!/\.html?$/i.test(rel)) return { path: onDisk, bytesBase64, compiled: null };
        const build = await this.uiBuild(projectId, agentId, workbenchId);
        return { path: onDisk, bytesBase64, compiled: build === null ? null : this.runtimeLinks() };
      }
      // What a TSX page compiled to, from the instance that is serving.
      if (!rel.endsWith(".js")) return null;
      const build = await this.uiBuild(projectId, agentId, workbenchId);
      if (build === null) return null;
      const emitted = path.join(dir, BUILD_DIR, build, UI_DIR, rel);
      if (!(await isFile(emitted))) return null;
      const bytesBase64 = (await fs.promises.readFile(emitted)).toString("base64");
      return { path: emitted, bytesBase64, compiled: null };
    });
  }

  async uiRuntimeFile(
    projectId: string,
    agentId: string,
    workbenchId: string,
    rel: string,
  ): Promise<WorkbenchUiRuntimeFile | null> {
    if (!(await this.exists(projectId, agentId, workbenchId))) return null;
    return (await this.runtime()?.file(rel)) ?? null;
  }

  async exists(projectId: string, agentId: string, workbenchId: string): Promise<boolean> {
    if (!isWorkbenchId(workbenchId)) return false;
    return this.withAgentOp(projectId, agentId, () =>
      this.enqueueWorkbench(key(projectId, agentId, workbenchId), async () => {
        await this.migrate(projectId, agentId);
        // Sweep ONLY the requested ID inside its own slot to avoid cross-slot lock inversion (R10 Major #4).
        await this.sweepPendingDeletes(projectId, agentId, workbenchId);
        const base = workbenchesDir(this.paths.root, projectId, agentId);
        if (!(await hasExactEntry(base, workbenchId))) return false;
        const dir = path.join(base, workbenchId);
        await recoverInterruptedRestore(dir);
        // A folder without package.json is not a workbench (./store.ts).
        if (!(await isFile(path.join(dir, "package.json")))) return false;
        await this.refuseIfOff(projectId, agentId, workbenchId, dir);
        return true;
      }),
    );
  }

  async iconSvg(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<{ kind: "svg" | "png"; data: string } | null> {
    if (!isWorkbenchId(workbenchId)) return null;
    // Public manifest fallback must stay strictly read-only just like describe() (R10 Minor #1).
    const folder = await readExactFolder(
      workbenchesDir(this.paths.root, projectId, agentId),
      workbenchId,
      { readOnly: true },
    );
    return folder?.iconSvg ?? null;
  }

  async history(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchVersion[]> {
    if (!isWorkbenchId(workbenchId)) return [];
    return this.withAgentOp(projectId, agentId, async () => {
      await this.migrate(projectId, agentId);
      await this.sweepPendingDeletes(projectId, agentId, workbenchId);
      const base = workbenchesDir(this.paths.root, projectId, agentId);
      const dir = path.join(base, workbenchId);
      // Reject case aliases on case-insensitive volumes: if `dir` resolves on disk yet `base` does
      // not have an exact entry named `workbenchId`, this spelling is an alias, not a distinct ID (R5 Major #8).
      const onDisk = await fs.promises.lstat(dir).catch(() => null);
      if (onDisk !== null && !(await hasExactEntry(base, workbenchId))) return [];
      return this.fromRepo(key(projectId, agentId, workbenchId), () =>
        this.repo(projectId, agentId).history(repoPath(workbenchId)),
      );
    });
  }

  async rollback(
    projectId: string,
    agentId: string,
    workbenchId: string,
    revision: string,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    const k = key(projectId, agentId, workbenchId);
    return this.withAgentOp(projectId, agentId, async () => {
      // Execute restore AND its corresponding reload/record in ONE FIFO slot so concurrent
      // rollbacks can never swap restored content with another requester's `by` identity (Major #5).
      return this.enqueueWorkbench(k, async () => {
        const folder = await this.folder(projectId, agentId, workbenchId);
        if (!/^[0-9a-f]{12}$/.test(revision)) throw new WorkbenchNotFound("no such version");
        const t = this.pending.get(k);
        if (t) clearTimeout(t);
        this.pending.delete(k);
        await restoreSourceFromDir(folder, async (incoming) => {
          const extracted = await this.fromRepo(k, () =>
            this.repo(projectId, agentId).extractAt(repoPath(workbenchId), revision, incoming, {
              validatePath: (fileRel) => {
                if (!isSourcePath(fileRel))
                  throw new Error(`that version holds ${fileRel}, which is not workbench source`);
              },
            }),
          );
          if (extracted === null) {
            throw new WorkbenchNotFound("no such version");
          }
          return extracted;
        });
        const restored = await this.folder(projectId, agentId, workbenchId);
        if (await this.runs(projectId, agentId, restored)) {
          this.publish(projectId, {
            type: "workbench_building",
            projectId,
            agentId,
            workbenchId: restored.id,
          });
          const loaded = await this.loadNow(projectId, agentId, restored, by);
          return this.info(projectId, agentId, workbenchId, loaded);
        }
        this.unload(k);
        return this.idleInfo(
          projectId,
          agentId,
          restored,
          !(await isSwitchedOff(restored.dir)),
          await readAppCenterManifest(restored.dir, restored.id),
        );
      });
    });
  }

  async remove(
    projectId: string,
    agentId: string,
    workbenchId: string,
    by?: VersionAuthor,
    opts?: { expectedPlugin?: string },
  ): Promise<void> {
    const k = key(projectId, agentId, workbenchId);
    return this.withAgentOp(projectId, agentId, async () => {
      // Keep the ENTIRE removal — ownership recheck, staging rename, repo.removePath, aux cleanup,
      // and forget — inside the shared per-workbench FIFO slot so concurrent installs/deletes
      // serialize cleanly (R7 Majors #9 & #10).
      await this.enqueueWorkbench(k, async () => {
        const folder = await this.folder(projectId, agentId, workbenchId);
        if (opts?.expectedPlugin !== undefined) {
          const installed = await listInstalledWorkbenches(this.paths.root, projectId, agentId);
          if (!installed.some((w) => w.name === folder.id && w.plugin === opts.expectedPlugin)) {
            throw new WorkbenchNotFound(workbenchId);
          }
        }
        this.removing.add(k);
        try {
          // Fence the live host and drain any in-flight state write FIRST so an old handler cannot
          // write `state.json` or recreate `dataDir` during/after DELETE cleanup (R8 Major #14).
          this.unload(k);
          const cell = this.stateCells.get(k);
          if (cell) await cell.queue.catch(() => undefined);

          const root = this.paths.root;
          const agent = agentDir(root, projectId, agentId);
          const baseDir = path.dirname(folder.dir);
          // Strict repo presence check: transient EIO/EACCES must fail DELETE rather than silently
          // skipping Git subtree removal (R8 Major #12).
          const hasStateRepo = await this.hasAgentStateRepoStrict(agent);

          // Write durable DELETE intent BEFORE staging rename so crash recovery always knows
          // whether to roll forward or abort, and only retires the intent after Git removal +
          // staged files + auxiliary data/cache/state dirs are all removed (R9 Server Major #5).
          const trashName = `.deleting-${folder.id}-${randomBytes(4).toString("hex")}${TMP_SUFFIX}`;
          const trashDir = path.join(baseDir, trashName);
          await writeDeleteIntent(agent, {
            version: 1,
            id: folder.id,
            trashName,
            phase: "deleting",
          });
          try {
            await fs.promises.rename(folder.dir, trashDir);
          } catch (renErr) {
            // Only clear intent when the staging rename itself failed (folder is still live).
            await clearDeleteIntent(agent, folder.id).catch(() => undefined);
            throw renErr;
          }
          // Flush the staging rename OUTSIDE the rename catch so an fsync failure never clears the
          // durable intent and strands the staged folder (R10 Server Major #2).
          await fsyncDir(baseDir);

          if (hasStateRepo) {
            try {
              await this.repo(projectId, agentId).removePath(
                repoPath(workbenchId),
                `workbench ${workbenchId}: removed`,
                { by },
              );
            } catch (repoErr) {
              // Persist "aborting" intent FIRST; only attempt rename-back once the abort decision is
              // durable so crash recovery can never disagree with our outcome (R10 Server Major #2).
              try {
                await writeDeleteIntent(agent, {
                  version: 1,
                  id: folder.id,
                  trashName,
                  phase: "aborting",
                });
                await fs.promises.rename(trashDir, folder.dir);
                await fsyncDir(baseDir);
                await clearDeleteIntent(agent, folder.id).catch(() => undefined);
              } catch (restoreErr) {
                this.log.line(
                  `[workbenches] ${k}: failed to abort staged folder after git removePath error: ${messageOf(restoreErr)}`,
                );
              }
              throw repoErr;
            }
          }

          let cleanupFailed = false;
          await fs.promises
            .rm(trashDir, {
              recursive: true,
              force: true,
              maxRetries: 5,
              retryDelay: 100,
            })
            .catch((err: unknown) => {
              cleanupFailed = true;
              this.log.line(
                `[workbenches] ${k}: staged ${trashDir} not removed: ${messageOf(err)}`,
              );
            });
          for (const [base, dir] of [
            [agent, workbenchDataDir(root, projectId, agentId, folder.id)],
            [agent, workbenchCacheDir(root, projectId, agentId, folder.id)],
            [root, workbenchStateDir(root, projectId, agentId, folder.id)],
          ] as const) {
            await removeBelow(base, dir).catch((err: unknown) => {
              cleanupFailed = true;
              this.log.line(`[workbenches] ${k}: ${dir} not removed: ${messageOf(err)}`);
            });
          }
          if (!cleanupFailed) {
            await clearDeleteIntent(agent, folder.id).catch(() => undefined);
          }
          this.pendingRecord.delete(k);
          this.stateCells.delete(k);
          this.publish(projectId, { type: "workbench_removed", projectId, agentId, workbenchId });
        } finally {
          this.removing.delete(k);
        }
      });
    });
  }

  async appCenter(
    projectId: string,
    hidden = false,
    unavailable?: AppCenterUnavailable,
  ): Promise<AppCenterShortcut[]> {
    const out: AppCenterShortcut[] = [];
    // The index's order is the Agents list's (created, then id); a row whose folder is no longer
    // an Agent is not one the list shows either.
    for (const row of this.agents.list(projectId)) {
      const { agentId } = row;
      await this.withAgentOp(projectId, agentId, async () => {
        if (!(await this.agentConfig.exists(projectId, agentId))) {
          unavailable?.agents.push(agentId);
          return;
        }
        // One Agent whose older layout cannot be moved is left out, not the whole App Center.
        try {
          await this.migrate(projectId, agentId);
        } catch (err) {
          unavailable?.agents.push(agentId);
          this.log.line(`[workbenches] ${projectId}/${agentId}: ${messageOf(err)}`);
          return;
        }
        // An edit made while the App Center is open loads, and the load is announced.
        this.watch(projectId, agentId);
        const base = workbenchesDir(this.paths.root, projectId, agentId);
        // With the Agent-wide switch off none of its workbenches runs, so none has a tile.
        if (!hidden && (await isSwitchedOff(base))) {
          unavailable?.agents.push(agentId);
          return;
        }
        const agentName = (await this.agentConfig.readCardMeta(projectId, agentId)).name ?? agentId;
        const shortcuts = await agentShortcuts(
          projectId,
          { agentId, agentName },
          base,
          (workbenchId) => this.building(key(projectId, agentId, workbenchId)),
          hidden ? "hidden" : "appCenter",
          unavailable,
        );
        // The plugin that installed each, from its receipt; receipts that will not read name none,
        // and the tiles still list.
        const installedBy = new Map(
          (await listInstalledWorkbenches(this.paths.root, projectId, agentId).catch(() => [])).map(
            (w) => [w.name, w.plugin],
          ),
        );
        for (const shortcut of shortcuts) {
          const plugin = installedBy.get(shortcut.workbenchId);
          out.push(plugin === undefined ? shortcut : { ...shortcut, plugin });
        }
      });
    }
    return out;
  }

  async appCenterIcon(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<IconImage | null> {
    if (!isWorkbenchId(workbenchId)) return null;
    return this.withAgentOp(projectId, agentId, async () => {
      await this.migrate(projectId, agentId);
      const base = workbenchesDir(this.paths.root, projectId, agentId);
      if (!(await hasExactEntry(base, workbenchId))) return null;
      return readAppCenterIcon(path.join(base, workbenchId), workbenchId);
    });
  }

  async sidebar(projectId: string, agentId: string): Promise<AppCenterShortcut[]> {
    return this.withAgentOp(projectId, agentId, async () => {
      // Recheck Agent existence inside admission so a request queued behind deletion never registers
      // an orphan watcher on a deleted Agent directory (R8 Minor #3).
      if (!(await this.agentConfig.exists(projectId, agentId))) return [];
      await this.migrate(projectId, agentId);
      await this.sweepPendingDeletes(projectId, agentId);
      // An edit made while the list is shown loads, and the load is announced.
      this.watch(projectId, agentId);
      const base = workbenchesDir(this.paths.root, projectId, agentId);
      // With the Agent-wide switch off none of its workbenches runs, so none has a row.
      if (await isSwitchedOff(base)) return [];
      const agentName = (await this.agentConfig.readCardMeta(projectId, agentId)).name ?? agentId;
      return agentShortcuts(
        projectId,
        { agentId, agentName },
        base,
        (workbenchId) => this.building(key(projectId, agentId, workbenchId)),
        "sidebar",
      );
    });
  }

  async setSidebar(
    projectId: string,
    agentId: string,
    workbenchId: string,
    show: boolean,
  ): Promise<WorkbenchInfo> {
    const k = key(projectId, agentId, workbenchId);
    return this.withAgentOp(projectId, agentId, () =>
      // Put exact lookup, sidebar marker write, AND reconcile in ONE canonical-ID FIFO slot (R6 #6).
      this.enqueueWorkbench(k, async () => {
        const folder = await this.folder(projectId, agentId, workbenchId);
        await writeSwitch(folder.dir, show, HIDDEN_FROM_SIDEBAR);
        const all = await this.agentEnabled(projectId, agentId);
        const { info, loaded } = await this.reconcileInSlot(projectId, agentId, folder, all);
        if (!loaded) this.notify(projectId, agentId, info);
        return info;
      }),
    );
  }

  async setAppCenter(
    projectId: string,
    agentId: string,
    workbenchId: string,
    show: boolean,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    const k = key(projectId, agentId, workbenchId);
    return this.withAgentOp(projectId, agentId, async () => {
      // Put manifest read, write, AND corresponding reload/unload in ONE workbench FIFO slot so
      // an App Center toggle can never overwrite a concurrent rollback's manifest (R5 Major #9).
      return this.enqueueWorkbench(k, async () => {
        const folder = await this.folder(projectId, agentId, workbenchId);
        const t = this.pending.get(k);
        if (t) clearTimeout(t);
        this.pending.delete(k);
        try {
          await writeAppCenterShow(folder.dir, show);
        } catch (err) {
          if (!(err instanceof AppCenterManifestInvalid)) throw err;
          throw new HttpError(
            409,
            "workbench_manifest_invalid",
            `The workbench's ${err.message}, so it cannot be changed from here.`,
          );
        }
        const updated = await this.folder(projectId, agentId, workbenchId);
        if (await this.runs(projectId, agentId, updated)) {
          this.publish(projectId, {
            type: "workbench_building",
            projectId,
            agentId,
            workbenchId: updated.id,
          });
          const loaded = await this.loadNow(projectId, agentId, updated, by);
          return this.info(projectId, agentId, updated.id, loaded);
        }
        this.unload(k);
        return this.idleInfo(
          projectId,
          agentId,
          updated,
          !(await isSwitchedOff(updated.dir)),
          await readAppCenterManifest(updated.dir, updated.id),
        );
      });
    });
  }

  async releaseAgent(projectId: string, agentId: string): Promise<void> {
    const agentKey = `${projectId}/${agentId}`;
    // On Windows a recursive watcher holds its folder open, and a folder held open cannot be
    // moved; everywhere, a reload or a load finishing late would write `.build/` back into it.
    this.watchers.get(agentKey)?.close();
    this.watchers.delete(agentKey);
    const prefix = key(projectId, agentId, "");
    for (const [k, t] of this.pending) {
      if (!k.startsWith(prefix)) continue;
      clearTimeout(t);
      this.pending.delete(k);
    }
    const dir = agentDir(this.paths.root, projectId, agentId);
    while (true) {
      await drainAgentStateAccess(dir);
      await drainAgentWorkbenchSlots(dir);
      const activeLoads = [...this.loading].filter(([k]) => k.startsWith(prefix)).map(([, p]) => p);
      const activeState = [...this.stateCells]
        .filter(([k]) => k.startsWith(prefix))
        .map(([, c]) => c.queue);
      if (activeLoads.length === 0) {
        if (activeState.length > 0) await Promise.allSettled(activeState);
        break;
      }
      await Promise.allSettled([...activeLoads, ...activeState]);
    }
    for (const [k, l] of this.loaded) {
      if (!k.startsWith(prefix)) continue;
      try {
        l.tree?.dispose();
      } catch (err) {
        this.log.line(`[workbenches] ${k}: dispose failed during release: ${messageOf(err)}`);
      }
      this.loaded.delete(k);
    }
    for (const k of [...this.stateCells.keys()]) {
      if (k.startsWith(prefix)) this.stateCells.delete(k);
    }
    for (const k of [...this.pendingRecord.keys()]) {
      if (k.startsWith(prefix)) this.pendingRecord.delete(k);
    }
  }

  async whileReleased<T>(projectId: string, agentId: string, work: () => Promise<T>): Promise<T> {
    // Hold the unified per-Agent admission gate FIRST so service ops, ZIP uploads, plugin
    // installs, and migrations are all blocked and drained before releasing and swapping (R5 Majors #1 & #2).
    return whileAgentMigrationHeld(agentDir(this.paths.root, projectId, agentId), async () => {
      await this.releaseAgent(projectId, agentId);
      return await work();
    });
  }

  // ---- internals ------------------------------------------------------------------

  /**
   * A load of the workbench is under way or queued behind another. The watcher's settle window
   * does not count: a change event there may turn out to change nothing (Windows reports one
   * when a file is read), and then no load starts and no event follows to end it.
   * `workbench_building` marks the start of every load that does run.
   */
  private building(k: string): boolean {
    return this.loading.has(k);
  }

  private async folder(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchFolder> {
    if (!isWorkbenchId(workbenchId)) throw new WorkbenchNotFound("no such workbench");
    await this.migrate(projectId, agentId);
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    const folder = await readExactFolder(base, workbenchId);
    if (!folder) throw new WorkbenchNotFound("no such workbench");
    return folder;
  }

  /** The Web App's files this server serves, where the page runtime travels (./ui-runtime.ts). */
  private webFiles(): WebFiles {
    return this.hmr.resolveWebSource() ?? { kind: "dir", dir: this.config.webDist };
  }

  /** The page runtime, or null when this server has none or cannot read it. */
  private runtime(): UiRuntime | null {
    try {
      return openUiRuntime(this.webFiles());
    } catch (err) {
      this.log.line(`[workbenches] ${messageOf(err)}`);
      return null;
    }
  }

  /** What a compiled page's import map names; null leaves the page as written. */
  private runtimeLinks(): WorkbenchUiRuntime | null {
    const manifest = this.runtime()?.manifest;
    return manifest === undefined
      ? null
      : { imports: manifest.imports, stylesheet: manifest.stylesheet };
  }

  /**
   * The serving instance's compiled-pages revision. A page can be asked for before anything
   * in this process listed its workbench (a frame reloading after a restart), so an instance
   * not yet loaded is loaded first.
   */
  private async uiBuild(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<string | null> {
    const loaded = this.loaded.get(key(projectId, agentId, workbenchId));
    if (loaded) return loaded.uiBuild;
    try {
      return (await this.current(projectId, agentId, workbenchId)).uiBuild;
    } catch (err) {
      if (err instanceof WorkbenchNotFound) return null;
      throw err;
    }
  }

  private async current(projectId: string, agentId: string, workbenchId: string): Promise<Loaded> {
    const folder = await this.folder(projectId, agentId, workbenchId);
    if (!(await this.runs(projectId, agentId, folder))) throw new WorkbenchDisabled(workbenchId);
    const k = key(projectId, agentId, workbenchId);
    const existing = this.loaded.get(k);
    if (existing && existing.folder.revision === folder.revision) {
      if (this.pendingRecord.has(k)) this.flushPendingRecord(k);
      return existing;
    }
    return this.load(projectId, agentId, folder);
  }

  /** A loaded instance, which runs, so both its switches are on. */
  private async info(
    projectId: string,
    agentId: string,
    id: string,
    l: Loaded,
  ): Promise<WorkbenchInfo> {
    const { icon } = l.appCenter;
    return {
      id,
      name: l.folder.pkg.name,
      version: l.folder.pkg.version,
      revision: l.folder.revision,
      uiRev: l.folder.uiRev,
      tabs: l.tabs,
      loadedAt: l.loadedAt,
      error: l.error,
      hints: hintsOf(l),
      showInSidebar: !(await isSwitchedOff(l.folder.dir, HIDDEN_FROM_SIDEBAR)),
      enabled: true,
      ...(l.appCenter.appCenter !== undefined ? { appCenter: l.appCenter.appCenter } : {}),
      ...(icon !== undefined ? { icon: appCenterIconRef(projectId, agentId, id, icon) } : {}),
    };
  }

  /** One that does not run, from its folder alone (see WorkbenchInfo). */
  private async idleInfo(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    enabled: boolean,
    declared: AppCenterManifest,
  ): Promise<WorkbenchInfo> {
    const { appCenter, icon } = declared;
    return {
      id: folder.id,
      name: folder.pkg.name,
      version: folder.pkg.version,
      revision: folder.revision,
      uiRev: folder.uiRev,
      tabs: [],
      loadedAt: null,
      error: null,
      hints: [],
      showInSidebar: !(await isSwitchedOff(folder.dir, HIDDEN_FROM_SIDEBAR)),
      enabled,
      ...(appCenter !== undefined ? { appCenter } : {}),
      ...(icon !== undefined
        ? { icon: appCenterIconRef(projectId, agentId, folder.id, icon) }
        : {}),
    };
  }

  /** Whether the workbench runs: neither its own off-marker nor the Agent's is there. */
  private async runs(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
  ): Promise<boolean> {
    return (
      !(await isSwitchedOff(workbenchesDir(this.paths.root, projectId, agentId))) &&
      !(await isSwitchedOff(folder.dir))
    );
  }

  /** A workbench that exists and does not run is refused; a missing one is left to the caller's 404. */
  private async refuseIfOff(
    projectId: string,
    agentId: string,
    workbenchId: string,
    dir: string,
  ): Promise<void> {
    if (!(await isFile(path.join(dir, "package.json")))) return;
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    if ((await isSwitchedOff(base)) || (await isSwitchedOff(dir))) {
      throw new WorkbenchDisabled(workbenchId);
    }
  }

  /**
   * Brings one workbench in line with its switches (`all` is the Agent's): when it runs, loaded
   * unless the loaded instance already has this revision; otherwise unloaded, after any load in
   * flight has finished, and answered from its folder. `loaded` says a load ran (and announced
   * itself), `unloaded` that an instance was let go.
   */
  private async settle(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    all: boolean,
    by?: VersionAuthor,
  ): Promise<{ info: WorkbenchInfo; loaded: boolean; unloaded: boolean }> {
    const k = key(projectId, agentId, folder.id);
    const own = !(await isSwitchedOff(folder.dir));
    if (own && all) {
      const current = this.loaded.get(k);
      if (current && current.folder.revision === folder.revision) {
        if (this.pendingRecord.has(k)) this.flushPendingRecord(k);
        return {
          info: await this.info(projectId, agentId, folder.id, current),
          loaded: false,
          unloaded: false,
        };
      }
      try {
        const fresh = await this.load(projectId, agentId, folder, by);
        return {
          info: await this.info(projectId, agentId, folder.id, fresh),
          loaded: true,
          unloaded: false,
        };
      } catch (err) {
        if (!(err instanceof WorkbenchDisabled)) throw err;
      }
    }
    // Serialize unload through the per-workbench FIFO queue and recheck live switches on disk so
    // an older disable cannot dispose OR report idle info for a concurrently re-enabled workbench (R5 Minor #10).
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    const outcome = await this.enqueueWorkbench(k, async () => {
      const live = await readExactFolder(base, folder.id);
      if (live !== null && (await this.runs(projectId, agentId, live))) {
        const current = this.loaded.get(k);
        if (current && current.folder.revision === live.revision) {
          return {
            info: await this.info(projectId, agentId, live.id, current),
            loaded: false,
            unloaded: false,
          };
        }
        const fresh = await this.loadNow(projectId, agentId, live, by);
        return {
          info: await this.info(projectId, agentId, live.id, fresh),
          loaded: true,
          unloaded: false,
        };
      }
      const unloaded = this.unload(k);
      const info = await this.idleInfo(
        projectId,
        agentId,
        live ?? folder,
        !(await isSwitchedOff(folder.dir)),
        await readAppCenterManifest(folder.dir, folder.id),
      );
      return { info, loaded: false, unloaded };
    });
    return outcome;
  }

  /** Lets go of a loaded instance — its tree, and with it its subscriptions — and a pending reload. */
  private unload(k: string): boolean {
    const t = this.pending.get(k);
    if (t) clearTimeout(t);
    this.pending.delete(k);
    const loaded = this.loaded.get(k);
    // Keep `this.stateCells.get(k)` across unload/re-enable so any already-running state write
    // drains in order before a newly enabled host reads `state.json` (R6 Major #8).
    if (!loaded) return false;
    try {
      loaded.revoke?.();
    } catch {
      // ignore
    }
    try {
      loaded.tree?.dispose();
    } catch (err) {
      this.log.line(`[workbenches] ${k}: dispose failed during unload: ${messageOf(err)}`);
    }
    this.loaded.delete(k);
    return true;
  }

  /**
   * One load at a time per workbench. The watcher and a request can both ask while the
   * compiler is still running for the last edit; the later one waits and then loads what
   * is on disk by then, so versions are recorded in order and never concurrently. `by` is the
   * member whose request asked for it, who the version it records is by; a caller that shares
   * a load already running for the same revision shares its author too.
   */
  private load(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    by?: VersionAuthor,
  ): Promise<Loaded> {
    const k = key(projectId, agentId, folder.id);
    // The tab list, iframe and watcher can arrive together. They share one load of the same
    // revision instead of recompiling it and disposing its newly created tree for each caller.
    // Coalesce ONLY when the in-flight load is STILL the eligible FIFO tail (no removal, rollback,
    // toggle, or unload was queued after it, R5 Major #6).
    const dir = agentDir(this.paths.root, projectId, agentId);
    const inFlight = this.loading.get(k);
    // Coalesce ONLY when the in-flight load is still at the true tail of the shared FIFO (including
    // any plugin installs/updates queued via `withWorkbenchSlot`, R9 Server Major #6).
    if (
      inFlight &&
      this.loadingRevision.get(k) === folder.revision &&
      this.loadingSeq.get(k) === getWorkbenchSlotSeq(dir, folder.id)
    ) {
      return inFlight;
    }
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    const run = this.enqueueWorkbench(k, async () => {
      const current = await readExactFolder(base, folder.id);
      // Never fall back to a deleted snapshot or recreate a removed directory via status writes (Major #4).
      if (current === null) throw new WorkbenchNotFound(`no workbench '${folder.id}'`);
      // Checked in the queue, after the loads/mutations before it: a switch turned off since this
      // was asked for is what wins (setEnabled waits for every load queued before its marker).
      if (!(await this.runs(projectId, agentId, current))) throw new WorkbenchDisabled(folder.id);
      if (this.loading.get(k) === run) this.loadingRevision.set(k, current.revision);
      return this.loadNow(projectId, agentId, current, by);
    });
    const seq = getWorkbenchSlotSeq(dir, folder.id);
    this.loading.set(k, run);
    this.loadingRevision.set(k, folder.revision);
    this.loadingSeq.set(k, seq);
    // Once per run: a caller that shares the run above hears nothing new.
    this.publish(projectId, {
      type: "workbench_building",
      projectId,
      agentId,
      workbenchId: folder.id,
    });
    void run
      .finally(() => {
        if (this.loading.get(k) === run) {
          this.loading.delete(k);
          this.loadingRevision.delete(k);
          this.loadingSeq.delete(k);
        }
        this.reclaimStateCellIfIdle(k);
      })
      .catch(() => undefined);
    return run;
  }

  /** Boots the folder; on failure keeps the previous instance and reports the error. */
  private async loadNow(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    by?: VersionAuthor,
  ): Promise<Loaded> {
    const k = key(projectId, agentId, folder.id);
    const previous = this.loaded.get(k);
    const loadedAt = this.clock.now().toISOString();
    let next: Loaded;
    /** The tree this attempt booted, so a later throw can let it go instead of leaking it. */
    let booted: { dispose: () => void } | null = null;
    /** Revocation handle for this attempt's host: ALWAYS flipped on failure even if bootModules throws (R5 Major #4). */
    let hostState: { disposed: boolean } | null = null;
    /** Its handler's subscriptions (./subscribe.ts): they end with the tree, or here if it never serves. */
    let subscriptions: WorkbenchSubscriptions | null = null;
    /** Its compiled pages, emitted aside until the load has succeeded. */
    let pages: UiBuild | null = null;
    let published = false;
    // Read whether or not the load succeeds: what the files declare is not the serving instance's.
    const appCenter = await readAppCenterManifest(folder.dir, folder.id);
    try {
      const manifests = await readManifests(folder);
      const tabs = contributedTabs(manifests, uiBase(projectId, agentId, folder.id));
      const ts = await loadTypeScript(this.hmr.assetsDir());
      // A new workbench takes its types from THIS harness; one that has them keeps them, and
      // they are its side of the comparison below.
      installHarnessTypes(
        folder.dir,
        table as unknown as IfaceTable,
        [HOST_IFACE, MAIN_IFACE],
        this.clock.now(),
      );
      const entry = compileWorkbench(
        ts,
        folder.dir,
        folder.revision,
        nodeTypesRoot(this.hmr.assetsDir()),
      );
      // Pages in TSX are the same load's second program, checked against the runtime this
      // server serves them with; a folder of plain pages never touches the runtime.
      if (hasTsxPages(folder.files)) {
        pages = compileWorkbenchUi(ts, folder, requireUiRuntime(this.webFiles()));
      }
      const written = readHarnessTable(folder.dir);
      if (typeof written === "string") throw new Error(written);
      const fit = checkIfaces(
        ts,
        table as unknown as IfaceTable,
        written,
        ifaceQuestions(manifests),
      );
      // An interface the workbench names but holds no types for cannot be compared, and for a
      // workbench that is a problem, not a pass.
      const misfits = [
        ...fit.uncompared.map(
          (q) => `${q}: not among the types this workbench was written against`,
        ),
        ...fit.problems,
      ];
      if (misfits.length > 0) throw new Error(misfits.join("\n"));
      const root = await loadDefs(manifests, entry);
      const own = new WorkbenchSubscriptions({
        channels: this.channels,
        statusOf: (sessionId) => this.runner.statusOf(sessionId),
        now: () => this.clock.now().getTime(),
        log: (line) => this.log.line(`[workbench ${folder.id}] ${line}`),
      });
      subscriptions = own;
      const attemptHostState = { disposed: false };
      hostState = attemptHostState;
      const host = await this.host(
        projectId,
        agentId,
        folder,
        own,
        () => attemptHostState.disposed,
      );
      const modules = await bootModules(root, {
        ifaces: table as unknown as IfaceTable,
        resources: this.resources!,
        published: {
          ifaces: { [HOST_MODULE]: { host: hostDecl() }, [WEB_MODULE]: { web: webSlotsDecl() } },
          values: { [HOST_MODULE]: { host }, [WEB_MODULE]: { web: {} } },
        },
      });
      // Whatever lets this tree go — a reload replacing it, a removal, the platform going away —
      // ends its handler's subscriptions and blocks stale host.setState() writes.
      const tree: ModuleTree = {
        ...modules,
        dispose: () => {
          attemptHostState.disposed = true;
          try {
            modules.dispose();
          } finally {
            own.close();
          }
        },
      };
      // Take ownership of `booted` BEFORE any fallible `tree.api()` / `pages.commit()` call (R5 Major #4).
      booted = tree;
      const alias = Object.entries(root.manifest.provides).find(
        ([, ref]) => ref === MAIN_IFACE,
      )![0];
      const main = tree.api<Loaded["main"]>(ROOT_MODULE, alias);
      // In place before this tree serves, and before anything the old one served is let go.
      pages?.commit();
      next = {
        gen: this.nextLoadedGen++,
        folder,
        tree,
        revoke: () => {
          attemptHostState.disposed = true;
        },
        main,
        tabs,
        loadedAt,
        error: null,
        uiBuild: pages === null ? null : folder.revision,
        appCenter,
      };
      // Publish the replacement BEFORE post-publication cleanup (kept outside this boot catch, R5 Major #5).
      if (!this.disposed) {
        this.loaded.set(k, next);
      }
      published = true;
    } catch (err) {
      const error = messageOf(err);
      this.log.line(`[workbenches] ${k}@${folder.revision}: ${error}`);
      // Always revoke the failed attempt's host even if bootModules threw before creating `tree` (R5 Major #4).
      if (hostState !== null) hostState.disposed = true;
      try {
        booted?.dispose();
      } catch (disposeErr) {
        this.log.line(
          `[workbenches] ${k}@${folder.revision}: failed-boot dispose error: ${messageOf(disposeErr)}`,
        );
      }
      subscriptions?.close();
      try {
        pages?.discard();
      } catch {
        // Left aside; the next load of this revision clears it.
      }
      next = {
        gen: this.nextLoadedGen++,
        folder,
        tree: previous?.tree ?? null,
        main: previous?.main ?? null,
        tabs: previous?.tabs ?? [],
        loadedAt: previous?.loadedAt ?? loadedAt,
        error,
        uiBuild: previous?.uiBuild ?? null,
        appCenter,
      };
    }
    // Post-publication cleanup & history recording run strictly outside the boot failure catch so a
    // throwing old disposer can never dispose the newly published replacement (R5 Major #5).
    if (published) {
      try {
        previous?.tree?.dispose();
      } catch (err) {
        this.log.line(
          `[workbenches] ${k}@${folder.revision}: previous tree dispose failed: ${messageOf(err)}`,
        );
      }
      try {
        pruneBuilds(folder.dir, folder.revision);
      } catch (err) {
        this.log.line(
          `[workbenches] ${k}@${folder.revision}: pruneBuilds failed: ${messageOf(err)}`,
        );
      }
      try {
        if (folder.refused.length > 0) {
          this.log.line(
            `[workbenches] ${k}@${folder.revision}: not in its versions, git refuses the name: ${folder.refused.join(", ")}`,
          );
        }
        const files = await readLoadedSource(folder);
        if (files === null) {
          this.pendingRecord.set(k, {
            projectId,
            agentId,
            workbenchId: folder.id,
            revision: folder.revision,
            by,
          });
          this.log.line(
            `[workbenches] ${k}@${folder.revision}: version not recorded: the files changed after they were read`,
          );
        } else {
          await this.repo(projectId, agentId).commitPath(
            repoPath(folder.id),
            files,
            `workbench ${folder.id} @${folder.revision}`,
            { by },
          );
          this.pendingRecord.delete(k);
        }
      } catch (err) {
        const msg = messageOf(err);
        // Queue ANY failed initial recording (engine not ready, pending replay marker, CAS conflict,
        // transient I/O) so subsequent cached-revision hits or engine-ready events retry cleanly (R9 Minor #2).
        this.pendingRecord.set(k, {
          projectId,
          agentId,
          workbenchId: folder.id,
          revision: folder.revision,
          by,
        });
        this.log.line(`[workbenches] ${k}@${folder.revision}: version not recorded: ${msg}`);
      }
    }
    if (this.disposed) {
      next.tree?.dispose();
      return next;
    }
    writeLoadStatus(folder.dir, {
      revision: folder.revision,
      checkedAt: loadedAt,
      error: next.error,
      tabs: next.tabs.map((tab) => tab.key),
      hints: hintsOf(next),
    });
    // Never resurrect an instance that was already evicted/disposed while recording history (Major #4).
    const currentCached = this.loaded.get(k);
    if (next.error !== null) {
      if (currentCached === previous) this.loaded.set(k, next);
    } else if (currentCached === next) {
      this.loaded.set(k, next);
    }
    this.notify(projectId, agentId, await this.info(projectId, agentId, folder.id, next));
    return next;
  }

  private async host(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    subscriptions: WorkbenchSubscriptions,
    isDisposed: () => boolean,
  ) {
    const service = this;
    const k = key(projectId, agentId, folder.id);
    // Share an ordered state cell & write queue across reload handoffs so any acknowledged
    // `setState` from an old generation is reflected in the replacement and never overwritten (R5 Major #3).
    const cell = service.getStateCell(k);
    const syncRead = cell.queue.then(async () => {
      cell.value = await readState(folder.dir);
    });
    cell.queue = syncRead.catch(() => undefined);
    await syncRead;
    // The plugin it came from names the app at the shared levels; a name no plugin could have
    // is no app's.
    const from = await installedPlugin(folder.dir).catch(() => null);
    const place: WorkbenchPlace = {
      root: service.paths.root,
      projectId,
      agentId,
      workbenchId: folder.id,
      plugin: from !== null && PLUGIN_NAME_PATTERN.test(from) ? from : null,
    };
    // The system Agent runs no Sessions (PRFC-0033), so it is never offered; `createSession`
    // refuses it through the session service. Whether the Project's `system_agent` is instead
    // an Agent of the user's (core state/system-agent.ts) is read once per tree: a system Agent
    // is only ever provisioned where no Agent holds the id.
    const usersSystemId =
      (await service.agentConfig.exists(projectId, SYSTEM_AGENT_ID)) &&
      !(await service.agentConfig.isSystemAgent(projectId, SYSTEM_AGENT_ID));
    const assertLive = (call: string) => {
      if (isDisposed() || service.disposed) {
        throw new Error(`${call}: workbench '${folder.id}' has been disposed`);
      }
    };
    return {
      listAgents: () =>
        service.agents
          .list(projectId)
          .filter((row) => row.agentId !== SYSTEM_AGENT_ID || usersSystemId)
          .map((row) => ({ agentId: row.agentId })),
      async createSession(opts?: Parameters<WorkbenchHost["createSession"]>[0]) {
        assertLive("createSession");
        return service.withAgentOp(projectId, agentId, async () => {
          assertLive("createSession");
          const target = opts?.agentId ?? agentId;
          const model = opts?.model;
          if (
            model !== undefined &&
            (!model ||
              typeof model.provider !== "string" ||
              typeof model.modelId !== "string" ||
              !model.provider.trim() ||
              !model.modelId.trim())
          ) {
            throw new Error("createSession: model needs a provider and modelId");
          }
          // Unattended, like a scheduled run: allow-all unless the workbench asks for deny-all,
          // whatever the default preset says. The handler's types name the two values, but a
          // cast gets past them, so the value is checked here too: any other mode would park a
          // call for a person who is not there.
          const approvalMode = opts?.approvalMode === undefined ? "allow-all" : opts.approvalMode;
          if (!WORKBENCH_APPROVAL_MODES.includes(approvalMode)) {
            throw new Error(
              `createSession: approvalMode is "allow-all" or "deny-all", not ${JSON.stringify(approvalMode)}`,
            );
          }
          if (!service.agents.exists(projectId, target)) {
            throw new Error(`createSession: this Project has no Agent '${target}'`);
          }
          return service.sessions.createSession({
            projectId,
            agentId: target,
            ...(model ? { provider: model.provider, modelId: model.modelId } : {}),
            approvalMode,
            source: "workbench",
            client: "workbench",
          });
        });
      },
      async run(sessionId: string, input: WorkbenchInput[]) {
        assertLive("run");
        return service.withAgentOp(projectId, agentId, async () => {
          assertLive("run");
          service.ownSession(projectId, sessionId, "run");
          const texts = (Array.isArray(input) ? input : []).map((item) => item?.text);
          if (texts.length === 0 || texts.some((t) => typeof t !== "string" || t === "")) {
            throw new Error('run: input is a non-empty list of { text: "…" } items');
          }
          // Whatever the workbench stamped, the Agent hears the server, never a person.
          return service.runner.startTask(
            sessionId,
            texts.map((text) => userText(text, "server")),
            { queueIfBusy: true },
          );
        });
      },
      sessionStatus: (sessionId: string) => {
        service.ownSession(projectId, sessionId, "sessionStatus");
        return service.runner.statusOf(sessionId);
      },
      sessionTitle: (sessionId: string) => {
        service.ownSession(projectId, sessionId, "sessionTitle");
        return service.sessionIndex.findById(sessionId)!.title;
      },
      async sessionResult(sessionId: string) {
        service.ownSession(projectId, sessionId, "sessionResult");
        const status = service.runner.statusOf(sessionId);
        if (status !== "idle") return workbenchResult(status, []);
        const row = service.sessionIndex.findById(sessionId)!;
        const messages = await service.traces.readMessages(projectId, row.agentId, sessionId);
        // A new task can begin while reading the trace; never label its prior answer complete.
        return workbenchResult(service.runner.statusOf(sessionId), messages);
      },
      subscribe(sessionId: string, listener: (record: WorkbenchRecord) => void) {
        assertLive("subscribe");
        service.ownSession(projectId, sessionId, "subscribe");
        return subscriptions.subscribe(sessionId, listener);
      },
      // The folders are made before their paths are handed out: the Agent they are named to
      // may be sandboxed, and its commands can write the agent level only once it exists.
      dataPaths: (level?: WorkbenchDataLevel) => {
        assertLive("dataPaths");
        const { paths, bases } = levelFolders(level, place, "dataPaths");
        ensureDir(bases.dataDir, paths.dataDir, "dataPaths");
        ensureDir(bases.cacheDir, paths.cacheDir, "dataPaths");
        ensureDir(bases.stateDir, paths.stateDir, "dataPaths");
        return paths;
      },
      socketPath: (name: string, level?: WorkbenchDataLevel) => {
        assertLive("socketPath");
        const { paths, bases } = levelFolders(level, place, "socketPath");
        const at = socketPathIn(paths.stateDir, name);
        if (process.platform !== "win32") ensureDir(bases.stateDir, paths.stateDir, "socketPath");
        return at;
      },
      getState: () => cell.value,
      async setState(next: unknown) {
        assertLive("setState");
        await service.withAgentOp(projectId, agentId, async () => {
          const write = cell.queue.then(async () => {
            assertLive("setState");
            const value = next ?? null;
            await writeState(folder.dir, value);
            cell.value = value;
          });
          cell.queue = write.catch(() => undefined);
          await write;
        });
      },
      log: (message: string) => service.log.line(`[workbench ${folder.id}] ${message}`),
    };
  }

  /** A workbench reaches the Sessions of its own Project and no others. */
  private ownSession(projectId: string, sessionId: string, call: string): void {
    if (this.sessionIndex.findById(sessionId)?.projectId !== projectId) {
      throw new Error(`${call}: this Project has no Session '${sessionId}'`);
    }
  }

  /** Drops a workbench's instance, reclaims per-workbench caches, and tells the Project's users it is gone. */
  private forget(projectId: string, agentId: string, workbenchId: string): void {
    const k = key(projectId, agentId, workbenchId);
    this.unload(k);
    this.pendingRecord.delete(k);
    this.reclaimStateCellIfIdle(k);
    this.publish(projectId, { type: "workbench_removed", projectId, agentId, workbenchId });
  }

  private notify(projectId: string, agentId: string, workbench: WorkbenchInfo): void {
    this.publish(projectId, { type: "workbench_updated", projectId, agentId, workbench });
  }

  /** Users of the Project (owner + members) hear about the change. */
  private publish(projectId: string, event: ServerEvent): void {
    const users = new Set(this.members.list(projectId).map((m) => m.userId));
    const owner = this.projects.findById(projectId)?.ownerUserId;
    if (owner) users.add(owner);
    for (const userId of users) {
      this.channels.peek(userChannelKey(userId))?.publish(event, "server_event");
    }
  }

  private watch(projectId: string, agentId: string): void {
    const k = `${projectId}/${agentId}`;
    if (
      this.watchers.has(k) ||
      this.disposed ||
      isAgentStateHeld(agentDir(this.paths.root, projectId, agentId))
    )
      return;
    const declared = workbenchesDir(this.paths.root, projectId, agentId);
    if (!fs.existsSync(declared)) {
      this.awaitFirstWorkbench(projectId, agentId, declared);
      return;
    }
    // Watch the REAL path: libuv compares each event's filename against the string it was
    // given, and a Windows short name (`RUNNER~1\…`, which is what os.tmpdir() hands back
    // on a CI runner) never matches the long name the events carry — the mismatch trips an
    // assertion inside fs-event.c and aborts the whole process, which no `try` can catch.
    let dir: string;
    try {
      dir = fs.realpathSync.native(declared);
    } catch {
      dir = declared;
    }
    let watcher: fs.FSWatcher;
    try {
      // Create watcher outside any AsyncLocalStorage admission scope so callbacks never inherit
      // an enclosing operation's scope (Major #2).
      watcher = exitAgentStateAccess(() =>
        fs.watch(dir, { recursive: true }, (_event, filename) => {
          const segments = typeof filename === "string" ? filename.split(/[\\/]/) : [];
          const id = segments[0];
          // The workbench's own document is not code, and neither is the staging file a write
          // of it goes through: `state.json` used to be the only name skipped, so every
          // `setState` recompiled the workbench and tore down the tree that had just written it.
          if (id === undefined || !isWorkbenchId(id)) return;
          if (filename?.endsWith(STATE_FILE) || (filename !== null && isTempName(filename))) return;
          // The server's own emit (`.build/`), and any other dot-directory, is not an edit.
          if (segments[1]?.startsWith(".")) return;
          this.schedule(projectId, agentId, id);
        }),
      );
    } catch {
      return;
    }
    watcher.on("error", () => {
      watcher.close();
      this.watchers.delete(k);
    });
    this.watchers.set(k, watcher);
  }

  /**
   * An Agent with no `workbenches/` folder yet: poll that path until it appears. Native
   * directory notifications can miss its creation (observed under macOS filesystem load),
   * leaving no watcher on the new folder and no later event to recover from. Once it exists,
   * the normal recursive watcher takes over. The Agent uses its file tools only — without
   * this, nothing noticed until somebody listed the workbenches again, and the Agent sat
   * waiting for a load that was never going to happen.
   */
  private awaitFirstWorkbench(projectId: string, agentId: string, declared: string): void {
    const k = `${projectId}/${agentId}`;
    const appeared = (current: fs.Stats) => {
      if (!current.isDirectory()) return;
      watcher.close();
      this.watchers.delete(k);
      // Watch before scanning: edits made during the first load must still be noticed.
      void this.list(projectId, agentId).catch((err) =>
        this.log.line(`[workbenches] ${k}: ${messageOf(err)}`),
      );
    };
    const watcher = { close: () => fs.unwatchFile(declared, appeared) };
    try {
      exitAgentStateAccess(() =>
        fs.watchFile(declared, { persistent: false, interval: 500 }, appeared),
      );
    } catch {
      return;
    }
    this.watchers.set(k, watcher);
  }

  private schedule(projectId: string, agentId: string, workbenchId: string): void {
    const k = key(projectId, agentId, workbenchId);
    if (this.disposed || this.removing.has(k)) return;
    const t = this.pending.get(k);
    if (t) clearTimeout(t);
    this.pending.set(
      k,
      setTimeout(() => {
        this.pending.delete(k);
        const snapGen = this.nextLoadedGen;
        void this.reloadIfChanged(projectId, agentId, workbenchId).catch((err) => {
          // A folder read already in flight can settle after shutdown closed the Project database.
          if (this.disposed) return;
          if (err instanceof WorkbenchNotFound) {
            // Queue watcher eviction inside the workbench FIFO slot and recheck exact disk
            // presence + generation so transient rollback staging never evicts a live fallback (R6 #7).
            const base = workbenchesDir(this.paths.root, projectId, agentId);
            void this.withAgentOp(projectId, agentId, () =>
              this.enqueueWorkbench(k, async () => {
                if (this.disposed) return;
                const currentLoaded = this.loaded.get(k);
                if (currentLoaded && currentLoaded.gen >= snapGen) return;
                const live = await readExactFolder(base, workbenchId);
                if (live === null) {
                  this.forget(projectId, agentId, workbenchId);
                }
              }),
            ).catch(() => undefined);
            return;
          }
          // Switched off between the check and the load: nothing to do.
          if (err instanceof WorkbenchDisabled) return;
          this.log.line(`[workbenches] ${k}: ${messageOf(err)}`);
        });
      }, WATCH_SETTLE_MS),
    );
  }
}

export class WorkbenchNotFound extends Error {}

/** A load's hints: the ones about what it serves, then the App Center declaration's. */
function hintsOf(l: Loaded): string[] {
  const hints = loadHints(l.folder.uiRev, l.tabs, l.error);
  return l.appCenter.hint === null ? hints : [...hints, l.appCenter.hint];
}

/** A workbench that exists but does not run: its own switch or the Agent's is off. */
export class WorkbenchDisabled extends HttpError {
  constructor(workbenchId: string) {
    super(
      409,
      "workbench_disabled",
      `The workbench ${workbenchId} is turned off; turn it on in the Agent's settings to use it.`,
    );
  }
}

/** Where a workbench's `ui/` is served from (./routes.ts). */
function uiBase(projectId: string, agentId: string, workbenchId: string): string {
  const [p, a, w] = [projectId, agentId, workbenchId].map(encodeURIComponent);
  return `/api/projects/${p}/agents/${a}/workbenches/${w}/${UI_DIR}`;
}

/**
 * The slots the host opens to a workbench tree, published under the platform module's own
 * name: the slot declarations come from the platform's table (so a workbench's contribution
 * has the shape a plugin's has), and only the opened ones are there — contributing to any
 * other is `no-such-slot`. No members: there is nothing to require from it.
 */
function webSlotsDecl(): IfaceDecl {
  const decl = (table as unknown as { ifaces: Record<string, IfaceDecl> }).ifaces[WEB_IFACE];
  if (!decl) throw new Error(`${WEB_IFACE} is not in ifaces.json (regenerate it)`);
  const slots: IfaceDecl["slots"] = {};
  for (const name of OPEN_WEB_SLOTS) {
    const slot = decl.slots[name];
    if (!slot) throw new Error(`${WEB_IFACE} declares no slot '${name}' (regenerate ifaces.json)`);
    slots[name] = slot;
  }
  return { name: "WorkbenchWebSlots", methods: {}, slots };
}

/** The published `WorkbenchHost` declaration, straight from the platform's interface table. */
function hostDecl(): IfaceDecl {
  const decl = (table as unknown as { ifaces: Record<string, IfaceDecl> }).ifaces[HOST_IFACE];
  if (!decl) throw new Error(`${HOST_IFACE} is not in ifaces.json (regenerate it)`);
  return decl;
}
