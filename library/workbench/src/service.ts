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
 * (the library iface-check module); and the tree is checked like any other — wiring, slots,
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
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  bootModules,
  Component,
  ifaceKey,
  parseManifest,
  Use,
} from "@prismshadow/penguin-core/kernel";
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
import type { IconImage, PageSource } from "@prismshadow/penguin-core";
import {
  formatLocalCalendarDate,
  formatServerPageId,
  type ScopeIds,
} from "@prismshadow/penguin-library-scope";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { Channels, Config, Paths } from "@prismshadow/penguin-library-http/host-ports";
import type { Log } from "@prismshadow/penguin-library-log";
import type { Clock } from "@prismshadow/penguin-library-sys";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import type { Traces } from "@prismshadow/penguin-library-trace";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import { workbenchResult } from "./result.js";
import type {
  WorkbenchApprovalMode,
  WorkbenchDataLevel,
  WorkbenchHost,
  Workbenches,
} from "./mechanism.js";
import type {
  AppCenterShortcut,
  AppCenterUnavailable,
  KnownWorkbench,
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
} from "./workbench.js";
import {
  userChannelKey,
  WorkbenchAgentIndex,
  WorkbenchHmr,
  WorkbenchMembers,
  WorkbenchProjects,
  WorkbenchServerEvent,
  WorkbenchPlatformTable,
  WorkbenchSessionCreator,
  WorkbenchTaskRunner,
} from "./ports.js";
import {
  agentShortcuts,
  appCenterColorIconRef,
  appCenterIconRef,
  AppCenterManifestInvalid,
  readAppCenterColorIcon,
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
import { migrateWorkbenches, serializeAgentWorkbenches } from "./migrate.js";
import { WorkbenchSubscriptions } from "./subscribe.js";
import { BUILD_DIR, pruneBuilds, readLoadStatus, writeLoadStatus } from "./compile.js";
import { PAGE_CLASSES_FILE, PAGE_LINKS_FILE, type PageLinks } from "./compile-ui.js";
import { partSpecifiers } from "./page-imports.js";
import { WorkbenchBuilds, packingFromEnv, type Build } from "./builds.js";
import { normalizeLegacyWorkbenchManifest } from "./workbench-compat.js";
import { containedFile } from "@prismshadow/penguin-library-http/contained-file";
import { ifaceQuestions } from "@prismshadow/penguin-library-http/iface-check";
import { openUiRuntime, type UiRuntime, type WebFiles } from "./ui-runtime.js";
import { AgentStateRepo, agentStateRepoDir, type SourceFile } from "./repo.js";
import type { AgentStateEngines } from "./engines.js";
import { WorkbenchNotFound } from "./errors.js";
import type { VersionAuthor } from "./git-identity.js";
import {
  HIDDEN_FROM_SIDEBAR,
  isSafeRelPath,
  isSwitchedOff,
  isTempName,
  isWorkbenchId,
  listFolders,
  readFolder,
  readLoadedSource,
  readSettledSource,
  readState,
  isSourcePath,
  restoreSourceFromDir,
  STATE_FILE,
  UI_DIR,
  workbenchesDir,
  writeState,
  writeSwitch,
  type WorkbenchFolder,
} from "./store.js";

export const HOST_MODULE = "Host";
export const ROOT_MODULE = "Workbench";
export const HOST_IFACE = "penguin#WorkbenchHost";
export const MAIN_IFACE = "penguin#WorkbenchMain";
/** The platform module whose slots the host opens to workbenches, and the slots it opens. */
export const WEB_MODULE = "WebModule";
export const WEB_IFACE = "penguin.server#WebShell";
export const TABS_SLOT = "sessionTabs";
const OPEN_WEB_SLOTS = [TABS_SLOT] as const;
/** A burst of file writes (an editor, a git checkout, a rollback) becomes one reload. */
const WATCH_SETTLE_MS = 300;
/** What `createSession` takes as `approvalMode`: the two modes that never wait for a person. */
const WORKBENCH_APPROVAL_MODES: readonly WorkbenchApprovalMode[] = ["allow-all", "deny-all"];

interface Loaded {
  folder: WorkbenchFolder;
  tree: ModuleTree | null;
  main: { handle(request: WorkbenchRequest): Promise<WorkbenchResponse> } | null;
  tabs: WorkbenchTab[];
  loadedAt: string;
  error: string | null;
  /**
   * The revision whose `.build/<revision>/ui/` holds the SERVING instance's compiled pages —
   * the previous one's while `error` is set — or null when its pages are served as written.
   */
  uiBuild: string | null;
  /** The hints about its pages (./page-hints.ts): null while they are looked for, absent where nobody did. */
  pageHints?: string[] | null;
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

/** Whether `target` is confirmed absent on disk (`ENOENT`/`ENOTDIR`), distinct from unreadable (`EACCES`). */
function isAbsentOnDisk(target: string): boolean {
  try {
    fs.statSync(target);
    return false;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === "ENOENT" || code === "ENOTDIR";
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
      return normalizeLegacyWorkbenchManifest(parseManifest(doc), HOST_IFACE, MAIN_IFACE);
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
      // A tab is a page of the workbench and is drawn in a frame, the one way the host draws
      // one: a manifest naming another renderer is wrong, not a tab to skip.
      const renderer: unknown = (entry as { renderer?: unknown }).renderer;
      if (typeof renderer !== "object" || renderer === null || !("iframe" in renderer)) {
        throw new Error(
          `contribution '${tab.id}': renderer must be { "iframe": { "src": "${UI_DIR}/…" } }, the only renderer a tab has`,
        );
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
            ...(tab.renderer.iframe.titleRow === true ? { titleRow: true } : {}),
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
async function loadDefs(
  manifests: readonly Manifest[],
  build: Build,
  pageId: PageSource,
): Promise<ModuleDef> {
  const mod = (await build.load()) as {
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

@Component()
export class WorkbenchService implements Workbenches {
  @Use() private readonly paths!: Paths;
  @Use() private readonly config!: Config;
  @Use() private readonly clock!: Clock;
  @Use() private readonly log!: Log;
  @Use() private readonly channels!: Channels;
  @Use() private readonly members!: WorkbenchMembers;
  @Use() private readonly projects!: WorkbenchProjects;
  @Use() private readonly hmr!: WorkbenchHmr;
  @Use() private readonly agents!: WorkbenchAgentIndex;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly sessionIndex!: SessionIndex;
  @Use() private readonly traces!: Traces;
  @Use() private readonly runner!: WorkbenchTaskRunner;
  @Use() private readonly sessions!: WorkbenchSessionCreator;
  @Use() private readonly platformTable!: WorkbenchPlatformTable;
  @Use() private readonly engines!: AgentStateEngines;
  @Use() private readonly scopeIds!: ScopeIds;

  private readonly loaded = new Map<string, Loaded>();
  /** The in-memory page id of each workbench (`projectId/agentId/workbenchId` → `PageSource`). */
  private readonly pageIds = new Map<string, PageSource>();
  private readonly watchers = new Map<string, { close(): void }>();
  private readonly pending = new Map<string, NodeJS.Timeout>();
  /** The load in flight per workbench: a load takes a compiler run, so two can overlap. */
  private readonly loading = new Map<string, Promise<Loaded>>();
  /** The revision the newest queued load will load, while one is queued (see reloadIfChanged). */
  private readonly loadingRevision = new Map<string, string>();
  /** The loads in flight that compile in any case. */
  private readonly loadingFresh = new WeakSet<Promise<Loaded>>();
  /**
   * The newest App Center switch being written per workbench: the next one waits for its write, the
   * list goes by its `show` and waits for nothing.
   */
  private readonly switching = new Map<string, { show: boolean; written: Promise<void> }>();
  /** Local invalidation handle shared by a key's active load chain (retired on observed removal). */
  private readonly loadToken = new Map<string, { retired: boolean }>();
  /** Workbenches whose folder is being deleted: the watcher schedules no reload for them. */
  private readonly removing = new Set<string>();
  /** Loaded revisions whose version commit has not yet succeeded (e.g. engine started later). */
  private readonly unrecorded = new Map<string, { revision: string; by?: VersionAuthor }>();
  /** Single per-workbench queue serializing both loads and deferred history retries. */
  private readonly queue = new Map<string, Promise<unknown>>();
  /** The compiled output, kept from one start to the next (./builds.ts). */
  private readonly builds = new WorkbenchBuilds({
    assets: () => this.hmr.assetsDir(),
    platform: () => this.platformTable.table(),
    keys: [HOST_IFACE, MAIN_IFACE],
    web: () => this.webFiles(),
    now: () => this.clock.now(),
    log: (line) => this.log.warn(line),
    packing: packingFromEnv(process.env),
  });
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
      clock: this.clock,
      log: (line) => this.log.info(`${projectId}/${agentId}: ${line}`),
      engine: this.engines.current(),
    });
  }

  /** A read of the repository that fails is logged and answered as an error the caller can retry. */
  private async fromRepo<T>(k: string, read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (err) {
      this.log.error(`${k}: history not read: ${messageOf(err)}`);
      throw new HttpError(
        500,
        "workbench_history_unreadable",
        `The workbench's history could not be read: ${messageOf(err)}`,
      );
    }
  }

  /** Agents whose State is being replaced (whileReleased), and when that ends. */
  private readonly held = new Map<string, Promise<void>>();

  /**
   * Every way into an Agent's workbenches comes through here, so it waits out an import first.
   * Asked on every access, not once: until the old place is a link, a workbench can still be
   * written there and is moved in once it settles (./migrate-state.ts). Absent or linked, it
   * costs a few stats, and concurrent callers share a run.
   */
  /**
   * Resolves `agentId` to the on-disk directory spelling when the filesystem treats it as an
   * existing case-variant directory, so `held`, `watchers`, `queue`, and `loaded` never split across
   * casing aliases on macOS/Windows while distinct IDs on case-sensitive volumes remain separate.
   */
  private async canonicalAgentId(projectId: string, agentId: string): Promise<string> {
    const dir = agentDir(this.paths.root, projectId, agentId);
    try {
      // In one go: a slow disk must not let a later request past an earlier one.
      const base = path.basename(fs.realpathSync.native(dir));
      return base.toLowerCase() === agentId.toLowerCase() ? base : agentId;
    } catch {
      return agentId;
    }
  }

  private async migrate(projectId: string, agentId: string): Promise<string[]> {
    const canonAgent = await this.canonicalAgentId(projectId, agentId);
    await this.held.get(`${projectId}/${canonAgent}`);
    return migrateWorkbenches(agentDir(this.paths.root, projectId, canonAgent), () =>
      this.engines.current(),
    );
  }

  setup(ctx: ClassCtx) {
    this.resources = ctx.resources;
    ctx.effect(() => {
      this.disposed = true;
      this.builds.close();
      for (const t of this.pending.values()) clearTimeout(t);
      for (const w of this.watchers.values()) w.close();
      const live = [...this.loaded.values()];
      this.loaded.clear();
      this.pageIds.clear();
      this.loadToken.clear();
      for (const l of live) l.tree?.dispose();
    });
  }

  async list(projectId: string, agentId: string): Promise<WorkbenchInfo[]> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    await this.migrate(projectId, agentId);
    this.watch(projectId, agentId);
    const base = workbenchesDir(this.paths.root, projectId, agentId);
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
        if (!(err instanceof WorkbenchNotFound)) throw err;
      }
    }
    this.pruneMissing(projectId, agentId, folders);
    return out;
  }

  known(projectId: string, agentId: string): KnownWorkbench[] {
    const prefix = key(projectId, agentId, "");
    return [...this.pageIds].flatMap(([k, pageId]) => {
      const live = k.startsWith(prefix) ? this.loaded.get(k) : undefined;
      return live ? [{ id: live.folder.id, name: live.folder.pkg.name, pageId }] : [];
    });
  }

  async one(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchInfo | null> {
    if (!isWorkbenchId(workbenchId)) return null;
    agentId = await this.canonicalAgentId(projectId, agentId);
    const pending = await this.migrate(projectId, agentId);
    this.ensureNotPending(pending, workbenchId);
    this.watch(projectId, agentId);
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    const folder = await this.readCanonicalFolder(projectId, agentId, workbenchId);
    if (folder === null) return null;
    try {
      const { info, unloaded } = await this.settle(
        projectId,
        agentId,
        folder,
        !(await isSwitchedOff(base)),
      );
      if (unloaded) this.notify(projectId, agentId, info);
      return info;
    } catch (err) {
      if (err instanceof WorkbenchNotFound) return null;
      throw err;
    }
  }

  async agentEnabled(projectId: string, agentId: string): Promise<boolean> {
    agentId = await this.canonicalAgentId(projectId, agentId);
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
    agentId = await this.canonicalAgentId(projectId, agentId);
    const folder = await this.readCanonicalFolder(projectId, agentId, workbenchId);
    if (folder === null) throw new WorkbenchNotFound("no such workbench");
    let tabs: WorkbenchTab[];
    try {
      tabs = contributedTabs(await readManifests(folder), uiBase(projectId, agentId, folder.id));
    } catch {
      // A folder that declares nothing loadable is not a workbench the manifest can name:
      // the same 404 the session-gated routes answer for an unknown id.
      throw new WorkbenchNotFound("no such workbench");
    }
    const pageId = this.pageIds.get(key(projectId, agentId, folder.id));
    return {
      id: folder.id,
      name: folder.pkg.name,
      version: folder.pkg.version,
      ...(pageId !== undefined ? { pageId } : {}),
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
    agentId = await this.canonicalAgentId(projectId, agentId);
    const folder = await this.folder(projectId, agentId, workbenchId);
    if (!(await this.runs(projectId, agentId, folder))) throw new WorkbenchDisabled(folder.id);
    return this.info(
      projectId,
      agentId,
      folder.id,
      await this.load(projectId, agentId, folder, by, true),
    );
  }

  async reloadIfEnabled(
    projectId: string,
    agentId: string,
    workbenchId: string,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    const folder = await this.folder(projectId, agentId, workbenchId);
    if (await this.runs(projectId, agentId, folder)) {
      try {
        return this.info(
          projectId,
          agentId,
          folder.id,
          await this.load(projectId, agentId, folder, by),
        );
      } catch (err) {
        // Switched off while it loaded: answered as it stands, like any other that does not run.
        if (!(err instanceof WorkbenchDisabled)) throw err;
      }
    }
    return (await this.settle(projectId, agentId, folder, false)).info;
  }

  async setEnabled(
    projectId: string,
    agentId: string,
    workbenchId: string,
    enabled: boolean,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    return serializeAgentWorkbenches(agentDir(this.paths.root, projectId, agentId), async () => {
      const folder = await this.folder(projectId, agentId, workbenchId);
      await writeSwitch(folder.dir, enabled);
      const all = await this.agentEnabled(projectId, agentId);
      const { info, loaded } = await this.settle(projectId, agentId, folder, all, by);
      // A load announces itself; anything else is announced here, so open pages follow the switch.
      if (!loaded) this.notify(projectId, agentId, info);
      return info;
    });
  }

  async setAgentEnabled(
    projectId: string,
    agentId: string,
    enabled: boolean,
  ): Promise<{ workbenches: WorkbenchInfo[]; enabled: boolean }> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    return serializeAgentWorkbenches(agentDir(this.paths.root, projectId, agentId), async () => {
      await this.migrate(projectId, agentId);
      const base = workbenchesDir(this.paths.root, projectId, agentId);
      await writeSwitch(base, enabled);
      const folders = await listFolders(base);
      const workbenches: WorkbenchInfo[] = [];
      for (const folder of folders) {
        try {
          const { info, loaded } = await this.settle(projectId, agentId, folder, enabled);
          if (!loaded) this.notify(projectId, agentId, info);
          workbenches.push(info);
        } catch (err) {
          if (!(err instanceof WorkbenchNotFound)) throw err;
        }
      }
      this.pruneMissing(projectId, agentId, folders);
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
    agentId = await this.canonicalAgentId(projectId, agentId);
    const folder = await this.folder(projectId, agentId, workbenchId);
    if (!(await this.runs(projectId, agentId, folder))) return;
    const k = key(projectId, agentId, folder.id);
    const current = this.loading.has(k)
      ? this.loadingRevision.get(k)
      : (this.loaded.get(k)?.folder.revision ?? (await readLoadStatus(folder.dir))?.revision);
    if (current === folder.revision || this.disposed) return;
    await this.load(projectId, agentId, folder);
  }

  async dispatch(
    projectId: string,
    agentId: string,
    workbenchId: string,
    request: WorkbenchRequest,
  ): Promise<WorkbenchResponse> {
    const loaded = await this.current(projectId, agentId, workbenchId);
    if (loaded.main === null) {
      return { status: 503, body: { error: loaded.error ?? "workbench is not loaded" } };
    }
    return loaded.main.handle(request);
  }

  async uiFile(
    projectId: string,
    agentId: string,
    workbenchId: string,
    rel: string,
  ): Promise<WorkbenchUiFile | null> {
    if (!isWorkbenchId(workbenchId)) return null;
    agentId = await this.canonicalAgentId(projectId, agentId);
    const pending = await this.migrate(projectId, agentId);
    this.ensureNotPending(pending, workbenchId);
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    const id = await this.canonicalId(base, workbenchId);
    if (id === null) return null;
    const dir = path.join(base, id);
    await this.refuseIfOff(projectId, agentId, id, dir);
    // No default document: which page a tab shows is what its contribution says.
    if (!isSafeRelPath(rel)) return null;
    // A file inside the folder, reached through no link: one planted in `ui/` (or `ui/` itself
    // made a link) would otherwise serve whatever it points at.
    const onDisk = await containedFile(dir, `${UI_DIR}/${rel}`);
    if (onDisk !== null) {
      // Only a page needs to know whether it is compiled; every other file is served as it is.
      if (!/\.html?$/i.test(rel)) return { path: onDisk, compiled: null };
      const build = await this.uiBuild(projectId, agentId, id);
      if (build === null) return { path: onDisk, compiled: null };
      const links = await containedFile(dir, `${BUILD_DIR}/${build}/${UI_DIR}/${PAGE_LINKS_FILE}`);
      return { path: onDisk, compiled: await this.runtimeLinks(links) };
    }
    // What a TSX page compiled to, from the instance that is serving.
    if (!rel.endsWith(".js") && rel !== PAGE_CLASSES_FILE) return null;
    const build = await this.uiBuild(projectId, agentId, id);
    if (build === null) return null;
    const emitted = await containedFile(dir, `${BUILD_DIR}/${build}/${UI_DIR}/${rel}`);
    return emitted === null ? null : { path: emitted, compiled: null };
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
    agentId = await this.canonicalAgentId(projectId, agentId);
    const pending = await this.migrate(projectId, agentId);
    this.ensureNotPending(pending, workbenchId);
    const dir = path.join(workbenchesDir(this.paths.root, projectId, agentId), workbenchId);
    // A folder without package.json is not a workbench (./store.ts).
    if (!(await isFile(path.join(dir, "package.json")))) return false;
    await this.refuseIfOff(projectId, agentId, workbenchId, dir);
    return true;
  }

  async iconSvg(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<{ kind: "svg" | "png"; data: string } | null> {
    if (!isWorkbenchId(workbenchId)) return null;
    const folder = await readFolder(
      path.join(workbenchesDir(this.paths.root, projectId, agentId), workbenchId),
      workbenchId,
    );
    return folder?.iconSvg ?? null;
  }

  async history(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchVersion[]> {
    if (!isWorkbenchId(workbenchId)) return [];
    agentId = await this.canonicalAgentId(projectId, agentId);
    const pending = await this.migrate(projectId, agentId);
    this.ensureNotPending(pending, workbenchId);
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    const id = (await this.canonicalId(base, workbenchId)) ?? workbenchId;
    return this.fromRepo(key(projectId, agentId, id), () =>
      this.repo(projectId, agentId).history(repoPath(id)),
    );
  }

  async rollback(
    projectId: string,
    agentId: string,
    workbenchId: string,
    revision: string,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    return serializeAgentWorkbenches(agentDir(this.paths.root, projectId, agentId), async () => {
      const folder = await this.folder(projectId, agentId, workbenchId);
      const k = key(projectId, agentId, folder.id);
      if (this.removing.has(k)) {
        throw new WorkbenchNotFound("no such workbench");
      }
      if (!/^[0-9a-f]{12}$/.test(revision)) throw new WorkbenchNotFound("no such version");
      // Serialize the live file swap on this workbench's queue so no concurrent reload can compile
      // or commit a half-restored tree while files are moving into place.
      const prev = this.queue.get(k) ?? Promise.resolve();
      const swap = prev
        .catch(() => undefined)
        .then(async () => {
          if (this.removing.has(k)) throw new WorkbenchNotFound("no such workbench");
          await this.keepCurrent(projectId, agentId, folder);
          await restoreSourceFromDir(folder, async (incoming) => {
            const extracted = await this.fromRepo(k, () =>
              this.repo(projectId, agentId).extractAt(repoPath(folder.id), revision, incoming, {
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
        });
      this.queue.set(k, swap);
      try {
        await swap;
      } finally {
        if (this.queue.get(k) === swap) this.queue.delete(k);
      }
      return this.reloadIfEnabled(projectId, agentId, folder.id, by);
    });
  }

  /**
   * Deletes the workbench's folder, its cache and runtime folders, and — unless `keepData` — its
   * data folder; the removal is recorded in the Agent State history. A plugin's uninstall keeps
   * the data (05 「插件库」), so installing the plugin again finds it.
   */
  async remove(
    projectId: string,
    agentId: string,
    workbenchId: string,
    by?: VersionAuthor,
    options: { keepData?: boolean } = {},
  ): Promise<void> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    const root = this.paths.root;
    const agent = agentDir(root, projectId, agentId);
    return serializeAgentWorkbenches(agent, async () => {
      const folder = await this.folder(projectId, agentId, workbenchId);
      const k = key(projectId, agentId, folder.id);
      // Nothing may write into the folder while it is deleted: a load writes `.build/`, and a
      // file recreated there mid-delete fails the rm on Windows (ENOTEMPTY). Pending reloads are
      // dropped, none is scheduled until the folder is gone, and one already running finishes.
      if (this.removing.has(k)) throw new WorkbenchNotFound("no such workbench");
      this.removing.add(k);
      try {
        const t = this.pending.get(k);
        if (t) clearTimeout(t);
        this.pending.delete(k);
        await this.queue.get(k)?.catch(() => undefined);
        // Move the live folder to a dot-prefixed sibling first so filesystem write permission is
        // verified atomically before touching Git history, and roll back the rename if Git fails.
        const staged = path.join(
          path.dirname(folder.dir),
          `.${folder.id}.penguin-tmp-removing-${crypto.randomBytes(4).toString("hex")}`,
        );
        await fs.promises.rename(folder.dir, staged);
        try {
          const hasRepo = await fs.promises
            .stat(agentStateRepoDir(agent))
            .then((s) => s.isDirectory())
            .catch((err: unknown) => {
              if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return false;
              throw err;
            });
          if (hasRepo) {
            await this.repo(projectId, agentId).removePath(
              repoPath(folder.id),
              `workbench ${folder.id}: removed`,
              { by },
            );
          }
        } catch (err) {
          try {
            await fs.promises.rename(staged, folder.dir);
          } catch (restoreErr) {
            this.log.warn(`${k}: restore after failed remove failed: ${messageOf(restoreErr)}`);
            throw new AggregateError(
              [err, restoreErr],
              `Failed to remove workbench ${workbenchId} and could not restore original folder from ${staged}.`,
            );
          }
          throw err;
        }
        await fs.promises
          .rm(staged, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 100,
          })
          .catch((err: unknown) => {
            this.log.warn(`${k}: ${staged} not removed: ${messageOf(err)}`);
          });
      } finally {
        this.removing.delete(k);
      }
      // Its data, cache and state folders go with it, so a workbench made later under the same id
      // starts empty — the data excepted when it is kept. A link the Agent left on the way to them
      // is never followed.
      for (const [base, dir] of [
        ...(options.keepData === true
          ? []
          : [[agent, workbenchDataDir(root, projectId, agentId, folder.id)] as const]),
        [agent, workbenchCacheDir(root, projectId, agentId, folder.id)] as const,
        [root, workbenchStateDir(root, projectId, agentId, folder.id)] as const,
      ]) {
        await removeBelow(base, dir).catch((err: unknown) => {
          this.log.warn(`${k}: ${dir} not removed: ${messageOf(err)}`);
        });
      }
      await this.builds.forget(agent, folder.id).catch((err: unknown) => {
        this.log.warn(`${k}: build record not removed: ${messageOf(err)}`);
      });
      this.forget(projectId, agentId, folder.id);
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
      if (!(await this.agentConfig.exists(projectId, agentId))) {
        unavailable?.agents.push(agentId);
        continue;
      }
      // One Agent whose older layout cannot be moved is left out, not the whole App Center.
      try {
        await this.migrate(projectId, agentId);
      } catch (err) {
        unavailable?.agents.push(agentId);
        this.log.warn(`${projectId}/${agentId}: ${messageOf(err)}`);
        continue;
      }
      // An edit made while the App Center is open loads, and the load is announced.
      this.watch(projectId, agentId);
      const base = workbenchesDir(this.paths.root, projectId, agentId);
      // With the Agent-wide switch off none of its workbenches runs, so none has a tile.
      if (!hidden && (await isSwitchedOff(base))) {
        unavailable?.agents.push(agentId);
        continue;
      }
      const agentName = (await this.agentConfig.readCardMeta(projectId, agentId)).name ?? agentId;
      const shortcuts = await agentShortcuts(
        projectId,
        { agentId, agentName },
        base,
        (workbenchId) => this.building(key(projectId, agentId, workbenchId)),
        hidden ? "hidden" : "appCenter",
        unavailable,
        (workbenchId) => this.pageIds.get(key(projectId, agentId, workbenchId)),
        (workbenchId) => this.switching.get(key(projectId, agentId, workbenchId))?.show,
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
    }
    return out;
  }

  /** What the first of these to be opened would wait for, started while the viewer looks at them. */
  expectOpening(projectId: string, apps: readonly AppCenterShortcut[]): void {
    // This server has loaded one already that did not come with the app, so what it takes is built
    // or known not to build.
    const loaded = apps.flatMap(
      (app) => this.loaded.get(key(projectId, app.agentId, app.workbenchId)) ?? [],
    );
    if (loaded.some((app) => !this.builds.cameWithTheApp(app.folder.revision))) return;
    void this.builds.warm(
      apps.map((app) => ({
        agentDir: agentDir(this.paths.root, projectId, app.agentId),
        id: app.workbenchId,
        dir: path.join(workbenchesDir(this.paths.root, projectId, app.agentId), app.workbenchId),
      })),
    );
  }

  /** After an app that needed no compiler: the next one opened may. */
  private async expectAnother(projectId: string): Promise<void> {
    try {
      const apps = await this.appCenter(projectId);
      if (!this.disposed) this.expectOpening(projectId, apps);
    } catch {
      // Opening it starts the compiler.
    }
  }

  async appCenterIcon(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<IconImage | null> {
    if (!isWorkbenchId(workbenchId)) return null;
    await this.migrate(projectId, agentId);
    const dir = path.join(workbenchesDir(this.paths.root, projectId, agentId), workbenchId);
    return readAppCenterIcon(dir, workbenchId);
  }

  async appCenterColorIcon(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<IconImage | null> {
    if (!isWorkbenchId(workbenchId)) return null;
    await this.migrate(projectId, agentId);
    const dir = path.join(workbenchesDir(this.paths.root, projectId, agentId), workbenchId);
    return readAppCenterColorIcon(dir, workbenchId);
  }

  async sidebar(projectId: string, agentId: string): Promise<AppCenterShortcut[]> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    await this.migrate(projectId, agentId);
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
      undefined,
      (workbenchId) => this.pageIds.get(key(projectId, agentId, workbenchId)),
    );
  }

  async setSidebar(
    projectId: string,
    agentId: string,
    workbenchId: string,
    show: boolean,
  ): Promise<WorkbenchInfo> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    return serializeAgentWorkbenches(agentDir(this.paths.root, projectId, agentId), async () => {
      const folder = await this.folder(projectId, agentId, workbenchId);
      await writeSwitch(folder.dir, show, HIDDEN_FROM_SIDEBAR);
      const all = await this.agentEnabled(projectId, agentId);
      const { info, loaded } = await this.settle(projectId, agentId, folder, all);
      // A marker changes no source, so nothing reloads: the answer is the news open pages need.
      if (!loaded) this.notify(projectId, agentId, info);
      return info;
    });
  }

  async setAppCenter(
    projectId: string,
    agentId: string,
    workbenchId: string,
    show: boolean,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    const k = key(projectId, agentId, workbenchId);
    const agent = agentDir(this.paths.root, projectId, agentId);
    // Before the wait for the Agent's other writes: the list goes by `show` from here on.
    const written = serializeAgentWorkbenches(agent, async () => {
      const folder = await this.folder(projectId, agentId, workbenchId);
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
    });
    const write = { show, written };
    this.switching.set(k, write);
    try {
      await written;
    } finally {
      if (this.switching.get(k) === write) this.switching.delete(k);
    }
    // The watcher sees the same edit; a load of the revision just written is shared, not repeated.
    // One that does not run is written all the same and answered from its folder.
    return this.reloadIfEnabled(projectId, agentId, workbenchId, by);
  }

  async releaseAgent(projectId: string, agentId: string): Promise<void> {
    agentId = await this.canonicalAgentId(projectId, agentId);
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
    for (;;) {
      const inflight = [...this.queue].filter(([k]) => k.startsWith(prefix)).map(([, p]) => p);
      if (inflight.length === 0) break;
      await Promise.all(inflight.map((p) => p.catch(() => {})));
    }
    const live: Loaded[] = [];
    for (const [k, l] of this.loaded) {
      if (!k.startsWith(prefix)) continue;
      live.push(l);
      this.loaded.delete(k);
    }
    for (const k of this.unrecorded.keys()) {
      if (k.startsWith(prefix)) this.unrecorded.delete(k);
    }
    for (const k of this.pageIds.keys()) {
      if (k.startsWith(prefix)) this.pageIds.delete(k);
    }
    for (const l of live) l.tree?.dispose();
  }

  async whileReleased<T>(projectId: string, agentId: string, work: () => Promise<T>): Promise<T> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    const agentKey = `${projectId}/${agentId}`;
    for (let held = this.held.get(agentKey); held; held = this.held.get(agentKey)) await held;
    let end!: () => void;
    this.held.set(agentKey, new Promise<void>((resolve) => (end = resolve)));
    try {
      await this.releaseAgent(projectId, agentId);
      return await work();
    } finally {
      this.held.delete(agentKey);
      end();
    }
  }

  async replaceSource(
    projectId: string,
    agentId: string,
    workbenchId: string,
    write: () => Promise<void>,
    by?: VersionAuthor,
  ): Promise<WorkbenchInfo> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    const id = (await this.canonicalId(base, workbenchId)) ?? workbenchId;
    const k = key(projectId, agentId, id);
    const prev = this.queue.get(k) ?? Promise.resolve();
    const swap = prev
      .catch(() => undefined)
      .then(async () => {
        const t = this.pending.get(k);
        if (t) clearTimeout(t);
        this.pending.delete(k);
        const folder = await readFolder(path.join(base, id), id);
        if (folder !== null) await this.keepCurrent(projectId, agentId, folder);
        await write();
      });
    this.queue.set(k, swap);
    try {
      await swap;
    } finally {
      if (this.queue.get(k) === swap) this.queue.delete(k);
    }
    return this.reloadIfEnabled(projectId, agentId, id, by);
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

  private ensureNotPending(pending: string[], workbenchId: string): void {
    if (pending.some((p) => p.toLowerCase() === workbenchId.toLowerCase())) {
      throw new HttpError(
        503,
        "workbench_migration_pending",
        `Workbench ${workbenchId} is awaiting migration; please retry shortly.`,
      );
    }
  }

  /**
   * Resolves `workbenchId` to the actual on-disk directory spelling when the filesystem treats it
   * as an existing folder (preventing case-variant requests on macOS/Windows from creating parallel
   * queue keys or duplicate Git history prefixes).
   */
  private async canonicalId(base: string, workbenchId: string): Promise<string | null> {
    const names = await fs.promises.readdir(base).catch(() => [] as string[]);
    if (names.includes(workbenchId)) return workbenchId;
    const foldedTarget = workbenchId.normalize("NFC").toLowerCase();
    const match = names.find(
      (n) => isWorkbenchId(n) && n.normalize("NFC").toLowerCase() === foldedTarget,
    );
    if (match === undefined) return null;
    const existsAtCallerName = await fs.promises.lstat(path.join(base, workbenchId)).then(
      () => true,
      () => false,
    );
    return existsAtCallerName ? match : null;
  }

  /** Read by the same key as loads and history, without migrating or starting a watcher. */
  private async readCanonicalFolder(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchFolder | null> {
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    const id = await this.canonicalId(base, workbenchId);
    const folder = id === null ? null : await readFolder(path.join(base, id), id);
    if (!folder) this.detachIfMissing(projectId, agentId, id ?? workbenchId);
    return folder;
  }

  private async folder(
    projectId: string,
    agentId: string,
    workbenchId: string,
  ): Promise<WorkbenchFolder> {
    if (!isWorkbenchId(workbenchId)) throw new WorkbenchNotFound("no such workbench");
    const pending = await this.migrate(projectId, agentId);
    this.ensureNotPending(pending, workbenchId);
    const folder = await this.readCanonicalFolder(projectId, agentId, workbenchId);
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
      this.log.warn(messageOf(err));
      return null;
    }
  }

  /**
   * What a compiled page's import map names, and its stylesheets; null leaves the page as written.
   * `links` is the build's {@link PAGE_LINKS_FILE}, which pages that use the kit have.
   */
  private async runtimeLinks(links: string | null): Promise<WorkbenchUiRuntime | null> {
    const manifest = this.runtime()?.manifest;
    if (manifest === undefined) return null;
    const { imports, stylesheet, kit } = manifest;
    if (links === null || kit === undefined) {
      return { imports, stylesheets: [stylesheet], classes: null, preload: [] };
    }
    const { ui, files } = JSON.parse(await fs.promises.readFile(links, "utf8")) as PageLinks;
    return {
      imports: { ...imports, ...kit.imports, ...partSpecifiers(kit) },
      stylesheets: ui ? [stylesheet, kit.stylesheet] : [kit.stylesheet],
      classes: PAGE_CLASSES_FILE,
      preload: [...new Set(files.flatMap((file) => [file, ...(kit.needs[file] ?? [])]))],
    };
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
    agentId = await this.canonicalAgentId(projectId, agentId);
    const base = workbenchesDir(this.paths.root, projectId, agentId);
    const id = (await this.canonicalId(base, workbenchId)) ?? workbenchId;
    const loaded = this.loaded.get(key(projectId, agentId, id));
    if (loaded) return loaded.uiBuild;
    try {
      return (await this.current(projectId, agentId, id)).uiBuild;
    } catch (err) {
      if (err instanceof WorkbenchNotFound) return null;
      throw err;
    }
  }

  private async current(projectId: string, agentId: string, workbenchId: string): Promise<Loaded> {
    agentId = await this.canonicalAgentId(projectId, agentId);
    const folder = await this.folder(projectId, agentId, workbenchId);
    if (!(await this.runs(projectId, agentId, folder))) throw new WorkbenchDisabled(folder.id);
    const k = key(projectId, agentId, folder.id);
    const existing = this.loaded.get(k);
    if (existing && existing.folder.revision === folder.revision) {
      if (this.unrecorded.get(k)?.revision === folder.revision) {
        await this.retryRecordRevision(projectId, agentId, folder);
        const refreshed = this.loaded.get(k);
        if (refreshed && refreshed.folder.revision === folder.revision) return refreshed;
        return this.load(projectId, agentId, folder);
      }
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
    const { icon, colorIcon } = l.appCenter;
    const pageId = this.pageIds.get(key(projectId, agentId, id));
    return {
      id,
      name: l.folder.pkg.name,
      version: l.folder.pkg.version,
      ...(pageId !== undefined ? { pageId } : {}),
      revision: l.folder.revision,
      uiRev: l.folder.uiRev,
      tabs: l.tabs,
      loadedAt: l.loadedAt,
      error: l.error,
      hints: hintsOf(l),
      ...(l.pageHints === undefined ? {} : { pageHints: l.pageHints }),
      showInSidebar: !(await isSwitchedOff(l.folder.dir, HIDDEN_FROM_SIDEBAR)),
      enabled: true,
      ...(l.appCenter.appCenter !== undefined ? { appCenter: l.appCenter.appCenter } : {}),
      ...(icon !== undefined ? { icon: appCenterIconRef(projectId, agentId, id, icon) } : {}),
      ...(l.appCenter.lucide !== undefined ? { lucide: l.appCenter.lucide } : {}),
      ...(colorIcon !== undefined
        ? { colorIcon: appCenterColorIconRef(projectId, agentId, id, colorIcon) }
        : {}),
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
    const { appCenter, icon, colorIcon } = declared;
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
      ...(declared.lucide !== undefined ? { lucide: declared.lucide } : {}),
      ...(colorIcon !== undefined
        ? { colorIcon: appCenterColorIconRef(projectId, agentId, folder.id, colorIcon) }
        : {}),
    };
  }

  /**
   * Returns the workbench's existing in-process page id or reserves a fresh one via `ScopeIds`
   * without publishing it yet: `loadNow` publishes into `this.pageIds` only after boot succeeds so
   * `describe()` never observes a tentative id before the live Page is ready.
   */
  private reservePageId(k: string): PageSource {
    const existing = this.pageIds.get(k);
    if (existing !== undefined) return existing;
    const localDate = formatLocalCalendarDate(this.clock.now());
    const suffix = this.scopeIds.allocateSuffix("page", localDate);
    return formatServerPageId(localDate, suffix);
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
        if (this.unrecorded.get(k)?.revision === folder.revision) {
          await this.retryRecordRevision(projectId, agentId, folder);
        }
        const active = this.loaded.get(k);
        if (active && active.folder.revision === folder.revision) {
          return {
            info: await this.info(projectId, agentId, folder.id, active),
            loaded: false,
            unloaded: false,
          };
        }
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
    // A load that started before the switch went off still lands; it is let go with the rest.
    await this.queue.get(k)?.catch(() => undefined);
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

  /**
   * Lets go of a loaded instance — its tree, subscriptions, and live Page binding — and a pending
   * reload.
   */
  private unload(k: string): boolean {
    const t = this.pending.get(k);
    if (t) clearTimeout(t);
    this.pending.delete(k);
    this.pageIds.delete(k);
    const loaded = this.loaded.get(k);
    if (!loaded) return false;
    this.loaded.delete(k);
    loaded.tree?.dispose();
    return true;
  }

  /**
   * One load at a time per workbench. The watcher and a request can both ask while the
   * compiler is still running for the last edit; the later one waits and then loads what
   * is on disk by then, so versions are recorded in order and never concurrently. `by` is the
   * member whose request asked for it, who the version it records is by; a caller that shares
   * a load already running for the same revision shares its author too. A `fresh` load compiles
   * whatever is kept from an earlier one, and shares only a load that does too.
   */
  private async load(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    by?: VersionAuthor,
    fresh = false,
  ): Promise<Loaded> {
    const agentKey = `${projectId}/${agentId}`;
    for (let held = this.held.get(agentKey); held; held = this.held.get(agentKey)) await held;
    if (this.disposed) throw new Error("workbench service disposed");
    const k = key(projectId, agentId, folder.id);
    if (this.removing.has(k)) throw new WorkbenchNotFound("no such workbench");
    // The tab list, iframe and watcher can arrive together. They share one load of the same
    // revision instead of recompiling it and disposing its newly created tree for each caller.
    const inFlight = this.loading.get(k);
    if (
      inFlight &&
      this.loadingRevision.get(k) === folder.revision &&
      (!fresh || this.loadingFresh.has(inFlight))
    ) {
      return inFlight;
    }
    let token = this.loadToken.get(k);
    if (!token) {
      token = { retired: false };
      this.loadToken.set(k, token);
    }
    const after = this.queue.get(k) ?? Promise.resolve();
    const run = after
      .catch(() => undefined)
      .then(async () => {
        if (this.disposed) throw new Error("workbench service disposed");
        if (token.retired || this.removing.has(k)) throw new WorkbenchNotFound("no such workbench");
        const read = await readSettledSource(folder.dir, folder.id);
        // Removed since it was asked for, folder and all; one that lost its package.json only is below.
        if (read === null && !fs.existsSync(folder.dir)) {
          this.detachIfMissing(projectId, agentId, folder.id);
          throw new WorkbenchNotFound("no such workbench");
        }
        // Gone since it was asked for: a failed load, whose error the caller is told.
        const current = read?.folder ?? folder;
        // Checked in the queue, after the loads before it: a switch turned off since this was
        // asked for is what wins (setEnabled waits for every load queued before its marker).
        if (!(await this.runs(projectId, agentId, current))) throw new WorkbenchDisabled(folder.id);
        if (token.retired) throw new WorkbenchNotFound("no such workbench");
        if (this.loading.get(k) === run) this.loadingRevision.set(k, current.revision);
        return this.loadNow(projectId, agentId, current, read?.source ?? null, fresh, by, token);
      });
    this.queue.set(k, run);
    this.loading.set(k, run);
    if (fresh) this.loadingFresh.add(run);
    this.loadingRevision.set(k, folder.revision);
    // Once per run: a caller that shares the run above hears nothing new.
    this.publish(projectId, {
      type: "workbench_building",
      projectId,
      agentId,
      workbenchId: folder.id,
    });
    void run
      .finally(() => {
        if (this.queue.get(k) === run) this.queue.delete(k);
        if (this.loading.get(k) === run) {
          this.loading.delete(k);
          this.loadingRevision.delete(k);
          if (this.loadToken.get(k) === token) this.loadToken.delete(k);
        }
      })
      .catch(() => undefined);
    return run;
  }

  /** Boots the folder; on failure keeps the previous instance and reports the error. */
  private async loadNow(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    source: readonly SourceFile[] | null,
    fresh: boolean,
    by: VersionAuthor | undefined,
    token: { retired: boolean },
  ): Promise<Loaded> {
    const k = key(projectId, agentId, folder.id);
    const previous = this.loaded.get(k);
    const loadedAt = this.clock.now().toISOString();
    let next: Loaded;
    /** The tree this attempt booted, so a later throw can let it go instead of leaking it. */
    let booted: { dispose: () => void } | null = null;
    /** Its handler's subscriptions (./subscribe.ts): they end with the tree, or here if it never serves. */
    let subscriptions: WorkbenchSubscriptions | null = null;
    /** Its compiled output; the pages stay aside until the load has succeeded. */
    let build: Build | null = null;
    /** Published into `this.pageIds` only once this boot succeeds. */
    let pageId: PageSource;
    // Read whether or not the load succeeds: what the files declare is not the serving instance's.
    const appCenter = await readAppCenterManifest(folder.dir, folder.id);
    try {
      const manifests = await readManifests(folder);
      // Back again only now: `folder` is an older reading, and nothing may be made of it.
      if (source === null) throw new Error("package.json could not be read; reload to try again");
      const tabs = contributedTabs(manifests, uiBase(projectId, agentId, folder.id));
      const extraKeys = extraManifestIfaceKeys(manifests);
      const platform = this.platformTable.table(extraKeys);
      build = await this.builds.build(
        agentDir(this.paths.root, projectId, agentId),
        folder,
        source,
        { questions: ifaceQuestions(manifests), extraKeys, platform },
        fresh,
        () => {
          if (token.retired) throw new WorkbenchNotFound("no such workbench");
        },
      );
      if (token.retired) throw new WorkbenchNotFound("no such workbench");
      pageId = this.reservePageId(k);
      const root = await loadDefs(manifests, build, pageId);
      const own = new WorkbenchSubscriptions({
        channels: this.channels,
        statusOf: (sessionId) => this.runner.statusOf(sessionId),
        clock: this.clock,
        log: (line) => this.log.info(`[workbench ${folder.id}] ${line}`),
      });
      subscriptions = own;
      let treeDisposed = false;
      const host = await this.host(projectId, agentId, folder, own, () => treeDisposed, pageId);
      if (token.retired) throw new WorkbenchNotFound("no such workbench");
      const modules = await bootModules(root, {
        ifaces: platform,
        resources: this.resources!,
        published: {
          ifaces: {
            [HOST_MODULE]: { host: hostDecl(platform) },
            [WEB_MODULE]: { web: webSlotsDecl(platform) },
          },
          values: { [HOST_MODULE]: { host }, [WEB_MODULE]: { web: {} } },
        },
      });
      // Whatever lets this tree go — a reload replacing it, a removal, the platform going away —
      // ends its handler's subscriptions with it: each one holds a Session's channel.
      const tree: ModuleTree = {
        ...modules,
        dispose: () => {
          treeDisposed = true;
          try {
            modules.dispose();
          } finally {
            own.close();
          }
        },
      };
      const alias = Object.entries(root.manifest.provides).find(
        ([, ref]) => ref === MAIN_IFACE,
      )![0];
      const main = tree.api<Loaded["main"]>(ROOT_MODULE, alias);
      booted = tree;
      if (token.retired) throw new WorkbenchNotFound("no such workbench");
      // In place before this tree serves, and before anything the old one served is let go.
      await build.commit();
      // Its folder can go while the build's record is written: a retired load publishes nothing.
      if (token.retired) throw new WorkbenchNotFound("no such workbench");
      next = {
        folder,
        tree,
        main,
        tabs,
        loadedAt,
        error: null,
        uiBuild: build.pages ? folder.revision : null,
        pageHints: build.hints ? null : build.pageHints,
        appCenter,
      };
    } catch (err) {
      const retired = token.retired;
      const error = messageOf(err);
      // A compile that the end of the server cut short is no fault of the workbench.
      if (!retired && !this.disposed) this.log.error(`${k}@${folder.revision}: ${error}`);
      // A tree booted before the throw serves nobody: nothing holds it, so it is let go here
      // rather than left behind. The previous instance keeps answering — it was never
      // disposed, because that only happens once the new one is in place.
      try {
        booted?.dispose();
      } catch (disposeErr) {
        this.log.warn(`${k}@${folder.revision}: failed boot dispose: ${messageOf(disposeErr)}`);
      }
      try {
        subscriptions?.close();
      } catch (closeErr) {
        this.log.warn(
          `${k}@${folder.revision}: failed boot subscriptions close: ${messageOf(closeErr)}`,
        );
      }
      try {
        build?.discard();
      } catch {
        // Left aside; the next load of this revision clears it.
      }
      if (retired) {
        throw err instanceof WorkbenchNotFound ? err : new WorkbenchNotFound("no such workbench");
      }
      if (this.disposed) {
        throw new Error("workbench service disposed");
      }
      next = {
        folder,
        tree: previous?.tree ?? null,
        main: previous?.main ?? null,
        tabs: previous?.tabs ?? [],
        loadedAt: previous?.loadedAt ?? loadedAt,
        error,
        uiBuild: previous?.uiBuild ?? null,
        appCenter,
      };
      // Not for a folder that is gone: writing there would bring it back.
      if (source !== null || fs.existsSync(folder.dir)) {
        writeLoadStatus(folder.dir, {
          revision: folder.revision,
          checkedAt: loadedAt,
          error: next.error,
          tabs: next.tabs.map((tab) => tab.key),
          hints: hintsOf(next),
        });
      }
      // A folder that was away says nothing of its revision: whoever asks next loads it again.
      if (source !== null) this.loaded.set(k, next);
      const errInfo = await this.info(projectId, agentId, folder.id, next);
      if (this.disposed) throw new Error("workbench service disposed");
      if (token.retired) throw new WorkbenchNotFound("no such workbench");
      this.notify(projectId, agentId, errInfo);
      return next;
    }
    if (this.disposed) {
      try {
        next.tree?.dispose();
      } catch {
        // Service is already disposing.
      }
      throw new Error("workbench service disposed");
    }
    // Swap the serving instance and retire the previous one synchronously (no intervening await)
    // so concurrent requests never observe a disposed tree in `this.loaded`.
    this.pageIds.set(k, pageId);
    this.loaded.set(k, next);
    previous?.tree?.dispose();
    const writeStatus = () =>
      writeLoadStatus(folder.dir, {
        revision: folder.revision,
        checkedAt: loadedAt,
        error: null,
        tabs: next.tabs.map((tab) => tab.key),
        hints: hintsOf(next),
        ...(next.pageHints === undefined ? {} : { pageHints: next.pageHints }),
      });
    writeStatus();
    pruneBuilds(folder.dir, folder.revision);
    if (this.builds.cameWithTheApp(folder.revision)) void this.expectAnother(projectId);
    if (folder.refused.length > 0) {
      this.log.warn(
        `${k}@${folder.revision}: not in its versions, git refuses the name: ${folder.refused.join(", ")}`,
      );
    }
    await this.recordRevision(projectId, agentId, folder, by);
    if (token.retired) {
      this.unrecorded.delete(k);
      throw new WorkbenchNotFound("no such workbench");
    }
    if (this.disposed) {
      throw new Error("workbench service disposed");
    }
    const okInfo = await this.info(projectId, agentId, folder.id, next);
    if (this.disposed) throw new Error("workbench service disposed");
    if (token.retired) throw new WorkbenchNotFound("no such workbench");
    this.notify(projectId, agentId, okInfo);
    // Not awaited: whoever opens the page has it already.
    void build
      ?.hints?.()
      .then(
        (hints) => {
          next.pageHints = hints;
        },
        (err: unknown) => {
          next.pageHints = [
            `Not looked for: ${messageOf(err)}. The page may have parts to mend. Reload the workbench to look again.`,
          ];
          if (!this.disposed) this.log.warn(`${k}: no page hints: ${messageOf(err)}`);
        },
      )
      .then(() => {
        // Only over the status this load wrote: a newer load or a removal has the last word.
        if (!this.disposed && this.loaded.get(k) === next && !this.removing.has(k)) writeStatus();
      });
    return next;
  }

  private async host(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    subscriptions: WorkbenchSubscriptions,
    isDisposed: () => boolean,
    pageId: PageSource,
  ) {
    const service = this;
    let state: unknown = await readState(folder.dir);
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
    return {
      pageId,
      listAgents: () =>
        service.agents
          .list(projectId)
          .filter((row) => row.agentId !== SYSTEM_AGENT_ID || usersSystemId)
          .map((row) => ({ agentId: row.agentId })),
      async createSession(opts?: Parameters<WorkbenchHost["createSession"]>[0]) {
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
          // The page's id, so the Sessions one page opened are told apart from another page's
          // (`PageSource`).
          source: pageId,
          client: "workbench",
        });
      },
      async run(sessionId: string, input: WorkbenchInput[]) {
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
        // The final answer is in only once the Session is quiescent: a Task that ended while
        // background work it started still owes a report has given a status, not the answer.
        const status = () => (service.runner.isQuiescent(sessionId) ? "idle" : "running");
        if (status() !== "idle") return workbenchResult(status(), []);
        const row = service.sessionIndex.findById(sessionId)!;
        const messages = await service.traces.readMessages(projectId, row.agentId, sessionId);
        // A new task can begin while reading the trace; never label its prior answer complete.
        return workbenchResult(status(), messages);
      },
      subscribe(sessionId: string, listener: (record: WorkbenchRecord) => void) {
        service.ownSession(projectId, sessionId, "subscribe");
        return subscriptions.subscribe(sessionId, listener);
      },
      // The folders are made before their paths are handed out: the Agent they are named to
      // may be sandboxed, and its commands can write the agent level only once it exists.
      dataPaths: (level?: WorkbenchDataLevel) => {
        const { paths, bases } = levelFolders(level, place, "dataPaths");
        ensureDir(bases.dataDir, paths.dataDir, "dataPaths");
        ensureDir(bases.cacheDir, paths.cacheDir, "dataPaths");
        ensureDir(bases.stateDir, paths.stateDir, "dataPaths");
        return paths;
      },
      socketPath: (name: string, level?: WorkbenchDataLevel) => {
        const { paths, bases } = levelFolders(level, place, "socketPath");
        const at = socketPathIn(paths.stateDir, name);
        if (process.platform !== "win32") ensureDir(bases.stateDir, paths.stateDir, "socketPath");
        return at;
      },
      getState: () => state,
      async setState(next: unknown) {
        if (isDisposed()) throw new Error("workbench instance disposed");
        await writeState(folder.dir, next ?? null);
        state = next ?? null;
      },
      log: (message: string) => service.log.info(`[workbench ${folder.id}] ${message}`),
    };
  }

  /** A workbench reaches the Sessions of its own Project and no others. */
  private ownSession(projectId: string, sessionId: string, call: string): void {
    if (this.sessionIndex.findById(sessionId)?.projectId !== projectId) {
      throw new Error(`${call}: this Project has no Session '${sessionId}'`);
    }
  }

  /**
   * Drops a workbench's live instance, cached page binding, and queued/running loads when its
   * folder is confirmed absent on disk (`ENOENT`/`ENOTDIR`). Unreadable folders (`EACCES`, etc.)
   * stay intact. Runs synchronously so no new boot can interleave between observation and cleanup.
   */
  private detachIfMissing(projectId: string, agentId: string, workbenchId: string): void {
    const k = key(projectId, agentId, workbenchId);
    // An explicit removal stages a rename; failed history writes put the same folder back.
    if (this.removing.has(k)) return;
    if (
      !this.loaded.has(k) &&
      !this.pageIds.has(k) &&
      !this.loading.has(k) &&
      !this.pending.has(k)
    ) {
      return;
    }
    const pkg = path.join(
      workbenchesDir(this.paths.root, projectId, agentId),
      workbenchId,
      "package.json",
    );
    if (!isAbsentOnDisk(pkg)) return;
    const t = this.pending.get(k);
    if (t) clearTimeout(t);
    this.pending.delete(k);
    const token = this.loadToken.get(k);
    if (token) {
      token.retired = true;
      this.loadToken.delete(k);
    }
    this.loading.delete(k);
    this.loadingRevision.delete(k);
    if (this.loaded.has(k)) this.forget(projectId, agentId, workbenchId);
    else this.pageIds.delete(k);
  }

  /** Drops live instances, cached page bindings, and in-flight loads for folders no longer on disk. */
  private pruneMissing(
    projectId: string,
    agentId: string,
    folders: readonly WorkbenchFolder[],
  ): void {
    const prefix = key(projectId, agentId, "");
    const alive = new Set(folders.map((f) => key(projectId, agentId, f.id)));
    const missingIds = new Set<string>();
    for (const map of [this.loaded, this.pageIds, this.loading, this.pending]) {
      for (const k of map.keys()) {
        if (k.startsWith(prefix) && !alive.has(k)) missingIds.add(k.slice(prefix.length));
      }
    }
    for (const workbenchId of missingIds) {
      this.detachIfMissing(projectId, agentId, workbenchId);
    }
  }

  private async recordRevision(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
    by?: VersionAuthor,
  ): Promise<void> {
    const k = key(projectId, agentId, folder.id);
    try {
      if (folder.unread.length > 0) {
        // Said once; each look at the workbench asks again, as the file may be gone by then.
        if (this.unrecorded.get(k)?.revision === folder.revision) return;
        throw new Error(`could not read ${folder.unread.join(", ")}`);
      }
      // Exactly the bytes that loaded: an edit since then is the next load's version.
      const files = await readLoadedSource(folder);
      if (files === null) {
        this.log.warn(
          `${k}@${folder.revision}: version not recorded: the files changed after they were read`,
        );
        return;
      }
      await this.repo(projectId, agentId).commitPath(
        repoPath(folder.id),
        files,
        `workbench ${folder.id} @${folder.revision}`,
        { by },
      );
      if (this.unrecorded.get(k)?.revision === folder.revision) this.unrecorded.delete(k);
    } catch (err) {
      this.unrecorded.set(k, { revision: folder.revision, by });
      this.log.warn(`${k}@${folder.revision}: version not recorded: ${messageOf(err)}`);
    }
  }

  /**
   * Before the source is replaced: an edit whose version is still missing gets it, and one that
   * can have none, because a file can't be read, is not overwritten.
   */
  private async keepCurrent(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
  ): Promise<void> {
    if (folder.unread.length > 0) {
      throw new HttpError(
        409,
        "workbench_conflict",
        `Could not read ${folder.unread.join(", ")}, so the current files are in no version and would be lost. Make it readable or delete it, then try again.`,
      );
    }
    const left = this.unrecorded.get(key(projectId, agentId, folder.id));
    if (left) await this.recordRevision(projectId, agentId, folder, left.by);
  }

  /** Serializes a deferred version retry on the same per-workbench queue as loads. */
  private retryRecordRevision(
    projectId: string,
    agentId: string,
    folder: WorkbenchFolder,
  ): Promise<void> {
    const k = key(projectId, agentId, folder.id);
    if (this.removing.has(k) || this.held.has(`${projectId}/${agentId}`)) return Promise.resolve();
    const after = this.queue.get(k) ?? Promise.resolve();
    const run = after
      .catch(() => undefined)
      .then(async () => {
        const current = this.loaded.get(k);
        const pending = this.unrecorded.get(k);
        if (
          !this.disposed &&
          !this.removing.has(k) &&
          !this.held.has(`${projectId}/${agentId}`) &&
          current &&
          current.folder.revision === folder.revision &&
          pending?.revision === folder.revision
        ) {
          await this.recordRevision(projectId, agentId, folder, pending.by);
        }
      });
    this.queue.set(k, run);
    void run
      .finally(() => {
        if (this.queue.get(k) === run) this.queue.delete(k);
      })
      .catch(() => undefined);
    return run;
  }

  /** Drops a workbench's instance and tells the Project's users it is gone. */
  private forget(projectId: string, agentId: string, workbenchId: string): void {
    const k = key(projectId, agentId, workbenchId);
    this.unrecorded.delete(k);
    this.unload(k);
    this.publish(projectId, { type: "workbench_removed", projectId, agentId, workbenchId });
  }

  private notify(projectId: string, agentId: string, workbench: WorkbenchInfo): void {
    this.publish(projectId, { type: "workbench_updated", projectId, agentId, workbench });
  }

  /** Users of the Project (owner + members) hear about the change. */
  private publish(projectId: string, event: WorkbenchServerEvent): void {
    const users = new Set(this.members.list(projectId).map((m) => m.userId));
    const owner = this.projects.findById(projectId)?.ownerUserId;
    if (owner) users.add(owner);
    for (const userId of users) {
      this.channels.peek(userChannelKey(userId))?.publish(event, "server_event");
    }
  }

  private watch(projectId: string, agentId: string): void {
    const k = `${projectId}/${agentId}`;
    if (this.watchers.has(k) || this.disposed || this.held.has(k)) return;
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
      watcher = fs.watch(dir, { recursive: true }, (_event, filename) => {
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
      });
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
      void this.list(projectId, agentId).catch((err) => this.log.warn(`${k}: ${messageOf(err)}`));
    };
    const watcher = { close: () => fs.unwatchFile(declared, appeared) };
    try {
      fs.watchFile(declared, { persistent: false, interval: 500 }, appeared);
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
        const wasLoaded = this.loaded.has(k);
        void this.reloadIfChanged(projectId, agentId, workbenchId).catch((err) => {
          // A folder read already in flight can settle after shutdown closed the Project database.
          if (this.disposed) return;
          if (err instanceof WorkbenchNotFound) {
            // `folder()` already called `forget()` for a loaded instance; announce an unloaded
            // folder's removal only once confirmed absent on disk.
            if (
              !wasLoaded &&
              isAbsentOnDisk(
                path.join(
                  workbenchesDir(this.paths.root, projectId, agentId),
                  workbenchId,
                  "package.json",
                ),
              )
            ) {
              this.publish(projectId, {
                type: "workbench_removed",
                projectId,
                agentId,
                workbenchId,
              });
            }
            return;
          }
          // Switched off between the check and the load: nothing to do.
          if (err instanceof WorkbenchDisabled) return;
          this.log.warn(`${k}: ${messageOf(err)}`);
        });
      }, WATCH_SETTLE_MS),
    );
  }
}

export { WorkbenchNotFound };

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
function webSlotsDecl(platformTable: IfaceTable): IfaceDecl {
  const decl = platformTable.ifaces[WEB_IFACE];
  if (!decl) throw new Error(`${WEB_IFACE} is not in ifaces.json (regenerate it)`);
  const slots: IfaceDecl["slots"] = {};
  for (const name of OPEN_WEB_SLOTS) {
    const slot = decl.slots[name];
    if (!slot) throw new Error(`${WEB_IFACE} declares no slot '${name}' (regenerate ifaces.json)`);
    slots[name] = slot;
  }
  return { name: "WorkbenchWebSlots", methods: {}, slots };
}

function extraManifestIfaceKeys(manifests: readonly Manifest[]): string[] {
  const out = new Set<string>();
  for (const m of manifests) {
    for (const need of Object.values(m.requires)) {
      const key = ifaceKey(m.name, need.iface);
      if (key !== HOST_IFACE && key !== MAIN_IFACE) out.add(key);
    }
    for (const ref of Object.values(m.provides)) {
      const key = ifaceKey(m.name, ref);
      if (key !== HOST_IFACE && key !== MAIN_IFACE) out.add(key);
    }
  }
  return [...out];
}

/** The published `WorkbenchHost` declaration, straight from the platform's interface table. */
function hostDecl(platformTable: IfaceTable): IfaceDecl {
  const decl = platformTable.ifaces[HOST_IFACE];
  if (!decl) throw new Error(`${HOST_IFACE} is not in ifaces.json (regenerate it)`);
  return decl;
}
