/**
 * Test helpers: a temp directory root + an in-memory DB (":memory:") + injecting
 * requests via app.request() + building Trace files.
 * None of these tests listen on a port or make real LLM requests.
 */
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Hono } from "hono";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { usePreinstallExclusions } from "@prismshadow/penguin-core";
import { bootAppDeps, createApp } from "../src/app.js";
import type { ServerBoot } from "../src/app.js";
import type { ModuleTree, ModuleClass, ModuleCtx } from "@prismshadow/penguin-core/kernel";
import type { DatabaseSync } from "node:sqlite";
import { HmrHost } from "@prismshadow/penguin-hmr";
import {
  packagedPlatform,
  platformImpl,
  type PlatformApi,
  type ServerHmrHost,
} from "../src/hmr/platform.js";
import type { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { DesktopService } from "@prismshadow/penguin-library-setting/desktop-service";
import type { AuthService } from "../src/auth/service.js";
import type { AdminService } from "@prismshadow/penguin-library-auth/admin-service";
import type { ProjectService } from "../src/services/project-service.js";
import type { ProjectAccess } from "@prismshadow/penguin-library-project/access";
import type { ProjectConfigService } from "../src/services/project-config-service.js";
import type { ModelOAuthService } from "../src/services/model-oauth-service.js";
import type { AgentService } from "../src/services/agent-service.js";
import type { AgentConfigService } from "../src/services/agent-config-service.js";
import type { MemoryService } from "../src/services/memory-service.js";
import type { SessionService } from "@prismshadow/penguin-library-session/session-service";
import type {
  PricingLookup,
  UsageService,
} from "@prismshadow/penguin-library-observability/usage-service";
import type { WorkspaceFilesService } from "@prismshadow/penguin-library-workspace/workspace-files-service";
import type { PreviewTokenSigner } from "@prismshadow/penguin-library-platform/preview-token";
import type { SnapshotService } from "../src/services/snapshot-service.js";
import type { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import type { UiPrefsRepo } from "@prismshadow/penguin-library-setting/repos/ui-prefs";
import type { ServerSettingsRepo } from "@prismshadow/penguin-library-setting/repos/server-settings";
import type { SchedulesRepo } from "@prismshadow/penguin-library-session/repos/schedules";
import type { ErrorsRepo } from "@prismshadow/penguin-library-observability/repos/errors";
import type { MessagingBindingsRepo } from "@prismshadow/penguin-library-messaging/repos/messaging-bindings";
import type { MessagingBridge } from "@prismshadow/penguin-library-messaging/bridge";
import type { QQScanTransport } from "@prismshadow/penguin-library-messaging/qq-scan";
import type { Scheduler } from "@prismshadow/penguin-library-platform/scheduler";
import type { OrganizationService } from "@prismshadow/penguin-library-organization/runtime/service";
import type { OrgCacheRepo } from "@prismshadow/penguin-library-organization/organizations";
import type {
  SessionManager,
  SessionLoader,
} from "@prismshadow/penguin-library-platform/session-manager";
import type { ErrorRecorder } from "@prismshadow/penguin-library-observability/error-recorder";
import type { MachinesService } from "../src/machines/service.js";
import type { StartupHooks } from "../src/runtime/startup-hooks.js";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { TraceIndexRepo } from "@prismshadow/penguin-library-trace/repos/trace-index";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { TraceIndexService } from "../src/services/trace-index.js";
import { TraceService } from "../src/services/trace-service.js";
import type { TraceSessionIndex } from "../src/services/trace-service.js";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { ADMIN_USER_ID } from "../src/auth/service.js";
import type { ServerConfig } from "../src/config.js";
import type { UserInfo } from "@prismshadow/penguin-library-auth";
import { parseManifest, wire } from "@prismshadow/penguin-core/kernel";
import { AuthSessionsRepo } from "@prismshadow/penguin-library-auth/repos/auth-sessions";
import { FakeLinkSocket } from "./helpers/fake-link-socket.js";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { ReassemblyChange, Replacements, ShellFrames } from "../src/hmr/capabilities.js";
import { ConsoleLog, SystemClock } from "../src/hmr/capabilities.js";
import { hashPassword, ScryptHasher } from "@prismshadow/penguin-library-auth/password";
import {
  CoreSessionLoaders,
  DefaultTitleGenerators,
} from "@prismshadow/penguin-library-platform/session-manager";
import type { TitleNotifier } from "@prismshadow/penguin-library-session/runtime/title-generator";
import { UpdateCheckService } from "../src/services/update-check-service.js";
import { RevealService } from "../src/services/reveal-path.js";
import { NpmPluginPackages } from "@prismshadow/penguin-library-plugin/packages";
import type { PluginPackages } from "@prismshadow/penguin-library-plugin/mechanisms";
import { DefaultMessagingTuning } from "../src/runtime/messaging/module.js";
import { FeishuSdkProvider } from "@prismshadow/penguin-library-messaging/feishu-connector";
import type { FeishuSdk } from "@prismshadow/penguin-library-messaging/feishu-sdk";
import { TelegramTransportProvider } from "@prismshadow/penguin-library-messaging/telegram-connector";
import type { TelegramTransport } from "@prismshadow/penguin-library-messaging/telegram-api";
import { QQTransportProvider } from "@prismshadow/penguin-library-messaging/qq-connector";
import type { QQTransport } from "@prismshadow/penguin-library-messaging/qq-api";
import { QQScanTransportProvider } from "@prismshadow/penguin-library-messaging/qq-scan";
import { WeChatTransportProvider } from "@prismshadow/penguin-library-messaging/wechat-connector";
import type { WeChatTransport } from "@prismshadow/penguin-library-messaging/wechat-api";
import { WeChatScanTransportProvider } from "@prismshadow/penguin-library-messaging/wechat-scan";
import type { WeChatScanTransport } from "@prismshadow/penguin-library-messaging/wechat-scan";
import { MachinesModule, machinesServerProxyRoutes } from "../src/machines/service.js";
import type { GitEngine } from "@prismshadow/penguin-core/plugin";
import { gitclGitEngine, probeGit } from "@penguinharness/agent-state-gitcl";
import { OrganizationModule } from "../src/runtime/organization/module.js";
import { machinesRoutes } from "@prismshadow/penguin-library-machine/routes";
import { MachineEventHub } from "@prismshadow/penguin-library-machine/event-hub";
import { MachineSockets } from "@prismshadow/penguin-library-machine/machine-sockets";
import { machineSessionForward } from "../src/machines/session-forward.js";
import { machineHistory } from "@prismshadow/penguin-library-machine/history-routes";
import type { HistorySync } from "@prismshadow/penguin-library-machine/history-sync";
import { TraceCache } from "@prismshadow/penguin-library-machine/trace-cache";
import type { Access } from "@prismshadow/penguin-library-project";
import { docsSyncSettled } from "../src/services/docs-sync.js";

let testGitEngine: Promise<GitEngine | null> | undefined;

/**
 * A real `GitEngine` for server tests: the pure-plumbing Git CLI engine over this host's `git`
 * program. Null when the host has no `git`, and suites that need an engine skip.
 */
export function gitEngineForTests(): Promise<GitEngine | null> {
  testGitEngine ??= (async () => {
    const found = await probeGit();
    if (found === null) return null;
    return gitclGitEngine(found.git, found.version);
  })();
  return testGitEngine;
}

/**
 * PluginHost contributing the real Git CLI engine to `AgentStateHistoryModule.engines` through
 * the existing plugin contribution slot (used by workbench/history tests without touching HMR).
 */
export async function testGitEnginePlugins(): Promise<PluginHost | undefined> {
  const engine = await gitEngineForTests();
  if (engine === null) return undefined;
  const host = new PluginHost();
  host.use({
    specifier: "@penguin-test/agent-state-gitcl",
    modules: [
      {
        manifest: parseManifest({
          name: "TestAgentStateEngine",
          requires: {},
          provides: {},
          contributes: {
            "AgentStateHistoryModule.engines": [{ id: "test.gitcl", name: "agent-state-gitcl" }],
          },
          children: [],
        }),
        create: () => ({ api: {}, bind: { "test.gitcl": () => engine } }),
      },
    ],
    replaces: [],
  });
  return host;
}

/** The roots {@link makeTempRoot} handed out that nothing has removed yet. */
const tempRoots = new Set<string>();

/**
 * A fresh directory under the OS temp directory. Remove it with {@link removeTempRoot} when the
 * test is done; whatever a test file leaves is removed when the file ends
 * (test/setup/temp-roots.ts), and what even that cannot remove is reported by the run's teardown
 * (test/setup/run-temp-dir.ts).
 */
export async function makeTempRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-server-test-"));
  tempRoots.add(root);
  return root;
}

/**
 * Removes a root. maxRetries: Windows can report ENOTEMPTY/EBUSY while handles from the test's
 * own just-closed files (SQLite, trace writers) are still being released — Node's rm retries
 * these codes with a delay. A plain rm was the top cause of ci-windows cascades (cleanup throws →
 * hook timeout → "database is not open" in later files).
 *
 * The root's $PENGUIN_HOME/docs sync is awaited first: a booted App starts one whenever a docs
 * bundle is built, and a disposed one still lands the write it has in flight, which an rm already
 * walking the tree reports as ENOTEMPTY.
 */
export async function removeTempRoot(root: string): Promise<void> {
  await docsSyncSettled(root);
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  tempRoots.delete(root);
}

/** Removes every root still handed out; one that cannot be removed is left for the report. */
export async function removeTempRoots(): Promise<void> {
  await Promise.all([...tempRoots].map((root) => removeTempRoot(root).catch(() => {})));
}

let symlinkCapability: boolean | undefined;

/**
 * Whether this process can create symbolic links at all. Windows denies symlink creation
 * without a privilege or Developer Mode (EPERM), so tests that need a real symlink skip when
 * the probe fails — and still run wherever the capability exists (Linux/macOS, elevated or
 * Developer-Mode Windows) instead of vanishing on every Windows machine. The probe tries once
 * in a temp directory and caches the answer.
 */
export function canCreateSymlink(): boolean {
  if (symlinkCapability === undefined) {
    const probeDir = mkdtempSync(path.join(os.tmpdir(), "penguin-symlink-probe-"));
    try {
      // A directory link, the variant the guarded cases create; the privilege gate is the
      // same for file links.
      symlinkSync(probeDir, path.join(probeDir, "probe"), "dir");
      symlinkCapability = true;
    } catch {
      symlinkCapability = false;
    } finally {
      // maxRetries for the same ci-windows cascade reason createTestApp's cleanup documents.
      rmSync(probeDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
  return symlinkCapability;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Fixed seeded-admin password injected into every test app (in production the seed generates a random one). */
export const TEST_ADMIN_PASSWORD = "penguin-0000";

/**
 * scrypt work factor for test apps: the lowest legal one. Nearly every case here seeds an
 * admin, provisions users and logs them in, and at production strength those derivations
 * cost more than everything else the suite does combined. The stored format, the recorded
 * parameters and the verification path are unchanged — only the derivation is cheap — and
 * the production strength itself is asserted in password.test.ts, which uses the default.
 */
const TEST_PASSWORD_HASH_COST = 2;

export function testConfig(root: string): ServerConfig {
  return {
    root,
    host: "127.0.0.1",
    // Nothing listens in tests, but the value is not inert: preview URLs are built from
    // the server's own port, so keep it realistic rather than 0.
    port: 7364,
    dbPath: ":memory:",
    previewOrigin: null,
    penguinGoOrigin: "https://token.penguin.ooo",
    // The production bridge address, path prefix included. Nothing reaches it in tests: the
    // ModelScope cases construct the service themselves with a stubbed fetch.
    modelscopeBridgeUrl: "https://go.penguin.ooo/modelscope",
    // Points to a nonexistent directory: static hosting is disabled in tests.
    webDist: path.join(root, "__no_web_dist__"),
    // Fixed seed password so loginAdmin needs no seed-time capture.
    seedAdminPassword: TEST_ADMIN_PASSWORD,
    authSessionTtlMs: 30 * DAY_MS,
    authSessionRenewMs: 29 * DAY_MS,
    desktopToken: null,
    portFile: null,
    trustProxy: false,
    // The embedded market document alone: no test may reach the network for the market.
    pluginMarketUrl: null,
    // No CLI to offer: nothing is written into the temp root, and no directory is put on
    // the PATH of whatever a test's Agent runs.
    cliEntry: null,
  };
}

/**
 * The module tree, flattened under the names tests have always used. Production has no
 * such object — a module names what it needs in its manifest — but a test reaches into
 * any service directly, and this view is the one place that maps the old names.
 */
export interface TestDeps {
  config: ServerConfig;
  db: DatabaseSync;
  hmr: ServerHmrHost;
  channels: ChannelHub;
  desktop: DesktopService | null;
  /** The host's message port as state — where a test puts the frame a shell would send. */
  shellFrames: ShellFrames;
  tree: ModuleTree;
  sessionsRepo: SessionsRepo;
  prefsRepo: UiPrefsRepo;
  serverSettingsRepo: ServerSettingsRepo;
  authService: AuthService;
  authenticator: import("@prismshadow/penguin-library-auth").Authenticator;
  users: import("@prismshadow/penguin-library-auth").UserFinder;
  adminService: AdminService;
  projectService: ProjectService;
  access: ProjectAccess;
  projectConfigService: ProjectConfigService;
  modelOAuth: ModelOAuthService;
  agentService: AgentService;
  agentConfigService: AgentConfigService;
  memoryService: MemoryService;
  sessionService: SessionService;
  traceService: TraceService;
  traceIndex: TraceIndexService;
  usageService: UsageService;
  updateCheck: UpdateCheckService;
  workspaceFiles: WorkspaceFilesService;
  previewTokens: PreviewTokenSigner;
  snapshots: SnapshotService;
  schedulesRepo: SchedulesRepo;
  errorsRepo: ErrorsRepo;
  messagingRepo: MessagingBindingsRepo;
  messaging: MessagingBridge;
  scheduler: Scheduler;
  /** Company mode: the organization runtime and its caches. */
  orgService: OrganizationService;
  orgCacheRepo: OrgCacheRepo;
  manager: SessionManager;
  sessionSources: SessionSources;
  errors: ErrorRecorder;
  machines: MachinesService;
}

export function flattenForTests(boot: ServerBoot): TestDeps {
  const { tree } = boot;
  // Read through the groups' exports, never an implementation node by name: a test that
  // replaces a node (or a whole group) still gets what the tree actually serves.
  const api = <T>(module: string, alias: string): T => tree.api<T>(module, alias);
  return {
    config: boot.config,
    db: boot.db,
    hmr: boot.hmr,
    channels: boot.channels,
    desktop: boot.desktop,
    shellFrames: boot.shellFrames,
    tree,
    sessionsRepo: api("SessionRuntimeModule", "SessionIndex"),
    prefsRepo: api("SettingsModule", "UiPrefsStore"),
    serverSettingsRepo: api("SettingsModule", "Settings"),
    authService: api("IdentityModule", "Auth"),
    authenticator: api("IdentityModule", "Authenticator"),
    users: api("IdentityModule", "UserFinder"),
    adminService: api("ProjectsModule", "Admin"),
    projectService: api("ProjectsModule", "ProjectLifecycle"),
    access: api("ProjectsModule", "Access"),
    projectConfigService: api("ProjectsModule", "ProjectConfigStore"),
    modelOAuth: api("ProjectsModule", "ModelOAuth"),
    agentService: api("AgentsModule", "AgentLifecycle"),
    agentConfigService: api("AgentCoreModule", "AgentConfig"),
    memoryService: api("AgentCoreModule", "Memory"),
    sessionService: api("SessionRuntimeModule", "SessionServiceIface"),
    traceService: api("TracesModule", "Traces"),
    traceIndex: api("TracesModule", "TraceIndex"),
    usageService: api("ObservabilityModule", "UsageQueries"),
    updateCheck: api("DesktopBridgeModule", "UpdateCheck"),
    workspaceFiles: api("WorkspaceFilesModule", "WorkspaceFiles"),
    previewTokens: api("WorkspaceModule", "PreviewTokens"),
    snapshots: api("AgentCoreModule", "Snapshots"),
    schedulesRepo: api("SessionRuntimeModule", "Schedules"),
    errorsRepo: api("ObservabilityModule", "ErrorLog"),
    messagingRepo: api("MessagingStoreModule", "MessagingBindings"),
    messaging: api("MessagingHubModule", "Messaging"),
    scheduler: api("Scheduler", "Scheduling"),
    orgService: api("CompanyModule", "OrgService"),
    orgCacheRepo: api("OrgCacheModule", "OrgCache"),
    manager: api("SessionRuntimeModule", "Sessions"),
    sessionSources: api("SessionRuntimeModule", "SessionOrigins"),
    errors: api("ObservabilityModule", "Errors"),
    machines: api("MachinesModule", "machines"),
  };
}

export interface TestApp {
  reload(change?: ReassemblyChange): Promise<boolean>;
  app: Hono<AppEnv>;
  deps: TestDeps;
  /** The boot as the runtime holds it: `boot.tree` follows the App across swaps and re-assemblies, where `deps.tree` is the first generation's. */
  boot: ServerBoot;
  root: string;
  /** Initial password of the seeded admin (TEST_ADMIN_PASSWORD unless overridden via `config.seedAdminPassword`). */
  adminPassword: string;
  cleanup(): Promise<void>;
}

/**
 * What a test stands in for, by the name it has always used; each becomes a node
 * Replacement (the platform boots the given instance instead of the class it names).
 */
export interface TestAppOptions {
  /** Test double: session-manager's underlying loader (avoids the real LLM/SDK path). */
  loader?: SessionLoader;
  /** Test double: Session title generator (avoids real LLM requests). */
  titles?: TitleNotifier;
  /**
   * Test double: update-check service with a stubbed fetch/clock. Absent, the app's lookup
   * fails as unreachable without leaving the process: no test reaches GitHub's API.
   */
  updateCheck?: UpdateCheckService;
  /** Test double: the Feishu connector's SDK (avoids real Lark network / long connections). */
  feishuSdk?: FeishuSdk;
  /** Test double: the Telegram connector's Bot API transport. */
  telegramTransport?: TelegramTransport;
  /** Test hook: the Telegram connector's poll backoff (tests collapse it to zero). */
  telegramRetryDelayMs?: (failures: number) => number;
  /** Test double: the QQ connector's OpenAPI + gateway transport. */
  qqTransport?: QQTransport;
  /** Test hook: how long the QQ connector withholds its coalesced tail. */
  qqTailFlushMs?: number;
  /** Test hook: the bridge's pace between a per-line reply's messages. */
  messagingLineDelayMs?: number;
  /** Test hook: one binding's inbound image budget. */
  messagingInboundImageBudgetBytes?: number;
  /**
   * Test hook: how long an attachment on its own waits for the rest of its message. Zero unless
   * a case asks: a positive wait would stall every attachment case on a real timer, and the
   * composing suites set their own.
   */
  messagingInboundQuietMs?: number;
  /** Test double: the QQ scan-to-connect transport. */
  qqScanTransport?: QQScanTransport;
  /** Test double: the WeChat connector's long-poll + CDN transport. */
  wechatTransport?: WeChatTransport;
  /** Test double: the WeChat scan-to-connect transport. */
  wechatScanTransport?: WeChatScanTransport;
  /** Test hook: the WeChat poll loop's backoff (tests collapse it to zero). */
  wechatRetryDelayMs?: (failures: number) => number;
  /** Test double: machines service whose ssh effects are faked. */
  machines?: MachinesService;
  /** Test double: company mode's organization service, for the route suite (its semantics have their own suites). */
  orgService?: OrganizationService;
  /** Test double: the desktop reveal, so a test never opens a file manager. */
  reveal?: (filePath: string) => Promise<void>;
  /** Test double: how plugin packages reach the data root's prefix, so a test never runs npm. */
  pluginPackages?: PluginPackages;
  /**
   * Test doubles for any other node of the platform's tree, by its class: what a feature's own
   * test helper stands in for, so this file names no feature's nodes. (A plugin module's own
   * nodes are stood in for where its definition is built: test/builtin-browser/plugin.ts.)
   */
  nodes?: ReadonlyArray<readonly [ModuleClass, object]>;
  /** Test double: the password work factor (scrypt at full strength is seconds per hash). */
  passwordHashCost?: number;
  log?: (line: string) => void;
  now?: () => Date;
  /** The plugins this app boots with (their modules and replacements), as the runtime would have loaded them. */
  plugins?: PluginHost;
  /** Override the trusted `app-plugins/` directory (isolated, no ambient checkout fallback). */
  appPluginsDir?: string;
  /**
   * Preinstall `rsi-workbench` on each new Project's default_agent, as production does. Off by
   * default: the host type-checks its workbench per Project (~1.1 s, ~415 MB RSS). TODO: a
   * server-side compile cache keyed by workbench revision (needs design) would make this free.
   */
  preinstallRsiWorkbench?: boolean;
  /**
   * What a hot push carried, as the runtime reports it (`hmr.assetsDir()`): its `plugins/` prefix
   * is what makes a package built in. Set before the admin is seeded, so the adoption of
   * `default_project` already sees the build's shipped packages.
   */
  assetsDir?: string;
  /** Runs before seeding the admin (for scenarios pre-populating a default_project config as the CLI would). */
  beforeSeed?: (root: string) => Promise<void>;
  /** Overrides merged onto the default test ServerConfig (e.g. `previewOrigin`). */
  config?: Partial<ServerConfig>;
  /**
   * Keep the database in a file under the root instead of in memory, so that
   * {@link restartTestApp} can boot the next process on it.
   */
  durableDatabase?: boolean;
}

/** The update check a test app gets unless the test supplies one: every lookup is unreachable. */
function offlineUpdateCheck(): UpdateCheckService {
  return wire(UpdateCheckService, {
    http: { fetch: () => Promise.reject(new TypeError("fetch failed: test apps have no network")) },
    env: {},
    clock: { now: () => new Date() },
  });
}

/** The history sync of each replaced machines node, by data root, closed with its App. */
const replacedHistorySyncs = new Map<string, HistorySync>();

/** The node each option stands in for. */
/** A stand-in Project gate for a replaced machines node: every test that supplies one is an admin's. */
function accessDouble(): Access {
  return {
    requireProjectAccess: () => ({}) as never,
    requireProjectOwner: () => ({}) as never,
  } as unknown as Access;
}

export function replacementsFor(
  o: TestAppOptions,
  /** The data root, where a replaced machines node keeps its copy of the machines' history. */
  root?: string,
): Replacements {
  const out: Array<readonly [ModuleClass, object]> = [];
  if (o.log) out.push([ConsoleLog, { line: o.log }]);
  if (o.now) out.push([SystemClock, { now: o.now }]);
  if (o.passwordHashCost !== undefined) {
    const cost = o.passwordHashCost;
    out.push([ScryptHasher, { hash: (password: string) => hashPassword(password, cost) }]);
  }
  if (o.loader) {
    const loader = o.loader;
    out.push([CoreSessionLoaders, { create: () => loader }]);
  }
  if (o.titles) {
    const titles = o.titles;
    out.push([DefaultTitleGenerators, { create: () => titles }]);
  }
  out.push([UpdateCheckService, o.updateCheck ?? offlineUpdateCheck()]);
  if (o.reveal) out.push([RevealService, { reveal: o.reveal }]);
  if (o.pluginPackages) out.push([NpmPluginPackages, o.pluginPackages]);
  for (const node of o.nodes ?? []) out.push(node);
  if (o.feishuSdk) out.push([FeishuSdkProvider, { feishuSdk: { sdk: o.feishuSdk } }]);
  if (o.telegramTransport)
    out.push([
      TelegramTransportProvider,
      { telegramTransport: { transport: o.telegramTransport } },
    ]);
  if (o.qqTransport) out.push([QQTransportProvider, { qqTransport: { transport: o.qqTransport } }]);
  if (o.qqScanTransport)
    out.push([QQScanTransportProvider, { qqScanTransport: { transport: o.qqScanTransport } }]);
  if (o.wechatTransport)
    out.push([WeChatTransportProvider, { wechatTransport: { transport: o.wechatTransport } }]);
  if (o.wechatScanTransport)
    out.push([
      WeChatScanTransportProvider,
      { wechatScanTransport: { transport: o.wechatScanTransport } },
    ]);
  const tuning: Record<string, unknown> = {};
  if (o.messagingLineDelayMs !== undefined) tuning.lineDelayMs = o.messagingLineDelayMs;
  if (o.messagingInboundImageBudgetBytes !== undefined)
    tuning.inboundImageBudgetBytes = o.messagingInboundImageBudgetBytes;
  if (o.qqTailFlushMs !== undefined) tuning.qqTailFlushMs = o.qqTailFlushMs;
  tuning.inboundQuietMs = o.messagingInboundQuietMs ?? 0;
  if (o.telegramRetryDelayMs) tuning.retryDelayMs = o.telegramRetryDelayMs;
  if (o.wechatRetryDelayMs) tuning.retryDelayMs = o.wechatRetryDelayMs;
  if (Object.keys(tuning).length > 0) out.push([DefaultMessagingTuning, tuning]);
  if (o.orgService) {
    // The whole node stands in: the module provides the service and its scheduler together,
    // and a suite that fakes the service wants no pass running against the real files.
    out.push([
      OrganizationModule,
      {
        orgService: o.orgService,
        orgScheduler: { start: async () => {}, stop: () => {} },
      },
    ]);
  }
  if (o.machines) {
    const machines = o.machines;
    // The generation's socket cache and event hub, as the module's own setup builds them
    // (machines/service.ts): the proxy's streams and the aggregate event stream share both.
    const sockets = new MachineSockets(() => undefined);
    const events = new MachineEventHub(sockets, () => undefined);
    // The history answers over the same sockets, as the module's own setup builds them.
    const wired =
      root === undefined
        ? null
        : machineHistory({
            cache: new TraceCache(path.join(root, "machines", "traces")),
            sockets,
            target: (machineId) => machines.proxyTarget(machineId),
            log: () => undefined,
          });
    const history = wired?.history;
    // Closed with the App, as the module's own generation closes it (test cleanup).
    if (wired !== null && root !== undefined) replacedHistorySyncs.set(root, wired.sync);
    // The supplied instance stands in for the module's own: the tree keeps the fields it
    // carries and fills the rest, so this setup mirrors the one thing the module's setup
    // does that a plain double would otherwise lose — registering the fire-and-forget
    // reconnect sweep on the startup slot, exactly as machines/service.ts registers it.
    // The slot is read from the BOOT's resolved wiring (ctx.use), not from the instance's
    // field: the tree fills a supplied instance's missing @Use fields once, so across a
    // re-assembly the field would still name generation 1's slot, and the registration
    // would land on a dead generation. Read per boot, it binds to whatever slot this
    // generation actually serves.
    const machinesNode = {
      machines,
      routes: machinesRoutes({ machines, access: accessDouble(), events }),
      serverProxyRoutes: machinesServerProxyRoutes(machines, { sockets, events, history }),
      sessionForward: machineSessionForward(machines, { sockets, events, history }),
    };
    (machinesNode as { setup?: (ctx: ModuleCtx) => void }).setup = (ctx) => {
      const hooks = (ctx.use as Record<string, unknown>).startupHooks as StartupHooks | undefined;
      hooks?.onStart(
        "machines.reconnect",
        () => {
          void machines.start().catch(() => {});
        },
        { priority: 600 },
      );
    };
    out.push([MachinesModule, machinesNode]);
  }
  return out;
}

/**
 * The budget of a hook that boots apps with `preinstallRsiWorkbench`: every Project they create
 * installs and type-checks the workbench, about 13 s each on the Windows runner (see the option).
 */
export const PRESET_WORKBENCH_HOOK_MS = process.platform === "win32" ? 180_000 : 30_000;

export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const { beforeSeed, config, durableDatabase, ...rest } = options;
  const root = await makeTempRoot();
  const finalConfig = {
    ...testConfig(root),
    ...(durableDatabase === true ? { dbPath: path.join(root, "web.db") } : {}),
    ...config,
  };
  try {
    if (beforeSeed) await beforeSeed(root);
    return await bootTestApp(finalConfig, root, rest);
  } catch (error) {
    // A boot a scenario expects to be refused still wrote the root it was given.
    await removeTempRoot(root).catch(() => {});
    throw error;
  }
}

/**
 * Stops `t` the way a server process stops — its runs drained, the App disposed, the database
 * closed — and boots a new App on the same root and database file, as the next process would.
 * `t` must have been created with `durableDatabase`: an in-memory database ends with the process
 * that held it. The new App owns the root from then on, so clean up that one instead of `t`.
 */
export async function restartTestApp(
  t: TestApp,
  options: Omit<TestAppOptions, "beforeSeed" | "config" | "durableDatabase"> = {},
): Promise<TestApp> {
  if (t.boot.config.dbPath === ":memory:") {
    throw new Error("restartTestApp needs an app created with durableDatabase: true");
  }
  await t.deps.manager.shutdown();
  t.deps.hmr.dispose();
  t.deps.channels.dispose();
  t.deps.db.close();
  return bootTestApp(t.boot.config, t.root, options);
}

/**
 * Boots an App on `config` and seeds its admin. `root` is the temp root the App owns — what its
 * `cleanup` removes — which a scenario sharing a root of its own across apps (`config.root`)
 * keeps apart from that one. The caller owns removing it when the boot fails.
 */
async function bootTestApp(
  config: ServerConfig,
  root: string,
  options: Omit<TestAppOptions, "beforeSeed" | "config" | "durableDatabase">,
): Promise<TestApp> {
  const { plugins, appPluginsDir, assetsDir, preinstallRsiWorkbench, ...overrides } = options;
  // Library-wide, so it also covers the Projects this app creates later.
  usePreinstallExclusions(preinstallRsiWorkbench === true ? [] : ["rsi-workbench"]);
  let reload!: TestApp["reload"];
  const impl: typeof platformImpl = {
    create: (ctx, context, children) =>
      platformImpl.create(ctx, context, children, (run) => {
        reload = run;
      }),
  };
  let boot: ServerBoot | undefined;
  const replacements: Array<readonly [ModuleClass, object]> = [
    ...replacementsFor(
      {
        log: () => {},
        passwordHashCost: TEST_PASSWORD_HASH_COST,
        // The bridge's per-line pace is a real wait in production; every test but the one
        // about the pacing itself collapses it to nothing.
        messagingLineDelayMs: 0,
        ...overrides,
      },
      config.root,
    ),
  ];
  const host = new HmrHost<PlatformApi>(config.root, { ...packagedPlatform, impl });
  try {
    boot = await bootAppDeps(
      config,
      replacements,
      undefined,
      plugins,
      host,
      undefined,
      appPluginsDir,
    );
    if (assetsDir !== undefined) {
      (flattenForTests(boot).hmr as { assetsDir(): string | null }).assetsDir = () => assetsDir;
    }
    // Consistent with the startup entrypoint: seed the built-in admin (owning default_project).
    await flattenForTests(boot).authService.seedAdmin();
  } catch (error) {
    // The platform is already up when the seed fails, its fire-and-forget starts included: it
    // goes down as cleanup takes it down. Closing only the database would leave its timers (the
    // machines' look-over) reading a closed store, as unhandled rejections in whichever file
    // the worker runs next.
    if (boot !== undefined) disposeApp(flattenForTests(boot), config.root);
    else host.dispose();
    throw error;
  }
  const deps = flattenForTests(boot);
  // Emptied by default: no test may reach the network to list plugins. The stored document
  // empties the plugin-index group's address list — the release's published index sits on the
  // declared default, so only an explicit empty list keeps the routes offline; the routes
  // read it per request, so a test that exercises the index saves the values it wants and
  // they apply at once.
  deps.serverSettingsRepo.set("plugin-config:plugin-index", JSON.stringify({ sources: [] }));
  // The seed hashes and discards; tests know the password only because the config injects it.
  // With a null override there is nothing to know, and such tests never password-login.
  const adminPassword = config.seedAdminPassword ?? TEST_ADMIN_PASSWORD;
  const app = createApp(boot);
  return {
    app,
    deps,
    boot,
    root,
    adminPassword,
    reload: (change) => reload(change),
    cleanup: async () => {
      disposeApp(deps, config.root);
      await removeTempRoot(root);
    },
  };
}

/** Takes a booted App down: its platform and channels disposed, then its database closed. */
function disposeApp(deps: TestDeps, configRoot: string): void {
  replacedHistorySyncs.get(configRoot)?.close();
  replacedHistorySyncs.delete(configRoot);
  // Terminals are real child processes owned by the platform: disposing the hot host sweeps its
  // resource registry, which is where every live pty is registered.
  deps.hmr.dispose();
  deps.channels.dispose();
  deps.db.close();
}

/**
 * A `sessionVia: "desktop"` cookie: a session minted into the data root the way the desktop
 * shell mints one (packages/desktop desktop-session.ts), which any server accepts — there is
 * no desktop mode. `now` matches a test app built with its own clock.
 */
export function desktopLoginCookie(t: TestApp, now: Date = new Date()): string {
  const { token } = wire(AuthSessionsRepo, { db: t.deps.db }).issue({
    userId: "admin",
    via: "desktop",
    now,
    ttlMs: 30 * DAY_MS,
  });
  return `penguin_session=${token}`;
}

/**
 * Links a (fake) desktop shell to the test app, as the desktop app does over
 * `GET /api/desktop/link`: the returned socket records what the server sends the shell and
 * emits what the shell sends. Linking another replaces it, as on a real server.
 */
export function linkDesktopShell(t: TestApp): FakeLinkSocket {
  const socket = new FakeLinkSocket();
  t.boot.desktopLink.attach(socket);
  return socket;
}

/** Logs in and returns the session cookie (`penguin_session=...`). */
export async function loginUser(
  app: Hono<AppEnv>,
  userId: string,
  password: string,
): Promise<{ cookie: string; user: UserInfo }> {
  const res = await app.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId, password }),
  });
  if (res.status !== 200) {
    throw new Error(`Login failed: ${res.status} ${await res.text()}`);
  }
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Login response is missing set-cookie");
  const body = (await res.json()) as { user: UserInfo };
  return { cookie: setCookie.split(";")[0]!, user: body.user };
}

/** Logs in as the seeded admin (every test app seeds with TEST_ADMIN_PASSWORD). */
export function loginAdmin(app: Hono<AppEnv>): Promise<{ cookie: string; user: UserInfo }> {
  return loginUser(app, ADMIN_USER_ID, TEST_ADMIN_PASSWORD);
}

/** The `name=value` cookie pair from a response's Set-Cookie (the shape apiClient wants). */
export function cookieFrom(res: Response): string {
  return (res.headers.get("set-cookie") ?? "").split(";")[0]!;
}

/** Admin creates the account and logs in as that user (the only way to create test users while registration is closed). */
export async function provisionUser(
  app: Hono<AppEnv>,
  userId: string,
  password = "password-123",
): Promise<{ cookie: string; user: UserInfo }> {
  if (userId === ADMIN_USER_ID) return loginAdmin(app);
  const admin = await loginAdmin(app);
  const res = await apiClient(app, admin.cookie).post("/api/admin/users", { userId, password });
  if (res.status !== 201) {
    throw new Error(`Account creation failed: ${res.status} ${await res.text()}`);
  }
  return loginUser(app, userId, password);
}

/** JSON request client that carries the cookie. */
export function apiClient(app: Hono<AppEnv>, cookie: string) {
  return clientWith(app, { cookie });
}

/**
 * JSON request client as a Session's tool subprocess calls the server: the boot's local API
 * token (`t.deps.authService.localApiToken()`) as a Bearer header, and no cookie.
 */
export function tokenClient(app: Hono<AppEnv>, token: string) {
  return clientWith(app, { authorization: `Bearer ${token}` });
}

/** A browser cookie exchanged from the same API token an Agent's commands receive. */
export async function remoteSessionCookie(app: Hono<AppEnv>, token: string): Promise<string> {
  const res = await tokenClient(app, token).post("/api/remote/session", {});
  if (res.status !== 200) throw new Error(`Remote exchange failed with ${res.status}`);
  const session = (await res.json()) as { cookieName: string; sessionToken: string };
  return `${session.cookieName}=${session.sessionToken}`;
}

function clientWith(app: Hono<AppEnv>, credential: Record<string, string>) {
  const call = (method: string) => (apiPath: string, body?: unknown) =>
    app.request(apiPath, {
      method,
      headers: {
        ...credential,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  return {
    get: (apiPath: string) => app.request(apiPath, { headers: credential }),
    post: call("POST"),
    put: call("PUT"),
    patch: call("PATCH"),
    delete: call("DELETE"),
    /**
     * POSTs `bytes` as the raw body, as a file upload is sent. A stream body states its
     * `length` as a browser's upload does (`content-length`), so it reaches the route unbuffered.
     */
    upload: (apiPath: string, bytes: Uint8Array | ReadableStream<Uint8Array>, length?: number) =>
      app.request(apiPath, {
        method: "POST",
        headers: {
          ...credential,
          "content-type": "application/octet-stream",
          ...(length !== undefined ? { "content-length": String(length) } : {}),
        },
        body: bytes,
        ...(bytes instanceof ReadableStream ? { duplex: "half" } : {}),
      } as RequestInit),
  };
}

/**
 * Index-backed TraceService for pure service tests: an in-memory DB with the real
 * schema, a real reconciler over the temp root, and a shared origin registry — the
 * same wiring app.ts assembles, minus the HTTP app.
 */
export function makeTraceHarness(
  root: string,
  opts: {
    sessions?: TraceSessionIndex;
    sources?: SessionSources;
    lookupPricing?: PricingLookup;
  } = {},
): {
  traceIndex: TraceIndexService;
  service: TraceService;
  sources: SessionSources;
  /** Paths of every Trace shard the service read from disk (windowed-read IO assertions); reset freely between calls. */
  shardReads: string[];
  close: () => void;
} {
  const db = openDatabase(":memory:");
  const sources = opts.sources ?? new SessionSources();
  const repo = wire(TraceIndexRepo, { db });
  const traceIndex = wire(TraceIndexService, { paths: { root }, repo, sources });
  const shardReads: string[] = [];
  const service = wire(TraceService, {
    paths: { root },
    index: traceIndex,
    store: repo,
    ...(opts.sessions !== undefined ? { sessions: opts.sessions } : {}),
    ...(opts.lookupPricing !== undefined ? { lookupPricing: opts.lookupPricing } : {}),
    sources,
    observeShardRead: (p: string) => shardReads.push(p),
  });
  return { traceIndex, service, sources, shardReads, close: () => db.close() };
}

/** Writes a Trace JSONL file directly (for building historical / discovery scenarios). */
export async function writeTraceFile(
  root: string,
  projectId: string,
  agentId: string,
  dateDir: string,
  sessionId: string,
  index: number,
  messages: AmspRecord[],
): Promise<string> {
  const dir = path.join(root, "projects", projectId, "agents", agentId, "traces", dateDir);
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${sessionId}_${String(index).padStart(3, "0")}.jsonl`);
  await fs.writeFile(file, messages.map((m) => JSON.stringify(m)).join("\n") + "\n", "utf8");
  return file;
}

/** Simple wait: until the condition is true or it times out. */
export async function waitFor(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
}

/**
 * A served page as its own file says it: without the audio script the server writes into every
 * page it serves (`@prismshadow/penguin-library-http/page-audio`). Throws when the page came
 * without it.
 */
export function pageAsWritten(served: string): string {
  const audio = /<script data-penguin-audio>[\s\S]*?<\/script>/.exec(served);
  if (audio === null) throw new Error("the page came without the audio script");
  return served.slice(0, audio.index) + served.slice(audio.index + audio[0].length);
}
