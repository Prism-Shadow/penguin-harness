/**
 * THE platform: the one hot-swappable unit this build of the server packages.
 *
 * The repo carries exactly one platform — versions exist BETWEEN deployments
 * (this packaged build vs the next bundle pushed over HTTP), not as parallel
 * files. When a future build changes the context shape, it bumps `version`
 * and ships the migrator alongside the new schema; the previous shape lives
 * only in already-parked documents out in the world.
 *
 * PLATFORM LAYER — WHERE POLICY BELONGS. Anything a deployment might want to
 * change (business APIs, what an agent sees, how a capability behaves) goes
 * here rather than in the runtime, and reaches installations by one HTTP push
 * instead of a rebuild. Worth remembering when something looks like it must
 * live in the shell: this code runs INSIDE the server process, so in-process
 * effects (e.g. extending process.env for the shells agents spawn) are
 * deliverable from boot() with no runtime change. See packages/hmr/README.md.
 *
 * This packaged platform carries the WHOLE business surface (see app.ts):
 * every business service and route is assembled inside create() over the runtime's
 * published capabilities, and serves through the seam in ../hmr/http-seam.ts — it
 * sees every request before the runtime's own routes do and answers null for the
 * ones it does not own. A pushed bundle therefore replaces the business wholesale:
 * adding or changing an endpoint or a service needs no runtime change.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { WebSocket } from "ws";
import type {
  Impl,
  Json,
  Park,
  IfaceTable,
  Instance,
  ManifestTable,
  ModuleDef,
  ModuleTree,
} from "@prismshadow/penguin-core/kernel";
import {
  closedShape,
  defineIface,
  schema,
  type,
  boot,
  bootModules,
  initialDoc,
  ModuleBootError,
  moduleDefOf,
  upgrade,
} from "@prismshadow/penguin-core/kernel";
import type { HmrHost, PlatformBundle } from "@prismshadow/penguin-hmr";
import { TerminalManager } from "../terminal/manager.js";
import type { TerminalSession } from "@prismshadow/penguin-library-terminal/session";
import {
  MACHINE_SESSION_IFACE,
  SESSION_GROUP,
  SESSION_SHAPE_ID,
} from "@prismshadow/penguin-library-machine/transport";
import type { HeldSession } from "@prismshadow/penguin-library-machine/transport";
import type { RemoteTerminals } from "@prismshadow/penguin-library-machine/terminal-relay";
import { identityFrom } from "@prismshadow/penguin-library-terminal/identity";
import { bindTerminalStream } from "@prismshadow/penguin-library-terminal/stream";
import { isApiSocketRef } from "@prismshadow/penguin-library-terminal/socket-ref";
import type { AttachedStream } from "@prismshadow/penguin-library-terminal/socket-ref";
import { serveApiSocket } from "../socket/serve.js";
import { carryStreamAnswer } from "@prismshadow/penguin-library-http/socket-stream-answer";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { AgentStateStore } from "@prismshadow/penguin-library-session/runtime/agent-state";
import type { SessionManager } from "@prismshadow/penguin-library-platform/session-manager";
import { terminalRoutes } from "@prismshadow/penguin-library-terminal/routes";
import type { Identity } from "@prismshadow/penguin-library-terminal/identity";
import { platformDef } from "../platform.js";
import type { AppInitializers } from "@prismshadow/penguin-library-platform/app-initializers";
import { SandboxModule } from "@prismshadow/penguin-library-sandbox/module";
import ifaceTable from "../ifaces.json" with { type: "json" };
import { declined, seamHttp } from "./hono-seam.js";
import {
  PENGUIN_FAMILY,
  RESOURCE_IFACES_RESOURCE_ID,
  HMR_CHANNELS_RESOURCE_ID,
  HMR_TEST_PLUGINS_RESOURCE_ID,
  claimHmrCapabilities,
  Log,
} from "./capabilities.js";
import type { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { Interfaces, MembersOf, ReassemblyChange } from "./capabilities.js";
import {
  type LoadedPlugin,
  PLUGINS_RESOURCE_ID,
  PluginHost,
  pluginHostFrom,
} from "@prismshadow/penguin-library-plugin/host";
import type { DocsSync } from "../services/docs-sync.js";
import {
  loadRootPluginHost,
  pluginBases,
  readPluginClosure,
  resolvePluginPackage,
  type PluginBase,
} from "@prismshadow/penguin-library-plugin/loader";
import {
  PLUGINS_LOCK_FILE,
  PLUGINS_LOCK_VERSION,
  installActiveBuiltins,
  installBuiltinPackage,
  readPluginsLock,
  refreshStagedBuiltins,
  resolvePluginsLockEntries,
  samePluginsLock,
  writePluginsLock,
  type PluginsLock,
} from "@prismshadow/penguin-library-plugin/plugins-lock";
import {
  UnsatisfiedPluginsError,
  bootWithoutUnsatisfied,
  type PluginSelection,
} from "@prismshadow/penguin-library-plugin/unsatisfied";
import { ensurePluginPlatformPorts } from "../plugin/platform-ports.js";
import { listPreinstalledOnce } from "../services/preinstall-once.js";
import { preinstalledModules } from "@prismshadow/penguin-library-plugin/preinstall";
import { systemAppModules } from "@prismshadow/penguin-library-plugin/system-app-modules";
import { relistSystemAppModules } from "@prismshadow/penguin-library-plugin/system-app-relist";
import type {
  PluginModulePreinstalls,
  PluginModuleRequests,
  Settings,
} from "@prismshadow/penguin-library-setting";
import {
  LayoutMigrationError,
  useInstalledPluginPrefix,
  useLibraryHost,
  usePushedPluginLibrary,
  userText,
} from "@prismshadow/penguin-core";
import { pluginsPrefix, withPrefixLock } from "@prismshadow/penguin-library-plugin/install";
import {
  beginInstallTransaction,
  recoverInterruptedInstalls,
  type InstallTransaction,
} from "@prismshadow/penguin-library-plugin/install-transaction";
import { serverPackageDir } from "../plugin/library-host.js";
import { pushedLibraryDir, unpackedAssetsDir } from "./asset-archives.js";
import { registerPlatformHostSharedModules } from "./host-shared.js";
import { takePushSlip } from "./push-plugins.js";
import type { PushSlip } from "./push-plugins.js";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { ProjectLifecycle } from "@prismshadow/penguin-library-project";
import {
  clearPendingInitialProject,
  readPendingInitialProject,
} from "../pending-initial-project.js";
import type { ServerEvent, UnsatisfiedPlugin } from "../api/types.js";
import { runPostBootDbCompat, runPreBootDbCompat } from "./compat.js";
import { migrateDataRoot } from "../layout/migrate-data-root.js";
import type { Auth, Users } from "@prismshadow/penguin-library-auth";
import { MachinesRepo } from "@prismshadow/penguin-library-machine/machine";

/**
 * This server's hot host: the mechanism (@prismshadow/penguin-hmr) with the api ITS platforms
 * expose. The mechanism is generic on purpose — it cannot name a route or a service — so the
 * product supplies the type here, once, and everything that holds a host uses this alias.
 */
export type ServerHmrHost = HmrHost<PlatformApi>;

/** Directory holding shipped app-root plugins (`package.json` + `<pkg>/`, no nested `node_modules`). */
export const APP_PLUGINS_DIR = "app-plugins";

/** Single pinned resource: load directory (overridable in tests) and host-expected plugin names. */
export interface AppPluginsRoot {
  readonly dir: string;
  readonly required: readonly string[];
  /** When true, allow booting `CorePlatformModule` if only `@prismshadow/penguin-library-db` is installed yet. */
  readonly allowCoreBoot?: boolean;
  /** Caller-owned selector choosing `CorePlatformModule` vs full `PlatformModule` on each boot/reassembly. */
  readonly coreOnly?: () => boolean;
  /** Optional app-plugin specifiers to load while `coreOnly` is active (defaults to `["@prismshadow/penguin-library-db"]`). */
  readonly coreSpecifiers?: readonly string[];
  /** Optional plugins mounted only while `coreOnly` is active; dropped automatically on promotion. */
  readonly onboardingPlugins?: readonly LoadedPlugin[];
}

/** Resource holding the host installation's `app-plugins/` directory and expected names, pinned by `app.ts`. */
export const APP_PLUGINS_DIR_RESOURCE_ID = "platform.appPluginsDir";

declare const __PENGUIN_REQUIRED_APP_PLUGINS__: readonly string[] | undefined;

/** Reads required app plugin names from a build-staged `app-plugins/package.json`, failing closed if empty/invalid. */
export function readAppPluginNames(dir: string): string[] {
  const manifestPath = path.join(dir, "package.json");
  const { dependencies } = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    dependencies?: unknown;
  };
  const entries =
    dependencies && typeof dependencies === "object" && !Array.isArray(dependencies)
      ? Object.entries(dependencies)
      : [];
  if (entries.length === 0 || !entries.every(([k, v]) => k && typeof v === "string" && v)) {
    throw new Error(`App plugin manifest declares no valid required plugins: ${manifestPath}`);
  }
  return entries.map(([name]) => name);
}

function applyModuleReplacements(
  defs: readonly ModuleDef[],
  replace: ReadonlyMap<string, ModuleDef>,
): ModuleDef[] {
  if (replace.size === 0) return [...defs];
  return defs.map((def) => {
    const replacement = replace.get(def.manifest.name);
    if (replacement !== undefined) {
      if (replacement.manifest.name !== def.manifest.name) {
        throw new ModuleBootError(
          `replacement for '${def.manifest.name}' is named '${replacement.manifest.name}' — a replacement keeps the name of the node it stands in for`,
        );
      }
      return replacement;
    }
    if (def.children === undefined || def.children.length === 0) return def;
    return { ...def, children: applyModuleReplacements(def.children, replace) };
  });
}

export interface PlatformApi extends Park {
  info(): Json;
  /** The platform's log. The layer writes its request lines through it while there is one. */
  log(line: string): void;
  /**
   * The HTTP seam (hmr/http-seam.ts): every request is offered here first, and null
   * declines it to the runtime's own routes. This is how a business API ships by push
   * instead of by rebuilding and redeploying every installation.
   */
  http(request: Request): Promise<Response | null>;
  /**
   * In-process accessors for the one thing the seam cannot carry: a live socket. The
   * runtime's ws transport authenticates an upgrade, then hands the socket over with the
   * reference it authenticated — a pty's session, or the API socket's user — for the
   * platform's protocol to drive. `url` is the upgrade's own: its public origin (the browser's
   * scheme, host and port; @prismshadow/penguin-library-http/public-origin) with the path and query it asked for.
   */
  terminals(): TerminalManager;
  attachStream(ws: WebSocket, ref: AttachedStream, url: URL, log: (l: string) => void): void;
  /**
   * The module tree this App built (null on a declared bare kernel). In-process member,
   * NOT a registry entry: the runtime holds this instance already (hmr.ensure()), so a
   * "current App" pointer in the registry would be a duplicate channel.
   */
  business(): ModuleTree | null;
  /** Process-exit graceful drain (manager ≤5s wrap-up, workbench park); no-op without business. */
  shutdown(): Promise<void>;
  /**
   * The asynchronous tail of this App's dispose — set by the dispose effect, awaited by
   * the KERNEL between dispose and the successor's boot (see core kernel/upgrade.ts), so
   * a new App never races the old one's aborted work. Undefined until disposed.
   */
  drained(): Promise<void> | undefined;
}

/**
 * `terminals` is the linear-state half of this document: the pty processes themselves live
 * in the runtime's resource registry (they must — a swap disposes this tree), and the
 * document carries only their handle ids so the next instance can claim them back.
 */
/**
 * The platform node's parked document. It has ONE version and only grows: a field, once
 * written, keeps its meaning and stays written, so any platform ever pushed to a data
 * root can read the document the newest one parks — the rollback a hot update must never
 * lose. `terminals` and `sandbox` are what the first platforms parked and still read;
 * `modules` is what the module tree parks, one document per node. This platform writes
 * all three and reads `modules` first.
 */
export type PlatformCtx = {
  motd: string;
  /** pty handle ids (the terminal module's parked state, also written here for older readers). */
  terminals?: string[];
  /** Sandbox settings (the sandbox module's parked state, also written here for older readers). */
  sandbox?: Json;
  /** Each module's parked document, by node name (kernel bootModules). */
  modules?: Record<string, Json>;
};

export const PlatformIface = defineIface<PlatformApi, PlatformCtx>({
  name: "platform",
  version: 1,
  context: schema<PlatformCtx>(
    // arktype infers `unknown` for the index signature where the context says Json; the
    // runtime shape is the same, so the one cast lives here. Undeclared keys pass, so a
    // reader that predates a field is not stopped by it.
    type({
      motd: "string",
      "terminals?": "string[]",
      "sandbox?": "unknown",
      "modules?": { "[string]": "unknown" },
    }) as never,
  ),
  methods: ["park", "info", "http", "terminals", "attachStream", "log"],
});

/** The node names the two parking modules were keyed by before nodes were named by class. */
const RENAMED_NODES: Record<string, string> = {
  terminal: "TerminalModule",
  sandbox: "SandboxModule",
};

/**
 * The module documents to boot from: what the last platform parked under `modules`
 * (older node names mapped to the current ones), completed from the top-level fields
 * when a platform older than the module tree parked them there.
 */
function parkedModules(context: PlatformCtx): Record<string, Json> {
  const modules: Record<string, Json> = {};
  for (const [key, value] of Object.entries(context.modules ?? {}))
    modules[RENAMED_NODES[key] ?? key] = value;
  if (modules.TerminalModule === undefined && context.terminals !== undefined)
    modules.TerminalModule = { v: 1, self: { terminals: context.terminals } };
  if (modules.SandboxModule === undefined && context.sandbox !== undefined)
    modules.SandboxModule = { v: 1, self: { settings: context.sandbox } };
  return modules;
}

/** A parking module's own state out of the tree's parked documents, for the top-level fields. */
function parkedSelf(modules: Record<string, Json>, node: string): Record<string, Json> | null {
  const doc = modules[node];
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) return null;
  const self = (doc as { self?: Json }).self;
  return self !== null && typeof self === "object" && !Array.isArray(self)
    ? (self as Record<string, Json>)
    : null;
}

/**
 * The resource interfaces this platform parks, by ID-prefix group (see
 * RESOURCE_IFACES_RESOURCE_ID in ./capabilities.ts): create() integrates a group its
 * predecessor declared only at the SAME version and hard-stops it otherwise. `terminal`
 * is the spawn primitive — a live pty behind a deliberately stable contract, expected to
 * stay at v1 across upgrades that change everything else; `platform` is the current-App
 * pointer.
 */
interface ParkedInterfaces extends Interfaces {
  family: string;
  terminal: MembersOf<TerminalSession>;
  /**
   * Versioned in its NAME (transport/ssh-session.ts SESSION_GROUP): a delivered object runs old
   * code. Judged by STRUCTURE too, at create(): the closed shape of MachineSession registered
   * beside the sessions (SESSION_SHAPE_ID) must equal this build's, or the group is doomed.
   */
  [SESSION_GROUP]: MembersOf<HeldSession>;
  agent: MembersOf<HandedAgentState>;
}

/**
 * The Agent state as one App leaves it for the next (PRFC-0015): the AgentState node
 * itself, the closed shape of the AgentState interface as the leaving build declares it,
 * and — once the entry's disposer has run — the end of the runs it stopped.
 *
 * The envelope is the group's declared contract and stays this small on purpose. What the
 * state LOOKS like is not declared by hand anywhere: `shape` is printed from the generated
 * interface table, so a change to RuntimeEntry or RuntimeSession changes it by itself.
 */
interface HandedAgentState {
  state: object;
  shape: string | null;
  stopped?: Promise<void>;
}

/** Registry id of the handed-over Agent state — in the `agent:` group, so a build that does not declare the group stops the runs behind it. */
const AGENT_STATE_RESOURCE_ID = "agent:state";
/** The AgentState interface's key in the generated table. */
const AGENT_STATE_IFACE = "penguin#AgentState";
/**
 * What a Session whose Task a swap had to stop is started again with. The stopped turn
 * itself comes back through core's carry-over (`[turn_aborted]`); this only says why.
 */
const RESUME_AFTER_UPDATE =
  "[harness_updated] The harness was updated while you were working and your run was interrupted. Continue from where you left off.";

/**
 * The API sockets the platform shell serves (PRFC-0011), handed to the successor platform
 * as one handle that closes them all. A socket's calls resolve the App of the moment for as
 * long as the SHELL lives (a re-assembly changes nothing for it); a push replaces the shell,
 * and the socket would keep dispatching into the replaced one — its machines, sessions and
 * hubs handed over, its local routes still answering, every call through a machine hanging
 * without a word. So the successor closes them (1012) once it is up, and the browser's
 * client reconnects through the runtime's handshake and re-issues its streams.
 */
const API_SOCKETS_RESOURCE_ID = "apiSockets:open";
/**
 * How long after the successor's boot its predecessor's sockets are closed. The runtime
 * re-points its own tree to the successor right after the swap resolves; a reconnect that
 * arrived before that (a runtime from before #827 authenticates the handshake on a snapshot
 * of the tree) read a disposed tree and took the process down. Two seconds is far more
 * than that hand-off takes and far less than anyone notices.
 */
const RECONNECT_GRACE_MS = 2_000;

export const DECLARED_RESOURCES: ParkedInterfaces = {
  family: PENGUIN_FAMILY,
  // The predecessor's open API sockets, as the successor closes them (see the ID's doc).
  apiSockets: ["close"],
  // A parked pty, as its adopters use it — EVERY member reached after adoption, not a
  // representative sample: the manager (id, seq, ownerUserId, alive, info, onExit, kill,
  // dispose), the routes (capture, write, rename, exit, setSession) and the stream binding
  // (onOutput, resize, releaseSize, restoreStream). A short list would let a predecessor
  // satisfy the descriptor and still TypeError on the first keystroke after a swap,
  // which is exactly what this check exists to prevent.
  terminal: [
    "id",
    "seq",
    "ownerUserId",
    "alive",
    "exit",
    "info",
    "rename",
    "setSession",
    "capture",
    "write",
    "resize",
    "releaseSize",
    "restoreStream",
    "onOutput",
    "onExit",
    "kill",
    "dispose",
  ],
  // A held ssh session to a machine, as the successor's transport claims it back
  // (machines/transport/ssh-session.ts): commands, the SOCKS port, and its command stream. Every member the adopter calls, for the same reason as `terminal` — and the
  // group's NAME carries a version, because a member that exists on an old object still runs
  // the old object's code: a behavior change bumps the name, so the old group is disposed
  // here (its sessions closed) and the machines are re-held fresh.
  [SESSION_GROUP]: ["hold", "held", "retarget", "adopt", "run", "session", "close"],
  agent: ["state", "shape", "stopped"],
};

/**
 * How long a swap or a process exit waits for aborted work to actually end (the kernel
 * awaits api.drained() between dispose and the successor's boot). A cap, not a sleep: the
 * drain resolves the moment the last aborted run settles.
 */
const DRAIN_GRACE_MS = 5000;

type CreateCtx = Parameters<Impl<PlatformApi, PlatformCtx>["create"]>[0];
type PlatformResources = CreateCtx["resources"];

/** Resolves required app plugin names from the build-defined list or pinned `app-plugins/` manifest. */
function requiredAppPluginNames(resources: PlatformResources): {
  readonly required: readonly string[];
  readonly installedDir: string | undefined;
} {
  const pinned = resources.claim<AppPluginsRoot | string>(APP_PLUGINS_DIR_RESOURCE_ID);
  const installedDir = typeof pinned === "string" ? pinned : pinned?.dir;
  const required =
    typeof __PENGUIN_REQUIRED_APP_PLUGINS__ !== "undefined"
      ? __PENGUIN_REQUIRED_APP_PLUGINS__
      : typeof pinned === "string"
        ? readAppPluginNames(pinned)
        : (pinned?.required ?? []);
  return { required, installedDir };
}

function sameSpecifiers(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i]);
}

function hasTable(db: DatabaseSync, tableName: string): boolean {
  return (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName) !==
    undefined
  );
}

function tryTreeApi<T>(tree: ModuleTree | null, mod: string, alias: string): T | null {
  if (tree === null) return null;
  try {
    return tree.api<T>(mod, alias);
  } catch {
    return null;
  }
}

function resolveAppPluginsSelection(
  resources: PlatformResources,
  assetsDir: string | null,
): {
  readonly required: readonly string[];
  readonly selectedDir: string | undefined;
  readonly coreOnly: boolean;
  readonly coreSpecifiers: readonly string[] | undefined;
  readonly onboardingPlugins: readonly LoadedPlugin[];
} {
  const pinned = resources.claim<AppPluginsRoot | string>(APP_PLUGINS_DIR_RESOURCE_ID);
  const { required, installedDir } = requiredAppPluginNames(resources);
  const pushedDir =
    assetsDir !== null ? path.join(unpackedAssetsDir(assetsDir), "plugins", APP_PLUGINS_DIR) : null;
  const selectedDir = pushedDir !== null && fs.existsSync(pushedDir) ? pushedDir : installedDir;
  const allowCoreBoot =
    (typeof pinned !== "string" && pinned?.allowCoreBoot === true) ||
    process.env.PENGUIN_ALLOW_CORE_BOOT === "1";
  const selectCoreOnly = typeof pinned !== "string" ? pinned?.coreOnly : undefined;
  const coreSpecifiers =
    typeof pinned !== "string" &&
    pinned?.coreSpecifiers !== undefined &&
    pinned.coreSpecifiers.length > 0
      ? pinned.coreSpecifiers
      : undefined;
  let coreOnly = false;
  if (selectCoreOnly !== undefined) {
    coreOnly = selectCoreOnly();
  } else if (coreSpecifiers !== undefined) {
    coreOnly = true;
  } else if (allowCoreBoot) {
    const presentCount =
      selectedDir !== undefined
        ? required.filter((name) =>
            fs.existsSync(path.join(selectedDir, ...name.split("/"), "package.json")),
          ).length
        : 0;
    coreOnly = presentCount < required.length;
  }
  const onboardingPlugins =
    typeof pinned !== "string" && pinned?.onboardingPlugins !== undefined
      ? pinned.onboardingPlugins
      : [];
  return { required, selectedDir, coreOnly, coreSpecifiers, onboardingPlugins };
}

async function writeLockIfChanged(
  root: string,
  specifiers: readonly string[],
): Promise<readonly string[]> {
  const resolvedEntries = await resolvePluginsLockEntries(root, specifiers);
  const nextLock: PluginsLock = { version: PLUGINS_LOCK_VERSION, plugins: resolvedEntries };
  const current = await readPluginsLock(root);
  if (!samePluginsLock(current, nextLock)) {
    await writePluginsLock(root, nextLock).catch((err) => {
      console.warn(
        `[plugins] could not write ${PLUGINS_LOCK_FILE}: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }
  return resolvedEntries.map((p) => p.name);
}

/**
 * Reconciles preinstalled/system-app listings and `<root>/plugins.lock` once a full `PlatformModule`
 * tree is live (so `web.db` is never touched before `bootModules`, and `CorePlatformModule` stays
 * untouched until promotion). Returns the desired optional plugin specifiers (excluding required
 * app plugins), or null for a bare kernel or `CorePlatformModule`.
 */
async function reconcilePluginsLock(
  resources: PlatformResources,
  tree: ModuleTree | null,
): Promise<readonly string[] | null> {
  const claim = claimHmrCapabilities(resources);
  if (claim.kind !== "claimed") return null;
  const { caps } = claim;
  const { required, coreOnly } = resolveAppPluginsSelection(resources, caps.hmr.assetsDir());
  if (coreOnly || !hasTable(caps.db, "machines")) return null;
  let ledger: PluginModuleRequests | null = null;
  let preinstalls: PluginModulePreinstalls | null = null;
  if (tree !== null) {
    ledger = tryTreeApi<PluginModuleRequests>(
      tree,
      "PluginModuleRequestsRepo",
      "PluginModuleRequests",
    );
    preinstalls = tryTreeApi<PluginModulePreinstalls>(
      tree,
      "PluginModulePreinstallsRepo",
      "PluginModulePreinstalls",
    );
    if (ledger === null || preinstalls === null) return null;
  }
  const requiredSet = new Set(required);
  const machineId = new MachinesRepo(caps.db).ownId();
  const bases = pluginBases(caps.config.root, caps.hmr.assetsDir());
  if (ledger !== null && preinstalls !== null) {
    await refreshStagedBuiltins(caps.config.root, bases);
    const now = () => new Date().toISOString();
    const log = (line: string) => console.log(line);
    await listPreinstalledOnce({
      preinstalls,
      ledger,
      root: caps.config.root,
      bases,
      machineId,
      now,
      log,
    });
    await relistSystemAppModules({ ledger, root: caps.config.root, bases, machineId, now, log });
  }
  const desired = (await readPluginClosure(caps.config.root, machineId)).filter(
    (name) => !requiredSet.has(name),
  );
  await installActiveBuiltins(caps.config.root, desired, bases);
  const written = await writeLockIfChanged(caps.config.root, [...required, ...desired]);
  return written.filter((name) => !requiredSet.has(name));
}

function attemptedOptionalSpecifiers(resources: PlatformResources): string[] {
  const host = pluginHostFrom(resources);
  const injected = resources.claim<PluginHost | null>(HMR_TEST_PLUGINS_RESOURCE_ID);
  const injectedKeys = new Set(
    injected != null && typeof injected.entries === "function" ? injected.entries().keys() : [],
  );
  return [...new Set([...host.entries().keys(), ...host.skipped().keys()])].filter(
    (name) => !injectedKeys.has(name),
  );
}

/**
 * The App proper: one module tree over the runtime's capabilities. Booted as the INNER
 * instance of `platformImpl` below, and booted again — by the kernel's own upgrade — when a
 * plugin change asks the App to re-assemble.
 */
async function createInner(
  ctx: CreateCtx,
  context: PlatformCtx,
  reassemble: (change?: ReassemblyChange) => Promise<boolean>,
  /** The slip of the push this boot belongs to (push-plugins.ts); null for every other boot. */
  push: PushSlip | null = null,
  /** Pinned host-shared generation for this platform instance. */
  hostSharedGen?: number,
  /** True when the caller already wraps this boot in a prefix transaction. */
  managedPrefixTx = false,
): Promise<PlatformApi> {
  // The claim comes FIRST, before a single registry read is acted on, and "refused" is a
  // throw — what each outcome means and why lives on HmrClaim (capabilities.ts).
  // The check sits HERE, in the bundle, because the runtime that needs it is by
  // definition too old to receive it; failing this early costs nothing — doUpgradeAll
  // rolls the whole upgrade back, and a hot upgrade cannot land what a fresh start
  // would refuse (bootAppDeps treats a business-less platform as fatal too).
  const claim = claimHmrCapabilities(ctx.resources);
  if (claim.kind === "refused") {
    throw new Error(
      `this runtime publishes no business capabilities this platform can claim ` +
        `(${claim.reason}) — upgrade the Desktop app or server installation; a push replaces the ` +
        `platform, never the runtime`,
    );
  }
  const caps = claim.kind === "claimed" ? claim.caps : null;
  // The data root's layout, for the same reason as the tables: this platform reads Projects under
  // `<root>/projects/`, and a runtime from before that layout never moved them there. Before the
  // plugin loader and every node, which read the Projects; a root already migrated (the runtime
  // ran it at start) costs one listing. A migration that stops fails this boot: a push is then
  // refused with its sentence and the previous platform keeps serving.
  if (caps !== null) {
    try {
      await migrateDataRoot(caps.config.root, caps.db, (line) => console.log(line));
    } catch (err) {
      // Here the folder Windows would not move is most often held by what a hot update keeps
      // running — the terminals and the commands agents started, working inside a Workspace —
      // and the person reading this needs to hear that a restart ends them.
      if (err instanceof LayoutMigrationError && err.code === "folder_in_use") {
        throw new LayoutMigrationError(
          err.code,
          `${err.message} The server keeps its current version; restarting it ends its ` +
            `terminals and commands.`,
        );
      }
      throw err;
    }
  }
  // Resource-interface reconciliation, BEFORE anything is adopted: integrate the groups
  // the predecessor declared at the version this build also declares, hard-stop the
  // rest — a version bump or a dropped group means this create() does not speak the
  // contract behind those handles, and adopting them anyway is how a swap turns into a
  // TypeError. A predecessor from before the declaration existed reads as `{}`:
  // nothing provable, nothing disposed on its behalf (pre-declaration behavior).
  const inherited = ctx.resources.claim<Interfaces>(RESOURCE_IFACES_RESOURCE_ID);
  const inheritable = inherited !== undefined && inherited.family === DECLARED_RESOURCES.family;
  // DECIDE ONLY. Disposing a group kills live ptys and child processes, and nothing
  // brings them back — so the decision is computed here and ACTED ON at the bottom,
  // once this App is fully built. Everything between can still throw (a module's
  // create, a workbench factory), and a boot that fails there is recovered by re-booting
  // the previous bundle; that recovery is only honest if the resources it re-adopts are
  // still alive.
  const doomedGroups = Object.entries(inherited ?? {})
    .filter(([group]) => group !== "family")
    .filter(([group, offered]) => {
      // Wrong family, wrong version, or a group this build no longer declares: this
      // create() cannot speak the contract behind those handles.
      const need = DECLARED_RESOURCES[group];
      const offers =
        Array.isArray(need) && Array.isArray(offered) && need.every((m) => offered.includes(m));
      return !inheritable || !offers;
    })
    .map(([group]) => group);
  // The Agent state is judged a second time, by structure: the envelope matching says the
  // two builds agree on HOW a state is handed over, the closed shape says they agree on
  // what a state IS — every field of it, and every interface behind those, the loaded
  // Session objects' included. Equal means this build's logic can work on the predecessor's
  // state as it stands; anything else dooms the group like a version bump would.
  const handed = ctx.resources.claim<HandedAgentState>(AGENT_STATE_RESOURCE_ID);
  const agentStateShape = closedShape(ifaceTable as unknown as IfaceTable, AGENT_STATE_IFACE);
  if (
    handed !== undefined &&
    !doomedGroups.includes("agent") &&
    (agentStateShape === null || handed.shape !== agentStateShape)
  ) {
    doomedGroups.push("agent");
  }
  // The delivered machine sessions, by structure too: the leaving build registered the
  // closed shape of MachineSession beside them; equal means the objects answer the calls
  // this build's transport makes, as this build types them. Anything else dooms the group —
  // the sessions are closed at the commit and every machine is re-held with objects of this
  // build. (A behavior change behind an unchanged shape is the group NAME's version to catch.)
  const handedSessionShape = ctx.resources.claim<string | null>(SESSION_SHAPE_ID);
  const sessionShape = closedShape(ifaceTable as unknown as IfaceTable, MACHINE_SESSION_IFACE);
  if (
    inherited?.[SESSION_GROUP] !== undefined &&
    !doomedGroups.includes(SESSION_GROUP) &&
    (sessionShape === null || handedSessionShape !== sessionShape)
  ) {
    doomedGroups.push(SESSION_GROUP);
  }
  const adoptable = (group: string) => !doomedGroups.includes(group);
  const takenOver = handed !== undefined && adoptable("agent");

  // The skill/hook plugin LIBRARY is the one this build was made with, when the push carried
  // it: a machine installed before a plugin existed otherwise never offers it, and a feature
  // that seeds an Agent with it (company mode's CEO, `agent-company`) fails on every attempt.
  // Otherwise it is the one the server package was installed with: its own dependencies name
  // the plugin packages (core no longer does), so it names itself the library's host.
  if (caps !== null) usePushedPluginLibrary(pushedLibraryDir(caps.hmr.assetsDir()));
  useLibraryHost(serverPackageDir());
  // And it lists what an admin installed on this server: the packages of Skills, hooks or MCP
  // servers in the data root's plugin prefix, beside the ones the build ships.
  if (caps !== null) {
    if (!managedPrefixTx) {
      // An install the previous process was in the middle of left the prefix half-changed: it is
      // put back from its snapshot before anything reads the prefix (05 「中途取消」 重启后清理).
      for (const { run, report } of await recoverInterruptedInstalls(caps.config.root)) {
        const undone = report === null ? [] : [...report.removed, ...report.restored];
        console.log(
          `[plugins] an interrupted install (${run}) was rolled back${undone.length > 0 ? `: ${undone.join(", ")}` : ""}`,
        );
      }
    }
    useInstalledPluginPrefix(pluginsPrefix(caps.config.root));
  }

  const runBoot = async (localPrefixTx: InstallTransaction | null): Promise<PlatformApi> => {
    try {
      // Required platform library plugins and optional active plugins share ONE loading pipeline,
      // ONE `<root>/plugins/node_modules/` prefix, ONE `PluginHost`, and ONE cross-generation reuse
      // map — differing by policy only (required plugins fail closed, forbid `replaces`, overwrite
      // user copies, and stay out of the optional Plugins UI).
      let coreOnly = false;
      let toLoad: readonly string[] = [];
      let onboardingPlugins: readonly LoadedPlugin[] = [];
      let pendingInitialProject: Awaited<ReturnType<typeof readPendingInitialProject>> = null;
      let requestedSpecifiers: string[] = [];
      if (caps !== null) {
        const assetsDir = caps.hmr.assetsDir();
        const selection = resolveAppPluginsSelection(ctx.resources, assetsDir);
        const requiredAppPlugins = selection.required;
        coreOnly = selection.coreOnly;
        onboardingPlugins = selection.onboardingPlugins;
        if (requiredAppPlugins.length === 0) {
          throw new Error("App plugin manifest declares no required plugins");
        }
        const appBases: PluginBase[] =
          selection.selectedDir !== undefined
            ? [
                {
                  file: path.join(selection.selectedDir, "package.json"),
                  builtin: true,
                  flat: true,
                },
              ]
            : [];
        toLoad = coreOnly
          ? (selection.coreSpecifiers ?? ["@prismshadow/penguin-library-db"])
          : requiredAppPlugins;
        // Validate every active app plugin from the trusted source BEFORE touching `<root>/plugins/`.
        const resolvedAppSources = toLoad.map((name) => {
          const found = resolvePluginPackage(name, appBases);
          if (found === null) {
            throw new Error(
              `App plugin failed to load: '${name}': cannot resolve from ${APP_PLUGINS_DIR}`,
            );
          }
          return { name, dir: found.dir };
        });
        const installResults = await Promise.allSettled(
          resolvedAppSources.map(({ name, dir }) =>
            installBuiltinPackage(caps.config.root, name, dir, {
              overwriteUser: true,
              lockHeld: true,
            }),
          ),
        );
        const failedInstall = installResults.find((r) => r.status === "rejected");
        if (failedInstall !== undefined) throw failedInstall.reason;

        // When Core seeded the built-in admin and wrote pending-initial-project.json (before
        // ProjectsModule existed), include eligible preinstalled and system-app built-in modules in
        // requestedSpecifiers up front so provisionInitialProject() below can list them directly
        // instead of re-entering reassemble() while this boot holds `op`.
        pendingInitialProject = !coreOnly
          ? await readPendingInitialProject(caps.config.root)
          : null;
        let initialPreinstalls: string[] = [];
        if (pendingInitialProject !== null) {
          const hasProject =
            hasTable(caps.db, "projects") &&
            caps.db.prepare("SELECT 1 FROM projects LIMIT 1").get() !== undefined;
          if (!hasProject) {
            const declined = new Set<string>();
            if (hasTable(caps.db, "plugin_module_requests")) {
              const rows = caps.db
                .prepare("SELECT package FROM plugin_module_requests WHERE decision = 'declined'")
                .all() as Array<{ package: string }>;
              for (const row of rows) declined.add(row.package);
            }
            const bases = pluginBases(caps.config.root, assetsDir);
            const preinstalled = (await preinstalledModules(bases, false))
              .map((m) => m.package)
              .filter((pkg) => !declined.has(pkg));
            const systemApps = (await systemAppModules(bases)).map((m) => m.package);
            initialPreinstalls = [...new Set([...preinstalled, ...systemApps])];
          }
        }

        // Boot-time optional plugin resolution mechanically reads `<root>/plugins.lock` (TOML)
        // without querying `web.db`, installs only active built-ins into `<root>/plugins/`, and
        // loads both required and optional plugins strictly from `<root>/plugins/node_modules/`.
        const lock = await readPluginsLock(caps.config.root, (line) => console.warn(line));
        const requiredSet = new Set(requiredAppPlugins);
        const baseRequested =
          lock !== null
            ? lock.plugins.map((p) => p.name).filter((name) => !requiredSet.has(name))
            : (await readPluginClosure(caps.config.root, null)).filter(
                (name) => !requiredSet.has(name),
              );
        requestedSpecifiers =
          initialPreinstalls.length > 0
            ? [...new Set([...baseRequested, ...initialPreinstalls])].sort()
            : baseRequested;
        await installActiveBuiltins(
          caps.config.root,
          requestedSpecifiers,
          pluginBases(caps.config.root, assetsDir),
          { lockHeld: true },
        );
      }
      const plugins =
        caps === null
          ? pluginHostFrom(ctx.resources)
          : await loadRootPluginHost(
              ctx.resources,
              caps.config.root,
              requestedSpecifiers,
              caps.hmr.assetsDir(),
              { required: toLoad, hostSharedGen },
            );
      if (coreOnly && onboardingPlugins.length > 0) {
        for (const entry of onboardingPlugins) {
          plugins.use(entry.required === true ? entry : { ...entry, required: true });
        }
      }
      // Plus whatever a test stood up in process, which no closure could name (see the id).
      const injected = ctx.resources.claim<PluginHost | null>(HMR_TEST_PLUGINS_RESOURCE_ID);
      if (injected != null && typeof injected.entries === "function") {
        for (const entry of injected.entries().values()) plugins.use(entry);
      }

      // Installed plugins this platform cannot satisfy are left out of this generation
      // (plugin/unsatisfied.ts); the host keeps them for the next one. Whether to boot that way
      // is asked of a person only where one is waiting: a push whose pusher has not accepted it
      // is refused with the list written back for them (push-plugins.ts); every other boot — a
      // cold start, a re-assembly, a restore — goes ahead, since refusing would keep the server
      // down with nobody to answer.

      // During `coreOnly` bootstrap, all loaded plugins (including `coreSpecifiers` and
      // `onboardingPlugins`) enter `bootWithoutUnsatisfied` so modules whose manifest `requires`
      // fit `CorePlatformModule` boot automatically without hardcoding package names, while
      // full-platform modules wait for `reassemble()`.
      const loaded = coreOnly
        ? [...plugins.allEntries().values()]
        : [...plugins.entries().values()];
      const bootKept = async (boot: (kept: PluginSelection) => Promise<ModuleTree>) => {
        try {
          return await bootWithoutUnsatisfied(
            loaded,
            boot,
            push !== null && !push.leaveOut ? "refuse" : "leave-out",
          );
        } catch (err) {
          if (push !== null && err instanceof UnsatisfiedPluginsError) {
            push.refused = true;
            push.unsatisfied = err.plugins;
          }
          throw err;
        }
      };
      let unsatisfied: UnsatisfiedPlugin[];
      let tree: ModuleTree;
      let business: ModuleTree | null = null;
      let terminals: TerminalManager;
      let manager: SessionManager | null = null;
      if (caps === null) {
        // A declared bare kernel: terminals only, no business surface. The module tree is
        // reduced to what needs no runtime capability — the sandbox floor and the backends
        // registered into it — so confinement settings still park and restore.
        console.warn("[platform] bare kernel: terminals only, no business surface");
        terminals = new TerminalManager(ctx.resources, { assets: () => null });
        terminals.adopt(adoptable("TerminalModule") ? (context.terminals ?? []) : []);
        ({ tree, unsatisfied } = await bootKept((kept) =>
          bootModules(bareTree(kept.modules, kept.replacements), {
            ifaces: plugins.ifaces(ifaceTable as unknown as IfaceTable),
            resources: ctx.resources,
            parked: parkedModules(context),
          }),
        ));
        ctx.effect(() => {
          tree.dispose();
          terminals.quiesce();
        });
      } else {
        // THE MODULE TREE (see ../platform.ts): every business service, every route
        // group and the terminal manager are modules wired by their manifests — checked as
        // data before any create() runs, created in dependency order. Sandbox backends the
        // plugin host registered enter the same tree as one contributing module.
        // COMPAT(0.3.0): pre-boot 0.2.x DB compatibility (see ./compat.ts).
        runPreBootDbCompat(caps.db);
        const isSwap = inherited !== undefined;
        ({ tree, unsatisfied } = await bootKept((kept) =>
          bootModules(
            platformDef(
              caps,
              adoptable,
              coreOnly
                ? applyModuleReplacements(kept.modules, kept.replacements)
                : [
                    ...applyModuleReplacements(plugins.requiredModules(), kept.replacements),
                    ...kept.modules,
                  ],
              kept.replacements,
              reassemble,
              // The predecessor's state boots in place of a fresh AgentState node: this App's
              // SessionManager is built over it, running Tasks and all.
              takenOver ? new Map([[AgentStateStore, handed.state]]) : new Map(),
              coreOnly,
            ),
            {
              ifaces: plugins.ifaces(ifaceTable as unknown as IfaceTable),
              resources: ctx.resources,
              parked: parkedModules(context),
            },
          ),
        ));
        // Register tree teardown immediately after `bootModules` succeeds so a failure in
        // `migrate()` or any subsequent boot step disposes timers/schedulers cleanly instead of
        // leaking a live tree on cold-boot close or HMR rollback. Held machine sessions are
        // DELIVERED, not suspended, and `manager?.detach()` leaves adopted runs untouched.
        let coreTerminals: TerminalManager | null = null;
        ctx.effect(() => {
          manager?.detach();
          tree.dispose();
          coreTerminals?.quiesce();
        });
        business = tree;
        if (coreOnly) {
          coreTerminals = new TerminalManager(ctx.resources, { assets: () => null });
          terminals = coreTerminals;
        } else {
          terminals = tree.api<TerminalManager>("TerminalModule", "terminals");
          manager = tree.api<SessionManager>("SessionRuntimeModule", "Sessions");
        }
        // COMPAT(0.3.0): post-boot 0.2.x DB compatibility (see ./compat.ts).
        const { deferred } = runPostBootDbCompat(caps.db, { swapPath: isSwap });
        if (deferred.length > 0) {
          console.log(`[platform] left for the runtime's next restart: ${deferred.join(", ")}`);
        }
      }
      // THE APP-WIDE STARTUP, once the whole tree is up: every domain and every dynamic plugin
      // module contributed its callbacks to `AppInitializersModule.init` / `ready`; the boot runs
      // them here — after the plugins mounted, so a plugin's initializers are included, and a late
      // plugin that fails the boot does so before any initializer has started anything.
      // A failing pass is logged and left to its own callback; the boot itself is done.
      // Publish this generation's plugin host before fulfilling Core's deferred initial Project and
      // running appInitializers (restoring previousPlugins on throw) so preinstall() sees loaded
      // optional modules without re-entering reassemble() while this boot holds `op`.
      if (typeof plugins.setUnsatisfied === "function") {
        plugins.setUnsatisfied([...unsatisfied]);
      }
      const previousPlugins = ctx.resources.claim<PluginHost>(PLUGINS_RESOURCE_ID);
      ctx.resources.register(PLUGINS_RESOURCE_ID, plugins);
      const appInitializers: AppInitializers | null =
        business === null
          ? null
          : tree.api<AppInitializers>("AppInitializersModule", "appInitializers");
      try {
        if (caps !== null && pendingInitialProject !== null && business !== null) {
          const users = business.api<Users>("IdentityModule", "Users");
          const admin = users.findById(pendingInitialProject.userId);
          if (
            admin === null ||
            !admin.isAdmin ||
            admin.createdAt !== pendingInitialProject.createdAt
          ) {
            throw new Error(
              `Pending initial Project marker does not match seeded admin '${pendingInitialProject.userId}'`,
            );
          }
          const hasDefaultProject =
            caps.db.prepare("SELECT 1 FROM projects WHERE project_id = 'default_project'").get() !==
            undefined;
          if (!hasDefaultProject) {
            const projectService = business.api<ProjectLifecycle>(
              "ProjectsModule",
              "ProjectLifecycle",
            );
            await projectService.provisionInitialProject(admin, true);
          }
        }
        await appInitializers?.run();
        if (caps !== null && pendingInitialProject !== null) {
          await clearPendingInitialProject(caps.config.root);
        }
      } catch (err) {
        ctx.resources.register(PLUGINS_RESOURCE_ID, previousPlugins ?? new PluginHost());
        throw err;
      }
      // Said in the three places someone looks: the log, the error record an admin sees in every
      // Project's Cost Center (a bare kernel has none), and — through the host — the plugin's own
      // row on the installed-plugins page. One record per plugin: the code carries the specifier,
      // or the recorder's short-window dedup would keep only the first of a boot.
      for (const { specifier, disabled, reason } of unsatisfied) {
        const what = disabled
          ? `left out of this generation: ${reason}`
          : `runs without the contributions this platform has no slot for: ${reason}`;
        if (disabled) console.error(`[platform] plugin '${specifier}' ${what}`);
        else console.log(`[platform] plugin '${specifier}' ${what}`);
      }
      const errors = tryTreeApi<Errors>(business, "ObservabilityModule", "Errors");
      for (const { specifier, disabled, reason } of unsatisfied) {
        errors?.record({
          source: "plugin",
          code: `unsatisfied:${specifier}`,
          kind: "unexpected",
          err: disabled
            ? `Disabled on this build: ${reason}`
            : `Runs without part of itself on this build: ${reason}`,
        });
      }
      // Ordinary code over this App's own auth: the same object the business routes
      // authenticate with. A bare kernel has none — terminals stay fail-closed.
      const auth = tryTreeApi<Auth>(business, "IdentityModule", "Auth");
      const identity = identityFrom(auth);
      // A pty on a machine, served through this server's own stream (machines/terminal-relay.ts).
      // A bare kernel reaches no machines and serves only its own ptys.
      const remote = tryTreeApi<RemoteTerminals>(business, "TerminalRelay", "TerminalRelay");
      // The runtime's one mid-request need of the CURRENT App is a hook installed over a
      // claimed capability — overwrite-only across swaps, so a dead generation's hook is
      // replaced and never removed: "is this session busy" for the channel sweep.
      if (caps !== null && manager !== null) {
        caps.channels.setActivityProbe((key) => manager.statusOf(key) !== "idle");
      }
      // PARK — the App's resource inventory, split by fate:
      //
      // DELIVERED (survives the swap; the successor adopts it at load):
      //   - pty sessions        registry `terminal:*` + the terminal module's parked ids
      //   - machine sessions    held ssh children claimed by the successor through the registry
      //   - runtime singletons  db / auth-state / channels / config / proxy / desktop —
      //                         runtime-owned, re-claimed by every App
      //   - the Agent state     registry `agent:state` (PRFC-0015): running Tasks, pending
      //                         approvals, queued follow-ups, loaded Sessions and their
      //                         environments, all left as they are. A successor whose
      //                         AgentState has the same closed shape boots over it; any other
      //                         disposes the group, which stops the runs with THIS App's logic,
      //                         and starts the parked ones again with its own
      // SUSPENDED (stopped here; the successor rebuilds it fresh at load):
      //   - scheduler, messaging bridge   their modules dispose; successors start from the record
      //   - reap timers         the terminal module's effect quiesces them
      // DETACHED (the object survives, this App's grip on it does not):
      //   - pty exit listeners  unsubscribed, so a dead generation never releases a
      //                         registry id the successor owns
      // Known exceptions, accepted with reasons: an in-flight self-update child (rare,
      // bounded by its own 10-minute cap, and a successful update restarts the process
      // anyway); an in-flight machines install (same shape — its ssh children run to their
      // own timeouts, the far side's installer stages-and-swaps or rolls back on its own,
      // and the progress log is simply lost, which re-running recovers); and SSE subscriber
      // closures (they serve the old generation's stream until the client reloads on
      // web_updated — the channel hub itself is runtime-owned).
      // A module with state of its own (sandbox settings, workbench refs, ssh tunnels, an
      // in-flight job) belongs in the right list here — the list is the contract, not a
      // description of today's modules.
      // The tree's dispose runs every module's effects in reverse creation order. It leaves
      // no asynchronous tail any more — the one it had was waiting for aborted runs to end, and
      // a swap aborts none — so api.drained(), which the KERNEL awaits between dispose and the
      // successor's boot (kernel/upgrade.ts), has nothing to report.

      // COMMIT: from here the App is built and nothing below throws, so the irreversible
      // half of the resource reconciliation runs — the groups this build cannot speak for
      // are disposed, and the declaration is overwritten (never released — see the ID's
      // doc) so the NEXT App reads this build's.
      for (const group of doomedGroups) ctx.resources.disposeGroup?.(group);
      ctx.resources.register(RESOURCE_IFACES_RESOURCE_ID, DECLARED_RESOURCES);
      // What THIS build's machine sessions look like, for the next build to compare against —
      // in the sessions' own group, so it is disposed with them. The sessions themselves are
      // registered by the transport as each is held.
      ctx.resources.register(SESSION_SHAPE_ID, sessionShape);
      // The Agent state changes hands here and not a line earlier, for the reason the plugin
      // host below does: a create() that threw leaves the previous App's entry, and the runs
      // behind it, exactly as they were. The disposer is THIS App's way of stopping — it runs
      // when a successor cannot take the state over, and at process exit.
      if (business !== null && manager !== null) {
        const envelope: HandedAgentState = {
          state: business.api<object>("SessionRuntimeModule", "AgentState"),
          shape: agentStateShape,
        };
        ctx.resources.register(AGENT_STATE_RESOURCE_ID, envelope, () => {
          envelope.stopped = manager.shutdown(DRAIN_GRACE_MS);
        });
        // A predecessor's state this build could not take over: the group's disposal above
        // stopped its runs with the predecessor's own logic; what was running is started again
        // with this one's, from the Trace, once those runs have ended.
        if (handed !== undefined && !takenOver) {
          const running = parkedSelf(parkedModules(context), "SessionsModule")?.running;
          void resumeStopped(manager, handed, Array.isArray(running) ? running : []);
        }
      }
      // The imported plugin objects and push outcome, handed to whoever boots next — parked state,
      // registered above before startup hooks ran (and restored on throw).
      if (push !== null) push.unsatisfied = [...unsatisfied];
      // Align the runtime proxy dispatcher with persisted Settings only after COMMIT (so a failed
      // activation never mutates proxy state, pre-Settings CorePlatformModule stays on ambient env,
      // and the first committed post-Onboarding generation applies persisted settings once).
      const settings = tryTreeApi<Settings>(business, "SettingsModule", "Settings");
      if (caps !== null && settings !== null) {
        caps.proxyControl({
          proxyForApp: settings.getProxyForApp(),
          proxyUrl: settings.getProxyUrl(),
        });
      }
      // Hot-update $PENGUIN_HOME/docs for the active plugin set of this generation (non-blocking).
      const docsSync = tryTreeApi<DocsSync>(business, "DocsModule", "docsSync");
      if (docsSync !== null) {
        void docsSync.sync().catch((err) => {
          console.warn(`[docs] sync failed: ${err instanceof Error ? err.message : String(err)}`);
        });
      }

      const httpApi = business?.api<{
        fetch(request: Request): Promise<Response>;
        fetchAs(userId: string, request: Request): Promise<Response>;
      }>("HttpModule", "http");
      const http =
        httpApi !== undefined ? seamHttp(httpApi) : seamHttp(bareApp(terminals, identity));
      const logNode = business?.api<Log>("RuntimeModule", "Log") ?? null;

      await localPrefixTx?.commit();
      return {
        log: (line) => (logNode !== null ? logNode.line(line) : console.log(line)),
        park: () => {
          const modules = tree.park();
          // The top-level fields are written for every platform that reads them: a bare
          // kernel's own ptys, and the two parking modules' state in the form the first
          // platforms parked it — so a rollback to any of them keeps terminals and confinement.
          const terminalIds =
            business === null || coreOnly
              ? terminals.handleIds()
              : (parkedSelf(modules, "TerminalModule")?.terminals as string[] | undefined);
          const sandbox = parkedSelf(modules, "SandboxModule")?.settings;
          return {
            motd: context.motd,
            modules,
            ...(terminalIds !== undefined ? { terminals: terminalIds } : {}),
            ...(sandbox !== undefined ? { sandbox } : {}),
          };
        },
        info: () => ({
          impl: "packaged",
          ifaceVersion: PlatformIface.version,
          motd: context.motd,
          terminals: terminals.handleIds().length,
        }),
        http,
        terminals: () => terminals,
        attachStream: (ws, ref, url, log) => {
          // The runtime handed the socket over with the reference it authenticated. Three things
          // it can be: the API socket (served as the user its cookie named at the handshake), a
          // reference to a machine's pty (the relay takes it), or a local pty. The API socket is
          // the shell's (platformImpl below): it outlives this App, so its calls must resolve the
          // App of the moment, which only the shell knows.
          if (isApiSocketRef(ref)) return ws.close(1013, "served by the platform shell");
          if (remote?.attach(ws, ref, url, log) === true) return;
          bindTerminalStream(ws, ref, url, log);
        },
        business: () => business,
        // Process exit wants the manager's graceful ≤5s drain, which a synchronous dispose
        // effect cannot await — exposed for index.ts's shutdown to call before disposing.
        shutdown: async () => {
          if (manager !== null) await manager.shutdown(DRAIN_GRACE_MS);
        },
        drained: () => undefined,
      };
    } catch (err) {
      if (localPrefixTx !== null) {
        await localPrefixTx
          .rollback()
          .catch((rollbackErr) =>
            console.warn(
              `[plugins] prefix rollback failed after boot error: ${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}`,
            ),
          );
      }
      throw err;
    }
  };
  if (caps !== null && !managedPrefixTx) {
    return withPrefixLock(pluginsPrefix(caps.config.root), async () => {
      const localPrefixTx = await beginInstallTransaction(caps.config.root, `boot-${randomUUID()}`);
      return runBoot(localPrefixTx);
    });
  }
  return runBoot(null);
}

/** Starts the Sessions a swap had to stop again — after the stop has settled, one by one, a failure logged and passed over. */
async function resumeStopped(
  manager: SessionManager,
  handed: HandedAgentState,
  running: readonly Json[],
): Promise<void> {
  await handed.stopped;
  for (const sessionId of running) {
    if (typeof sessionId !== "string") continue;
    try {
      await manager.startTask(sessionId, [userText(RESUME_AFTER_UPDATE, "server")]);
    } catch (err) {
      console.error(
        `[platform] could not resume ${sessionId} after the update: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

/**
 * What the runtime boots: a shell around the inner App, so the App can re-assemble itself
 * while the runtime keeps holding the same instance.
 *
 * A plugin change is configuration, and configuration changes while the process runs; the
 * tree has to be built again for it to take. That rebuild is the platform's own business —
 * policy, shipped by push, working on every runtime — so it happens here, above the seam,
 * with the kernel's `upgrade` over the inner instance: same impl, same iface, same parked
 * document, the swap a hot push performs but without a new bundle. A boot that fails is
 * recovered onto the previous document, as a failed push is, and reported as false.
 *
 * Every member of the outer API forwards to the inner App of the moment. Re-assemblies are
 * serialized on `op`; a runtime-driven dispose (a push landing) disposes the inner App at
 * once, as the App's own dispose always did, unless a re-assembly is mid-swap — then the
 * dispose waits for it through `drained`, which the kernel awaits before booting the
 * successor. One window stays open by design: `park()` cannot wait, so a push
 * that parks exactly while a re-assembly is mid-swap parks the tree being replaced.
 */
export const platformImpl = {
  async create(
    ctx,
    context,
    _children,
    onReady?: (reload: (change?: ReassemblyChange) => Promise<boolean>) => void,
  ): Promise<PlatformApi> {
    // A pushed platform has its own copy of the plugin library and host-shared runtime base.
    ensurePluginPlatformPorts();
    const hostSharedGen = registerPlatformHostSharedModules();
    // Taken HERE, once: this create() is what a push boots, and only its initial boot (plus a
    // single plugin-lock reconciliation pass if the lockfile was missing or a build added a
    // preinstalled/system-app module) belongs to the push. Later re-assemblies have no push slip.
    let push = takePushSlip(ctx.resources);
    let managedPrefixTx = true;
    const innerImpl: Impl<PlatformApi, PlatformCtx> = {
      create: (innerCtx, innerContext) =>
        createInner(innerCtx, innerContext, reassemble, push, hostSharedGen, managedPrefixTx),
    };
    let inner: Instance<PlatformApi>;
    let op: Promise<unknown> = Promise.resolve();
    /**
     * Tells every signed-in tab to re-read GET /api/contributions: a re-assembly changes which
     * plugin modules run, and the web draws a plugin's web half by that list. Sent once the new
     * App is the one answering, so the re-read sees it.
     */
    const announceContributions = (): void => {
      const changed: ServerEvent = { type: "contributions_changed" };
      ctx.resources
        .claim<ChannelHub | undefined>(HMR_CHANNELS_RESOURCE_ID)
        ?.broadcast("user:", changed, "server_event");
    };
    let closed = false;
    /** True while a re-assembly holds the inner instance mid-swap. */
    let swapping = false;
    async function reassemble(change?: ReassemblyChange): Promise<boolean> {
      const run = op.then(async () => {
        if (closed) return false;
        // The change is written HERE, in the queue: two edits of one Project's file never
        // interleave, and each re-assembly reads exactly what was written for it.
        await change?.write();
        const preReconciled = await reconcilePluginsLock(ctx.resources, inner.api.business());
        swapping = true;
        try {
          const result = await upgrade({
            current: inner,
            impl: innerImpl,
            iface: PlatformIface,
            resources: ctx.resources,
          });
          if (result.status === "ok") {
            inner = result.instance;
            if (preReconciled === null) {
              const desired = await reconcilePluginsLock(ctx.resources, inner.api.business());
              if (
                desired !== null &&
                !sameSpecifiers(attemptedOptionalSpecifiers(ctx.resources), desired)
              ) {
                const settled = await upgrade({
                  current: inner,
                  impl: innerImpl,
                  iface: PlatformIface,
                  resources: ctx.resources,
                });
                if (settled.status === "ok") inner = settled.instance;
              }
            } else {
              // Refresh lock metadata if `upgrade()` staged updated required app-plugin bytes.
              await reconcilePluginsLock(ctx.resources, null);
            }
            announceContributions();
            return true;
          }
          if (result.status === "blocked") {
            await change?.undo();
          }
          if (result.status === "failed") {
            // The kernel has disposed the previous tree; the restore boot reads the
            // configuration again, so the change is undone first — with it in place, a
            // plugin that broke the boot once would break the restore too and leave the
            // process forwarding to a disposed tree.
            const reason =
              result.error instanceof Error ? result.error.message : String(result.error);
            await change?.undo();
            await reconcilePluginsLock(ctx.resources, null);
            inner = await boot(innerImpl, PlatformIface, result.doc, ctx.resources);
            console.warn(
              `[platform] the App failed to boot after a plugin change; the change was undone and the previous App restored: ${reason}`,
            );
          }
          return false;
        } finally {
          swapping = false;
        }
      });
      op = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    }
    // The kernel hands create() its node's own document; the inner boot wants the tree's,
    // which for this platform (no kernel children — the module tree parks inside `modules`)
    // is that document wrapped once.
    // The predecessor shell's open sockets, read BEFORE the boot below overwrites the entry.
    const previousSockets = ctx.resources.claim<{ close(): void }>(API_SOCKETS_RESOURCE_ID);
    const initialClaim = claimHmrCapabilities(ctx.resources);
    const bootRoot = initialClaim.kind === "claimed" ? initialClaim.caps.config.root : null;
    const runInitialBoot = async (bootPrefixTx: InstallTransaction | null): Promise<void> => {
      const lockFile = bootRoot !== null ? path.join(bootRoot, PLUGINS_LOCK_FILE) : null;
      const previousLock =
        lockFile !== null && fs.existsSync(lockFile) ? fs.readFileSync(lockFile) : null;
      let bootInner: Instance<PlatformApi> | null = null;
      try {
        bootInner = await boot(
          innerImpl,
          PlatformIface,
          initialDoc(PlatformIface, context),
          ctx.resources,
        );
        inner = bootInner;
        const desired = await reconcilePluginsLock(ctx.resources, inner.api.business());
        if (
          desired !== null &&
          !sameSpecifiers(attemptedOptionalSpecifiers(ctx.resources), desired)
        ) {
          const settled = await upgrade({
            current: inner,
            impl: innerImpl,
            iface: PlatformIface,
            resources: ctx.resources,
          });
          if (settled.status === "ok") {
            bootInner = settled.instance;
            inner = settled.instance;
          } else if (settled.status === "failed") {
            bootInner = null;
            throw settled.error;
          }
        }
        await bootPrefixTx?.commit();
      } catch (err) {
        bootInner?.dispose();
        if (bootPrefixTx !== null) {
          await bootPrefixTx
            .rollback()
            .catch((rollbackErr) =>
              console.warn(
                `[plugins] prefix rollback failed after platform boot error: ${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}`,
              ),
            );
        }
        if (lockFile !== null) {
          try {
            if (previousLock !== null) fs.writeFileSync(lockFile, previousLock);
            else if (fs.existsSync(lockFile)) fs.rmSync(lockFile, { force: true });
          } catch (lockErr) {
            console.warn(
              `[plugins] plugins.lock rollback failed after platform boot error: ${lockErr instanceof Error ? lockErr.message : String(lockErr)}`,
            );
          }
        }
        throw err;
      } finally {
        push = null;
        managedPrefixTx = false;
      }
    };
    if (bootRoot !== null) {
      await withPrefixLock(pluginsPrefix(bootRoot), async () => {
        for (const { run, report } of await recoverInterruptedInstalls(bootRoot)) {
          const undone = report === null ? [] : [...report.removed, ...report.restored];
          console.log(
            `[plugins] an interrupted install (${run}) was rolled back${undone.length > 0 ? `: ${undone.join(", ")}` : ""}`,
          );
        }
        const bootPrefixTx = await beginInstallTransaction(bootRoot, `platform-${randomUUID()}`);
        await runInitialBoot(bootPrefixTx);
      });
    } else {
      await runInitialBoot(null);
    }

    /** The API sockets this shell serves; each call on them resolves the inner App of the moment. */
    const apiSockets = new Set<WebSocket>();
    ctx.resources.register(API_SOCKETS_RESOURCE_ID, {
      close: () => {
        for (const ws of apiSockets) ws.close(1012, "the harness was updated; reconnect");
        apiSockets.clear();
      },
    });
    if (previousSockets !== undefined) {
      const grace = setTimeout(() => previousSockets.close(), RECONNECT_GRACE_MS);
      grace.unref?.();
    }

    let drained: Promise<void> | undefined;
    ctx.effect(() => {
      closed = true;
      // Synchronous in the ordinary case, exactly as the App's own dispose is: the runtime
      // (and a test's cleanup) closes the database right after this returns, and every
      // module's dispose effect must have run by then. Only a re-assembly caught mid-swap
      // is let finish first — it holds the one handle on the tree it is booting.
      if (!swapping) {
        inner.dispose();
        drained = inner.api.drained();
        return;
      }
      drained = op.then(() => {
        inner.dispose();
        return inner.api.drained();
      });
    });
    // Only the shell's creator can capture this instance's driver, never an API consumer.
    onReady?.(reassemble);
    return {
      log: (line) => inner.api.log(line),
      park: () => inner.api.park(),
      info: () => inner.api.info(),
      http: (request) => inner.api.http(request),
      terminals: () => inner.api.terminals(),
      attachStream: (ws, ref, url, log) => {
        if (!isApiSocketRef(ref)) {
          // A malformed API ref must not fall through to terminal handling; 4026 signals host
          // upgrade required distinctly from 1008 (session revoked) so clients stop reconnecting.
          if ("apiSocket" in ref && ref.apiSocket === true) {
            return ws.close(
              4026,
              "API socket requires a host upgrade; update the Desktop app or server",
            );
          }
          return inner.api.attachStream(ws, ref, url, log);
        }
        // The API socket: served here, as the user the handshake authenticated, with every
        // call entering the inner App of the moment — a re-assembly under an open socket is
        // invisible to it. A bare kernel has no routes to enter.
        if (inner.api.business() === null) return ws.close(1013, "no business surface");
        const userId = ref.ownerUserId;
        apiSockets.add(ws);
        ws.once("close", () => apiSockets.delete(ws));
        // One entry per call into the App of the moment; a stream call's answer rides its
        // Request in (socket/stream-answer.ts), so its route answers it directly.
        const entered = (request: Request): Promise<Response> => {
          const http = inner.api
            .business()
            ?.api<{ fetchAs(userId: string, request: Request): Promise<Response> }>(
              "HttpModule",
              "http",
            );
          if (http === undefined) {
            return Promise.resolve(
              Response.json(
                { error: { code: "unavailable", message: "The App is being replaced." } },
                { status: 503 },
              ),
            );
          }
          return http.fetchAs(userId, request);
        };
        serveApiSocket(ws, {
          sessionIsLive: ref.sessionIsLive,
          fetch: entered,
          fetchStream: (request, answer) => entered(carryStreamAnswer(request, answer)),
          origin: `${url.protocol}//${url.host}`,
          log,
        });
      },
      business: () => inner.api.business(),
      shutdown: () => inner.api.shutdown(),
      drained: () => drained,
    };
  },
} satisfies Impl<PlatformApi, PlatformCtx>;

/** A bare kernel's tree: the sandbox floor and whatever contributes to it, nothing that needs a capability. */
function bareTree(
  plugins: ModuleDef[],
  replace: ReadonlyMap<string, ModuleDef> = new Map(),
): ModuleDef {
  return {
    manifest: {
      name: "platform",
      requires: {},
      provides: {},
      contributes: {},
      children: ["SandboxModule", "*"],
    },
    children: [
      moduleDefOf(SandboxModule, { manifests: ifaceTable.modules as ManifestTable, replace }),
      ...plugins,
    ],
    create: () => ({ api: {} }),
  };
}

/** The terminal-only surface of a declared bare kernel. */
function bareApp(terminals: TerminalManager, identity: Identity): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.notFound(() => declined());
  app.route("/", terminalRoutes(terminals, identity));
  return app;
}

/**
 * The packaged bundle the runtime boots when nothing has been pushed yet — code AND its
 * initial context together, so the runtime never hardcodes a business value of its own
 * (see hmr/host.ts's PlatformBundle: every bundle, packaged or pushed, carries `context`).
 */
export const packagedPlatform: PlatformBundle = {
  id: "packaged",
  iface: PlatformIface,
  impl: platformImpl,
  context: { motd: "hello from the penguin hot platform" } satisfies PlatformCtx,
};
