/**
 * The HMR layer's app assembly.
 *
 * `bootAppDeps(config)` builds the process's core (database, channels, HmrHost), publishes
 * it into the resource registry (see hmr/capabilities.ts), boots the platform — which builds
 * the business surface over what it claims there — and returns the boot. `createApp(boot)`
 * mounts the layer's HTTP surface: the network guards, `/api/hmr`, the platform seam, and
 * static hosting. Neither listens on a port: tests inject requests via `app.request()`, and
 * the startup entry point is index.ts.
 *
 * Every other route is the platform's (http/app.ts, `HttpModule`), assembled at every App
 * creation from `platformImpl.create` (hmr/platform.ts), so it travels with the platform
 * version rather than with this build. Swap semantics for anything the platform holds that
 * is not parked is a HARD STOP: approvals deny, runs abort, the scheduler dies with its App.
 */
import type { Access } from "@prismshadow/penguin-library-project";
import { createHash } from "node:crypto";
import zlib from "node:zlib";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import type { Context, MiddlewareHandler } from "hono";
import type { HttpBindings } from "@hono/node-server";
import { bodyLimit } from "hono/body-limit";
import {
  bodyLimitBytes,
  DEFAULT_ATTACHMENT_MAX_MB,
  DEFAULT_ATTACHMENT_TOTAL_MB,
  toAttachmentLimits,
} from "@prismshadow/penguin-library-setting/attachment-limits";
import { isAgentImport, MAX_PACKAGE_BYTES } from "@prismshadow/penguin-library-agent/agent-zip";
import type { DatabaseSync } from "node:sqlite";
import type { Instance, ModuleTree } from "@prismshadow/penguin-core/kernel";
import type { ServerConfig } from "./config.js";
import { applyProxySettings, mergedNoProxy } from "./net/proxy.js";
import {
  HMR_INTERFACES,
  HMR_INTERFACES_RESOURCE_ID,
  HMR_AUTH_STATE_RESOURCE_ID,
  HMR_CHANNELS_RESOURCE_ID,
  HMR_CONFIG_RESOURCE_ID,
  HMR_DB_RESOURCE_ID,
  HMR_DESKTOP_RESOURCE_ID,
  HMR_DESKTOP_LINK_RESOURCE_ID,
  HMR_HOST_RESOURCE_ID,
  HMR_CONTROL_RESOURCE_ID,
  HMR_OVERRIDES_RESOURCE_ID,
  HMR_SHELL_FRAMES_RESOURCE_ID,
  newShellFrames,
  type ShellFrames,
  HMR_TEST_PLUGINS_RESOURCE_ID,
  type Replacements,
  HMR_PROXY_RESOURCE_ID,
  HmrCapabilities,
  ConsoleLog,
  type Log,
  type ProxyControl,
} from "./hmr/capabilities.js";
import { ensureCliShim, resolveCli, shimFromResolution } from "./services/cli-shim.js";
import { openDatabase } from "@prismshadow/penguin-library-db/database";
import { MachinesRepo } from "@prismshadow/penguin-library-machine/machine";
import { SchedulesRepo } from "@prismshadow/penguin-library-session/repos/schedules";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { UsersRepo } from "@prismshadow/penguin-library-auth/repos/users";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";
import {
  authMiddleware,
  jsonOnlyWrites,
  sameOriginWrites,
} from "@prismshadow/penguin-library-auth/middleware";
import type { Http } from "./http/app.js";
import { legacyOwnOrigin } from "./hmr/legacy-browser.js";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import { WEB_APP_CSP } from "@prismshadow/penguin-library-http/page-csp";
import { AMSP_PREFIX, amspAllowOrigin } from "./amsp/cors.js";
import { mintApiToken, storeApiToken } from "@prismshadow/penguin-library-auth/api-token";
import type { Identity } from "@prismshadow/penguin-library-terminal/identity";
import { terminalRoutes } from "@prismshadow/penguin-library-terminal/routes";
import type { TerminalManager } from "./terminal/manager.js";
import {
  PLUGINS_RESOURCE_ID,
  pluginHostFrom,
  type PluginHost,
} from "@prismshadow/penguin-library-plugin/host";
import {
  getCachedPluginWebState,
  MODULES_MANIFEST_PATH,
  MODULES_STATIC_PREFIX,
  parsePluginStaticPath,
  resolveStaticModuleFile,
} from "@prismshadow/penguin-library-plugin/web-compile";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { AuthService } from "./auth/service.js";
import { newAuthRuntimeState } from "@prismshadow/penguin-library-auth/runtime-state";
import { AuthSessionsRepo } from "@prismshadow/penguin-library-auth/repos/auth-sessions";
import { ensureInstallId } from "@prismshadow/penguin-library-setting/install-id";
import { handleError, HttpError, errorBody } from "@prismshadow/penguin-library-http/errors";
import { attributedProjectId } from "@prismshadow/penguin-library-http/attribution";
import { STREAM_IDLE_MS } from "./http/sse.js";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import {
  SessionLoader,
  SessionManager,
} from "@prismshadow/penguin-library-platform/session-manager";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import {
  TitleGenerator,
  TitleNotifier,
} from "@prismshadow/penguin-library-session/runtime/title-generator";
import { AdminService } from "@prismshadow/penguin-library-auth/admin-service";
import { DesktopService } from "@prismshadow/penguin-library-setting/desktop-service";
import { DesktopLink, publishDesktopLink } from "@prismshadow/penguin-library-setting/desktop-link";
import { wireShellUpdatePort } from "@prismshadow/penguin-library-setting/desktop-update-port";
import { AgentService } from "./services/agent-service.js";
import { SnapshotService } from "./services/snapshot-service.js";
import { ProjectConfigService } from "./services/project-config-service.js";
import { ProjectService } from "./services/project-service.js";
import { SessionService } from "@prismshadow/penguin-library-session/session-service";
import { UpdateCheckService } from "./services/update-check-service.js";
import { UpdateJobService } from "./services/update-job.js";
import { HmrHost, hmrControl } from "@prismshadow/penguin-hmr";
import type { Hmr } from "@prismshadow/penguin-hmr";
import type { AppPluginsRoot, PlatformApi, ServerHmrHost } from "./hmr/platform.js";
import {
  APP_PLUGINS_DIR,
  APP_PLUGINS_DIR_RESOURCE_ID,
  packagedPlatform,
  readAppPluginNames,
} from "./hmr/platform.js";
import { serverPackageDir } from "./plugin/library-host.js";
import { platformHttpSeam } from "./hmr/http-seam.js";
import {
  createPreviewTokenSigner,
  hostOnly,
  loopbackHostRoles,
  requestAuthority,
} from "@prismshadow/penguin-library-platform/preview-token";
import type { PreviewTokenSigner } from "@prismshadow/penguin-library-platform/preview-token";

import type { ControlEnvContext, ProxyEnvPolicy, SpawnConfiner } from "@prismshadow/penguin-core";
import { declined } from "./hmr/hono-seam.js";
import { adminUsersRoutes } from "./http/routes/admin.js";
import { meRoutes } from "./http/routes/me.js";
import { eventsRoutes, userChannelKey } from "./http/routes/events.js";
import { projectsRoutes } from "@prismshadow/penguin-library-project/projects-routes";
import { membersRoutes } from "@prismshadow/penguin-library-project/members-routes";
import { modelsRoutes } from "@prismshadow/penguin-library-model/models-routes";
import {
  modelOAuthCallbackRoutes,
  modelOAuthRoutes,
} from "@prismshadow/penguin-library-model/model-oauth-routes";
import { chatDefaultsRoutes } from "./http/routes/chat-defaults.js";
import { commandPolicyRoutes } from "@prismshadow/penguin-library-project/command-policy-routes";
import { vaultRoutes } from "@prismshadow/penguin-library-project/vault-routes";
import { memoryRoutes } from "@prismshadow/penguin-library-agent/routes/memory";
import { scheduleRoutes } from "@prismshadow/penguin-library-session/schedules";
import { agentSkillsRoutes } from "@prismshadow/penguin-library-plugin/routes/skills";
import { agentHooksRoutes } from "@prismshadow/penguin-library-plugin/routes/hooks";
import { agentPluginsRoutes, pluginLibraryRoutes } from "./http/routes/plugins.js";
import { agentsRoutes } from "@prismshadow/penguin-library-agent/routes/agents";
import { dirsRoutes } from "@prismshadow/penguin-library-workspace/dirs-routes";
import { directorySkillsRoutes } from "@prismshadow/penguin-library-workspace/directory-skills-routes";
import { agentConfigRoutes } from "@prismshadow/penguin-library-agent/routes/agent-config";
import { agentTracesRoutes } from "@prismshadow/penguin-library-trace/routes";
import { agentSessionsRoutes, sessionsRoutes } from "./http/routes/sessions.js";
import { machinesRoutes } from "@prismshadow/penguin-library-machine/routes";
import { previewRoutes } from "./http/routes/preview.js";
import { MachinesService } from "./machines/service.js";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { Auth } from "@prismshadow/penguin-library-auth";

/**
 * What the runtime process holds after boot: the capabilities it owns for the process
 * lifetime, and the module tree the platform built over them (src/modules). There is no
 * flat bag of services here any more — a module names what it needs in its manifest.
 */
export interface ServerBoot {
  config: ServerConfig;
  db: DatabaseSync;
  channels: ChannelHub;
  hmr: ServerHmrHost;
  /** The frozen operations over `hmr` (packages/hmr's main.ts): the seam and the upgrade route drive it, nothing drives the host directly. */
  control: Hmr<PlatformApi>;
  desktop: DesktopService;
  /** The desktop link: the WebSocket a desktop shell opens to this server (index.ts serves it). */
  desktopLink: DesktopLink;
  /**
   * The current platform instance: re-pointed by the replace hooks at every push. The
   * instance outlives an App re-assembly (a plugin change rebuilds the tree INSIDE it, see
   * hmr/platform.ts), which is why `tree` is derived from it on every read rather than held.
   */
  instance: Instance<PlatformApi>;
  /** The host's frames as state; index.ts wires them to the desktop link. */
  shellFrames: ShellFrames;
  /**
   * The tree the running App serves — read through `instance` each time, so a plugin
   * change's re-assembly is seen without any push. A generation that has no tree to answer
   * with (a bare kernel, a swap mid-flight) keeps the last one resolved, as createApp's
   * per-node resolvers do.
   */
  readonly tree: ModuleTree;
}

/** The boot's tree accessor: the instance's business tree of the moment, the last known one while it has none. */
function liveTree(boot: Omit<ServerBoot, "tree">, initial: ModuleTree): ServerBoot {
  let last = initial;
  return Object.defineProperty(boot, "tree", {
    enumerable: true,
    get(): ModuleTree {
      const next =
        typeof boot.instance.api.business === "function" ? boot.instance.api.business() : null;
      if (next !== null) last = next;
      return last;
    },
  }) as ServerBoot;
}

/**
 * Assemble the runtime core, publish its capabilities, boot the platform (which builds
 * the business surface — see app.ts), and return the merged view. Shared
 * by production and tests; tests pass dbPath=":memory:" and a temp root.
 *
 * `plugins` is what index.ts's loadPlugins shim imported — handed in rather than registered
 * by the caller because the platform boots inside this function, and everything it claims has
 * to be in the registry first. The platform builds its own host from the Projects' closure
 * either way (loadPluginHost); this only lets it reuse objects already imported, and lets a
 * platform older than that move find a host at all.
 *
 * `testPlugins` is the other half of that: entries a TEST stands up in process, which no
 * closure could name because they were never on disk. Kept apart from the line above so the
 * production path stays "what the Projects ask for, imported", with no way for a fake to
 * enter it.
 */
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Installed `app-plugins/` directory owned by this host (`dist/app-plugins/`). */
function defaultAppPluginsDir(): string {
  const serverDir = serverPackageDir();
  if (serverDir !== null) return path.join(serverDir, "dist", APP_PLUGINS_DIR);
  const sibling = path.join(APP_DIR, APP_PLUGINS_DIR);
  return fs.existsSync(sibling) ? sibling : path.join(APP_DIR, "..", "plugins", APP_PLUGINS_DIR);
}

export async function bootAppDeps(
  config: ServerConfig,
  replacements: Replacements = [],
  plugins?: PluginHost,
  testPlugins?: PluginHost,
  host?: ServerHmrHost,
  control?: Hmr<PlatformApi>,
  appPluginsDir?: string,
  appPluginsOptions?: Pick<
    AppPluginsRoot,
    "required" | "allowCoreBoot" | "coreOnly" | "onboardingPlugins"
  >,
): Promise<ServerBoot> {
  const db = openDatabase(config.dbPath);
  const ownedHmr = host === undefined;
  let hmr: ServerHmrHost | undefined = host;
  let channels: ChannelHub | undefined;
  const unregisters: Array<() => void> = [];
  let pluginsCommitted = false;

  try {
    const usersRepo = wire(UsersRepo, { db: db });

    // Hoisted above the services so its registry can be populated before anything boots
    // against it. index.ts builds both and hands them in (hmrMain owns them there); a test
    // that boots without an entry gets the same pair here.
    const activeHmr = (hmr ??= new HmrHost<PlatformApi>(config.root, packagedPlatform));
    // The default replace does what index.ts's does: point the boot at the new generation's
    // instance, so what createApp resolves from `boot.tree` is the current generation's.
    let booted: ServerBoot | null = null;
    const ctl =
      control ??
      hmrControl(activeHmr, (instance) => {
        if (booted !== null) booted.instance = instance;
      });

    // Channel idle reclamation must skip active Sessions, but "is this session busy" is a
    // business question: the App installs the answer itself via setActivityProbe at every
    // create (see hmr/platform.ts) — ordinary use of the claimed capability, re-installed
    // by each generation. Until the first App boots, nothing is active.
    const activeChannels = (channels = new ChannelHub());

    // Authentication itself is business behaviour and is built per App (buildAppDeps), so a
    // change to it ships by push. Only the values that must survive a push live out here.
    const authState = newAuthRuntimeState();

    // Local API token: minted per boot, persisted at <root>/api-token (0600) and published on
    // the runtime auth state, so authMiddleware accepts it as the admin for this process's
    // whole life — across hot swaps too, since the App that verifies it is rebuilt but the
    // file on disk is not rewritten. Local filesystem access to the data root is admin
    // authority (the reset-admin-password rule); see auth/api-token.ts.
    const apiToken = mintApiToken();
    storeApiToken(config.root, apiToken);
    authState.apiToken = apiToken;

    // Install identity: minted here so a root gets its name the first time it is used rather
    // than on the first browser request, which keeps `<root>/install-id` alongside the other
    // files a boot creates and makes the id observable to the CLI and to tests. The return
    // value is deliberately unused — GET /api/install re-reads the file per request (see
    // http/routes/install.ts); this call exists for the minting side effect. Nothing fails
    // when it cannot be persisted: the browser then simply never sweeps.
    ensureInstallId(config.root);

    // The `penguin` an Agent's commands resolve: this harness's own CLI, written into the
    // data root for every Session to put at the front of PATH (see services/cli-shim.ts).
    // Here rather than per App, for the same reason the two above are: it is a fact about
    // this PROCESS's installation, and a hot-pushed platform — compiled somewhere else
    // entirely — has no way to work out where the CLI it should point at lives.
    // Pre-boot, so the Log mechanism is not up yet: a ConsoleLog replacement (the double a
    // test hands the tree) is honoured here too, and the process's own console otherwise.
    const logDouble = replacements.find(([cls]) => cls === ConsoleLog)?.[1] as Log | undefined;
    const shimLog = (line: string): void => (logDouble ?? new ConsoleLog()).line(line);
    // Which entry `penguin` is, answered once by the shared procedure rather than privately
    // here: this server's own entry — the record decides only whether a pushed bundle rides
    // with it. Asked pre-boot for the same reason the shim is written pre-boot — it describes
    // this installation, not a state a push can change under a running App.
    const ownCli = {
      entry: config.cliEntry ?? null,
      execArgs: config.cliLaunch?.execArgs ?? [],
      unavailable: config.cliLaunch?.unavailable ?? null,
    };
    const resolvedCli =
      ownCli.entry === null
        ? null
        : await resolveCli({ callerEntry: ownCli.entry, root: config.root });
    const shimDecision = shimFromResolution(ownCli, resolvedCli);
    const shim = ensureCliShim(config.root, shimDecision.entry, {
      execArgs: shimDecision.execArgs,
      unavailable: shimDecision.unavailable,
      dbPath: config.dbPath,
    });
    if (shim.kind === "written") {
      // The whole command the shim runs, loader included, and the answer it ran under.
      const command = [...shim.execArgs, shim.entry].join(" ");
      shimLog(
        `Agent CLI: ${path.join(shim.dir, "penguin")} -> ${command} (${shimDecision.answerName})`,
      );
    } else if (shim.kind === "stub") {
      shimLog(
        `Agent CLI: this checkout's CLI cannot run, so ${path.join(shim.dir, "penguin")} says why ` +
          `instead of running another installation's: ${shim.detail}`,
      );
    } else if (shim.kind === "absent") {
      shimLog(
        "Agent CLI: no CLI entry found; commands an Agent runs resolve `penguin` on their own PATH.",
      );
    } else {
      console.warn(`[server] could not write the penguin CLI shim: ${shim.detail}`);
    }

    // What buildAppDeps claims (see hmr/capabilities.ts) — every entry must be in place before
    // ensure() below performs the first boot. The interface descriptor leads: it is what a
    // bundle's handshake reads before trusting any of the rest.
    unregisters.push(activeHmr.resources.register(HMR_INTERFACES_RESOURCE_ID, HMR_INTERFACES));
    unregisters.push(activeHmr.resources.register(HMR_CONFIG_RESOURCE_ID, config));
    unregisters.push(activeHmr.resources.register(HMR_DB_RESOURCE_ID, db));
    unregisters.push(activeHmr.resources.register(HMR_AUTH_STATE_RESOURCE_ID, authState));
    unregisters.push(activeHmr.resources.register(HMR_CHANNELS_RESOURCE_ID, activeChannels));
    unregisters.push(activeHmr.resources.register(HMR_PROXY_RESOURCE_ID, applyProxySettings));
    unregisters.push(activeHmr.resources.register(HMR_HOST_RESOURCE_ID, activeHmr));
    unregisters.push(activeHmr.resources.register(HMR_CONTROL_RESOURCE_ID, ctl));
    unregisters.push(activeHmr.resources.register(HMR_OVERRIDES_RESOURCE_ID, replacements));
    // Every server has the desktop service and its link, whoever started it: a desktop shell
    // links to it like any client (desktop-link.ts). The older slot stays published as null so a
    // platform pushed before the link runs as a plain server (see HMR_DESKTOP_RESOURCE_ID).
    const desktop = new DesktopService();
    unregisters.push(activeHmr.resources.register(HMR_DESKTOP_LINK_RESOURCE_ID, desktop));
    unregisters.push(activeHmr.resources.register(HMR_DESKTOP_RESOURCE_ID, null));
    const shellFrames = newShellFrames();
    unregisters.push(activeHmr.resources.register(HMR_SHELL_FRAMES_RESOURCE_ID, shellFrames));
    const desktopLink = new DesktopLink(
      desktop,
      (line) => console.log(line),
      () => {
        shellFrames.hostCommands = null;
      },
    );
    // The shell relay rides the link: wired once, here, whoever started this server; a shell
    // linking or leaving later is the link's business.
    wireShellUpdatePort(desktop, desktopLink, shellFrames);
    publishDesktopLink(desktopLink);
    // The registry sweep only STARTS plugin disposal (its disposers are sync) — the
    // fallback for exit paths that skip the graceful shutdown. The graceful path awaits
    // host.dispose() itself, bounded (index.ts); dispose is idempotent, so both may fire.
    // Guarded by `pluginsCommitted` so a failed boot never disposes a borrowed PluginHost.
    if (plugins !== undefined) {
      unregisters.push(
        activeHmr.resources.register(PLUGINS_RESOURCE_ID, plugins, () => {
          if (pluginsCommitted) void plugins.dispose();
        }),
      );
    }
    if (testPlugins !== undefined) {
      unregisters.push(activeHmr.resources.register(HMR_TEST_PLUGINS_RESOURCE_ID, testPlugins));
    }
    const hostAppPluginsDir = defaultAppPluginsDir();
    const appPlugins: AppPluginsRoot = {
      dir: appPluginsDir ?? hostAppPluginsDir,
      required:
        appPluginsOptions?.required ??
        (fs.existsSync(path.join(hostAppPluginsDir, "package.json"))
          ? readAppPluginNames(hostAppPluginsDir)
          : []),
      ...(appPluginsOptions?.allowCoreBoot !== undefined
        ? { allowCoreBoot: appPluginsOptions.allowCoreBoot }
        : {}),
      ...(appPluginsOptions?.coreOnly !== undefined
        ? { coreOnly: appPluginsOptions.coreOnly }
        : {}),
      ...(appPluginsOptions?.onboardingPlugins !== undefined
        ? { onboardingPlugins: appPluginsOptions.onboardingPlugins }
        : {}),
    };
    unregisters.push(activeHmr.resources.register(APP_PLUGINS_DIR_RESOURCE_ID, appPlugins));

    // Boot the platform now rather than on the first request: the business surface —
    // services, routes, the scheduler — is assembled inside its create(). The check reads
    // the in-process api member, not a registry entry: the instance IS the current App.
    const instance = await activeHmr.ensure();
    const tree = instance.api.business();
    if (tree === null) {
      throw new Error("the packaged platform built no business surface");
    }
    // Callers that outlive swaps (index.ts, the runtime app) may only touch the swap-stable
    // members: the runtime singletons published above, and `tree` — which follows the
    // instance of the moment, so a re-assembly (a plugin change, no push) is never missed.
    // Per-request business dispatch rides the seam.
    booted = liveTree(
      {
        config,
        db,
        channels: activeChannels,
        hmr: activeHmr,
        control: ctl,
        desktop,
        desktopLink,
        instance,
        shellFrames,
      },
      tree,
    );
    pluginsCommitted = true;
    return booted;
  } catch (err) {
    if (ownedHmr && hmr !== undefined) {
      try {
        hmr.dispose();
      } catch {
        // Preserve the original boot error while tearing down locally owned HMR state.
      }
    } else {
      for (const unregister of unregisters.reverse()) {
        try {
          unregister();
        } catch {
          // Best-effort removal of registrations placed on a borrowed host.
        }
      }
    }
    if (channels !== undefined) {
      try {
        channels.dispose();
      } catch {
        // Preserve the original boot error while tearing down locally owned channels.
      }
    }
    try {
      db.close();
    } catch {
      // Preserve the original boot error while closing the locally opened database.
    }
    throw err;
  }
}

/**
 * The layer's log handle: whichever platform is current writes the line, and the console
 * does before there is one. Resolved per line through the host, so a swap changes where the
 * lines go without the layer holding any generation's object.
 */
export function platformLog(hmr: ServerHmrHost): (line: string) => void {
  return (line) => {
    void hmr
      .ensure()
      .then((instance) => {
        if (typeof instance.api.log === "function") instance.api.log(line);
        else console.log(line);
      })
      .catch(() => console.log(line));
  };
}

/** Assembles the Hono app (does not listen on a port). */
export function createApp(boot: ServerBoot): Hono<AppEnv> {
  // Resolved on use, from the CURRENT generation's tree — the entry's replace hook points
  // `boot.tree` at each new one — so a node is never the first generation's for the life
  // of the process. A generation that has no tree to resolve from (a pushed fixture, a
  // bare kernel, a tree mid-dispose) keeps the last one resolved, as a captured node did.
  const current = <T>(resolve: () => T): (() => T) => {
    let last = resolve();
    return () => {
      try {
        last = resolve();
      } catch {
        // The tree is mid-swap or belongs to a generation without one: the last node stands.
      }
      return last;
    };
  };
  const optionalCurrent = <T>(resolve: () => T): (() => T | undefined) => {
    let last: T | undefined;
    try {
      last = resolve();
    } catch {
      // Optional in minimal core boot; resolves once the module is mounted on reassemble.
    }
    return () => {
      try {
        last = resolve();
      } catch {
        // The tree is mid-swap or belongs to a generation without one: the last node stands.
      }
      return last;
    };
  };
  const errors = optionalCurrent(() => boot.tree.api<Errors>("ObservabilityModule", "Errors"));
  const log = platformLog(boot.hmr);
  const settings = optionalCurrent(() => boot.tree.api<Settings>("SettingsModule", "Settings"));
  const access = optionalCurrent(() => boot.tree.api<Access>("ProjectsModule", "Access"));
  const authService = current(() => boot.tree.api<Auth>("IdentityModule", "Auth"));
  // The HTTP surface's group was renamed (ApiModule → HttpCoreModule, the split into thin
  // domain modules). A generation on either side of the rename answers: the current name
  // first, the old one for a generation restored from a push that predates it — an
  // installed runtime reads this generation through the platform's ApiModule alias the
  // same way. The whole two-step resolves inside the fallback `try`, so a tree mid-swap
  // keeps the last surface resolved, as every other node here does.
  let lastHttp: Partial<Pick<Http, "ownOrigin">> = {};
  const resolveHttp = (): Partial<Pick<Http, "ownOrigin">> => {
    try {
      return boot.tree.api<Partial<Pick<Http, "ownOrigin">>>("HttpCoreModule", "Http");
    } catch {
      return boot.tree.api<Partial<Pick<Http, "ownOrigin">>>("ApiModule", "Http");
    }
  };
  try {
    lastHttp = resolveHttp();
  } catch {
    // Pre-boot or stub with neither name: legacyOwnOrigin answers until a surface resolves.
  }
  const http = (): Partial<Pick<Http, "ownOrigin">> => {
    try {
      lastHttp = resolveHttp();
    } catch {
      // Mid-swap: retain the last resolved surface instead of discarding its policy.
    }
    return lastHttp;
  };
  const ownOrigin = (path: string): boolean => {
    const surface = http();
    return typeof surface.ownOrigin === "function"
      ? surface.ownOrigin(path)
      : legacyOwnOrigin(path);
  };
  const deps = {
    config: boot.config,
    desktop: boot.desktop,
    shellFrames: boot.shellFrames,
    get authService() {
      return authService();
    },
    hmr: boot.hmr,
    control: boot.control,
    channels: boot.channels,
  };
  const app = new Hono<AppEnv>();

  // Error recording is layered in a lambda wrapping onError: handleError stays a
  // pure function with unchanged behavior (HttpError is mapped as-is, unknown
  // exceptions are logged with a stack trace and collapsed to 500), and recording
  // to the DB is just a side-effect layered on top.
  app.onError((err, c) => {
    const errRecorder = errors();
    if (errRecorder) {
      const acc = access();
      const projectId = acc ? attributedProjectId(c, { access: acc }) : undefined;
      errRecorder.record({
        source: "http",
        err,
        ...(projectId !== undefined ? { ctx: { projectId } } : {}),
      });
    }
    return handleError(err, c);
  });
  app.notFound((c) => c.json(errorBody("not_found", "Endpoint does not exist."), 404));

  // Request logging: a minimal one-liner (method path status ms).
  app.use("*", async (c, next) => {
    const start = performance.now();
    await next();
    const ms = Math.round(performance.now() - start);
    log(`${c.req.method} ${c.req.path} ${c.res.status} ${ms}ms`);
  });

  // An event stream's socket that sends nothing for STREAM_IDLE_MS is destroyed (Node lets the
  // first expiry pass while a write is pending, so a stuck write is cut within two). A live
  // stream pings every 20 s; it goes that quiet only when its peer stopped reading and a write
  // never completes, and then only the socket can end it: the stream's own close queues behind
  // that write. The abort runs the stream's teardown. Only the host holds the socket (`c.env`,
  // passed by index.ts), hence here.
  app.use("*", async (c, next) => {
    await next();
    const socket = (c.env as Partial<HttpBindings> | undefined)?.incoming?.socket;
    if (socket && c.res.headers.get("content-type")?.startsWith("text/event-stream")) {
      socket.setTimeout(STREAM_IDLE_MS, () => socket.destroy());
    }
  });

  // Canonical-host guard (loopback binds only): the App is served on one loopback name and
  // previews on its counterpart, but the SAME process answers on both. Without this, Agent-
  // written preview HTML on the preview host could call /api same-origin and — if a session
  // cookie had ever been set on that host — act as the user. So the preview host serves ONLY
  // /preview/*: /api answers 401 (it never sets or honors a cookie there, closing both the
  // login and the stale-cookie paths), and everything else 302s to the canonical App host.
  // Off when PENGUIN_PREVIEW_ORIGIN is set: previews then
  // use that origin rather than the loopback counterpart, so 127.0.0.1 is an ordinary App
  // access point and must not be locked down — deployments enforce the equivalent at the
  // reverse proxy (route only /preview/* to the App on the preview origin).
  const previewRoles = deps.config.previewOrigin ? null : loopbackHostRoles(deps.config.host);
  if (previewRoles) {
    app.use("*", async (c, next) => {
      const host = hostOnly(requestAuthority(c.req.url, c.req.header("host"))).toLowerCase();
      if (host === previewRoles.preview && !c.req.path.startsWith("/preview/")) {
        if (c.req.path.startsWith("/api/")) {
          throw new HttpError(401, "unauthorized", "The API is not served on the preview host.");
        }
        const url = new URL(c.req.url);
        url.hostname = previewRoles.app;
        return c.redirect(url.toString(), 302);
      }
      await next();
    });
  }

  // API common defenses: request body size cap (20MB) and write-request Content-Type (one of the CSRF MVP defenses).
  //
  // The cap has to be measured, not read: a chunked request carries no `content-length` at all,
  // so a header check alone passes a body of any size — the sinks behind it (task input images,
  // file attachments, Trace import) then decode whatever arrives. hono's bodyLimit keeps the
  // header fast path when the length is declared and otherwise counts bytes off the stream,
  // aborting the moment the total crosses the cap.
  //
  // The cap is DERIVED from the admin-settable attachment budget rather than fixed, because the
  // two must not disagree in either direction: a cap below the budget would reject a request whose
  // every attachment was individually legal (and with a body-shaped error, not a size-shaped one),
  // while a cap permanently sized for the largest budget an admin *could* set would keep accepting
  // 300MB bodies on a server whose limits were left at 10MB. It is re-derived per request, so an
  // admin's change takes effect immediately; the middleware itself is memoized on the resulting
  // size so the steady state allocates nothing.
  //
  // The Agent API is called from browsers too: its CORS header (amsp/cors.ts) has to reach these
  // two refusals, which answer before its group runs, or a caller reads a CORS failure, not the code.
  app.use(`${AMSP_PREFIX}/*`, amspAllowOrigin);
  let capped: { size: number; mw: MiddlewareHandler } | null = null;
  app.use("/api/*", (c, next) => {
    // The liveness probe carries no body and must answer even while the settings store is
    // broken — deriving the cap reads it, so the probe skips the cap entirely.
    if (c.req.method === "GET" && c.req.path === "/api/health") return next();
    // An Agent package is uploaded raw, under the package cap rather than the attachment budget.
    const size = isAgentImport(c.req.method, c.req.path)
      ? MAX_PACKAGE_BYTES
      : bodyLimitBytes(
          settings()?.getAttachmentLimitsMb() ?? {
            attachmentMaxMb: DEFAULT_ATTACHMENT_MAX_MB,
            attachmentTotalMb: DEFAULT_ATTACHMENT_TOTAL_MB,
          },
        );
    if (capped === null || capped.size !== size) {
      capped = {
        size,
        mw: bodyLimit({
          maxSize: size,
          // Its default is a bare text/plain 413; throw the App's own error instead so the
          // response stays the documented `payload_too_large` body that every client handles.
          onError: () => {
            throw new HttpError(
              413,
              "payload_too_large",
              `Request body exceeds the ${Math.floor(size / (1024 * 1024))}MB limit.`,
            );
          },
        }),
      };
    }
    return capped.mw(c, next);
  });
  // The route groups that judge their callers' origin themselves are the current generation's
  // to name (`origin: "own"`, Http.ownOrigin); one pushed before it could name them has the
  // pairing route exempted by its path, as before (hmr/legacy-browser.ts).
  app.use("/api/*", sameOriginWrites(originRule(deps.config), ownOrigin));
  app.use("/api/*", jsonOnlyWrites(originRule(deps.config)));

  // THE seam: every route is one the platform may take over by push — the upgrade channel
  // included, which the platform declares and contributes like any other group
  // (hmr/routes.ts; a generation without it is refused before commit, see packages/hmr's
  // admitsUpgradeRoute). Declining costs one property read and lands on the layer's own
  // tail below, which is what a platform without an `http` handler does.
  app.use("*", platformHttpSeam(deps.control));

  // Every route but /api/hmr is the platform's, served through the seam above. What follows
  // is the layer's own tail: static hosting and the SPA fallback.

  // Static hosting (production): serves the frontend build output with SPA fallback to
  // index.html. The source resolves per request — the hot host can point it at a
  // freshly pushed/restored web dist (in memory) without a restart; when nothing has
  // been pushed, it falls back to the configured webDist. `hmr.ensure()` is awaited
  // FIRST: web is only restored from harness.json as part of the platform+cli+web
  // version's lazy first boot (see HmrHost.restore()), which nothing else here
  // triggers — without this, a request landing right after a restart (before any
  // /api/hmr/* call warms the host up) would miss a restored version entirely and
  // silently fall back to the packaged webDist.
  registerStaticRoutes(
    app,
    async () => {
      await deps.hmr.ensure();
      return deps.hmr.resolveWebSource() ?? { kind: "dir", dir: deps.config.webDist };
    },
    () => pluginHostFrom(deps.hmr.resources),
    path.join(deps.config.root, ".cache", "plugin-web"),
  );

  return app;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Where registerStaticRoutes reads a request's bytes from, resolved fresh per request. */
export type WebSource = { kind: "mem"; files: Map<string, Buffer> } | { kind: "dir"; dir: string };

/**
 * The SPA's caching contract, without which a hot-pushed web is invisible to returning
 * clients until they happen to hard-refresh:
 *
 * - Vite's `assets/*` files are content-hashed, so their bytes can never change under
 *   their name → cache forever, never revalidate.
 * - Everything else — `index.html` above all, including every SPA-fallback answer — must
 *   revalidate on each navigation (`no-cache` means "store, but ask first"), and the ETag
 *   makes that ask a 304 instead of a re-download. A web push changes the ETag, so the
 *   very next load anywhere picks the new app up.
 */
function cacheControlFor(servedPath: string): string {
  if (servedPath === "assets/modules.json") return "no-cache";
  return servedPath.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache";
}

/** Content ETags for the in-memory dist, computed once per Buffer (pushes swap the Buffers). */
const memEtags = new WeakMap<Buffer, string>();

function etagOfBuffer(content: Buffer): string {
  let etag = memEtags.get(content);
  if (etag === undefined) {
    etag = `"${createHash("sha256").update(content).digest("base64url").slice(0, 16)}"`;
    memEtags.set(content, etag);
  }
  return etag;
}

/**
 * Whether `If-None-Match` claims this exact representation, per RFC 9110's rules rather than
 * by string equality — both of which a real deployment hits:
 *
 * - It is a LIST. A client holding several validators sends `"a", "b"`.
 * - Comparison is WEAK, so `W/"x"` and `"x"` are the same tag. A proxy that re-encodes a
 *   response (nginx's gzip module is the common one) downgrades a strong ETag to weak on the
 *   way out, and the client sends back what it was given.
 *
 * Getting this wrong costs only 304s — the bytes are still correct — which is exactly why it
 * would never be noticed, and why it is worth a few lines rather than a string compare.
 */
function ifNoneMatchHits(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  const bare = (tag: string) => tag.trim().replace(/^W\//, "");
  // `*` means "any current representation": for a resource that exists, that is a match.
  if (header.trim() === "*") return true;
  const want = bare(etag);
  return header.split(",").some((tag) => bare(tag) === want);
}

/**
 * Extensions worth compressing. Everything absent is either already compressed (png, woff2,
 * ico) or too small for the round trip to pay for the CPU — recompressing a PNG spends time
 * to make the response slightly larger.
 */
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".map", ".txt"]);

/**
 * Below this, compression is not worth doing: a few hundred bytes rarely shrink past the
 * gzip header, and the transfer was never the cost at that size.
 */
const COMPRESS_MIN_BYTES = 1024;

/**
 * The best encoding this client accepts, or null for none.
 *
 * Brotli first — on the app bundle it is meaningfully smaller than gzip, and everything that
 * speaks it also speaks gzip, so the fallback is free. Parsed rather than substring-matched
 * because `q=0` means REFUSED: a client that sends `gzip;q=0` is saying "not gzip", and a
 * naive `includes("gzip")` reads that as consent and returns bytes it cannot decode.
 */
function pickEncoding(header: string | undefined): "br" | "gzip" | null {
  if (header === undefined) return null;
  const accepted = new Set<string>();
  for (const part of header.split(",")) {
    const [rawToken, ...params] = part.split(";");
    const token = (rawToken ?? "").trim().toLowerCase();
    const q = params.map((p) => /^\s*q=([0-9.]+)\s*$/i.exec(p)).find((m) => m !== null)?.[1];
    if (q !== undefined && Number.parseFloat(q) === 0) continue;
    accepted.add(token);
  }
  if (accepted.has("br")) return "br";
  if (accepted.has("gzip")) return "gzip";
  return null;
}

/**
 * Compressed bodies, keyed by `<encoding> <etag>` — the ETag already identifies one exact
 * representation, so it is the only key this needs, and it changes when the bytes do.
 *
 * Cached because the alternative is compressing the same 1.2 MB bundle on every page load.
 * Bounded and insertion-ordered (oldest evicted first): a dist is tens of files, but a hot
 * push replaces all of them, and nothing should grow without a ceiling across a long uptime.
 */
const COMPRESSED_CACHE_ENTRIES = 128;
const compressedCache = new Map<string, Buffer>();

function compressedBody(content: Buffer, encoding: "br" | "gzip", etag: string): Buffer {
  const key = `${encoding} ${etag}`;
  const hit = compressedCache.get(key);
  if (hit !== undefined) return hit;
  const body =
    encoding === "br"
      ? zlib.brotliCompressSync(content, {
          params: {
            // Text mode and the real size let brotli pick its window; quality 5 is the knee
            // of the curve — near-max ratio for a fraction of the time of 11, which on a
            // megabyte is the difference between imperceptible and a visible stall.
            [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
            [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: content.byteLength,
          },
        })
      : zlib.gzipSync(content, { level: 6 });
  if (compressedCache.size >= COMPRESSED_CACHE_ENTRIES) {
    const oldest = compressedCache.keys().next();
    if (!oldest.done) compressedCache.delete(oldest.value);
  }
  compressedCache.set(key, body);
  return body;
}

/** The static response for one resolved file: 304 on an ETag match, the bytes otherwise. */
function staticResponse(
  c: Context<AppEnv>,
  content: Buffer,
  servedPath: string,
  etag: string,
): Response {
  const ext = path.extname(servedPath).toLowerCase();
  const mayCompress = COMPRESSIBLE.has(ext) && content.byteLength >= COMPRESS_MIN_BYTES;
  // Chosen BEFORE the 304, because it decides which representation is being talked about —
  // and a 304 has to carry the validator of the one the client would have got.
  const encoding = mayCompress ? pickEncoding(c.req.header("accept-encoding")) : null;
  // Weakened when compressed, as a re-encoding proxy would: those bytes are a different
  // representation of the same thing, and a weak validator is exactly the claim "equivalent,
  // not identical". Revalidation matches either spelling — ifNoneMatchHits compares weakly.
  const responseEtag = encoding !== null && !etag.startsWith("W/") ? `W/${etag}` : etag;
  const headers: Record<string, string> = {
    "Cache-Control": cacheControlFor(servedPath),
    ETag: responseEtag,
  };
  // The page's own policy (@prismshadow/penguin-library-http/page-csp), on HTML only: a header governs the document it
  // arrives with, and the scripts, stylesheets and fonts are not documents. On the 304 too: a
  // revalidation updates the stored response's headers, so a shell cached before the policy
  // existed picks it up without a re-download.
  if (ext === ".html") headers["Content-Security-Policy"] = WEB_APP_CSP;
  // Announced whenever the answer COULD have varied — on the 304 too, and even when this
  // particular client took no encoding: a shared cache keys on what the header says, so
  // leaving it off is how one client's gzip reaches another that cannot read it.
  if (mayCompress) headers["Vary"] = "Accept-Encoding";
  if (ifNoneMatchHits(c.req.header("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers });
  }
  headers["Content-Type"] = CONTENT_TYPES[ext] ?? "application/octet-stream";
  if (encoding === null) {
    return new Response(new Uint8Array(content), { status: 200, headers });
  }
  headers["Content-Encoding"] = encoding;
  return new Response(new Uint8Array(compressedBody(content, encoding, etag)), {
    status: 200,
    headers,
  });
}

/**
 * Minimal static file server (avoiding an extra dependency): path traversal
 * protection + SPA fallback, over either an in-memory pushed/restored dist (the
 * hot host's primary path — no filesystem at all) or the packaged webDist
 * directory on disk. Serves the caching contract above, so pushes take effect
 * on the next navigation and hashed assets stop re-downloading.
 */
/**
 * A workbench's full-page route (`/app/<project>/<agent>/<workbench>[/<tabKey>]`) is its own
 * installable app: served through the SPA fallback (no such file exists), its index.html's
 * manifest link stops naming the main app's manifest and names the workbench's own — or, when
 * the route names a tab (a fourth segment), that tab's own manifest: one app per tab, the
 * launcher opening THAT tab. Null for every other path.
 */
function workbenchAppPage(
  reqPath: string,
  machineId?: string,
): {
  projectId: string;
  agentId: string;
  workbenchId: string;
  tabKey?: string;
  machineId?: string;
} | null {
  const m = /^\/app\/([^/]+)\/([^/]+)\/([^/]+)(?:\/([^/]+))?/.exec(reqPath);
  if (m === null) return null;
  return {
    projectId: m[1]!,
    agentId: m[2]!,
    workbenchId: m[3]!,
    ...(m[4] === undefined ? {} : { tabKey: m[4] }),
    // The machine rides the query, which the request path does not carry — the caller
    // reads it off the request and hands it in.
    ...(machineId === undefined || machineId === "" ? {} : { machineId }),
  };
}

/**
 * index.html served for a workbench's app page, with its manifest link retargeted. The
 * source link is the template's literal (`href="/manifest.webmanifest"`); when the built
 * file ever words it differently the page is passed through untouched rather than
 * half-rewritten. Other pages keep the main app's manifest.
 */
function withWorkbenchManifestLink(content: Buffer, reqPath: string, machineId?: string): Buffer {
  const page = workbenchAppPage(reqPath, machineId);
  if (page === null) return content;
  const segments = [page.projectId, page.agentId, page.workbenchId].map(encodeURIComponent);
  // `tabs/` is a literal, not a segment: only the tab key is encoded. A remote machine's
  // workbench names the machine in the query — the auth-less gate hops to it.
  const href =
    `/api/projects/${segments[0]}/agents/${segments[1]}/workbenches/${segments[2]}` +
    (page.tabKey === undefined ? "" : `/tabs/${encodeURIComponent(page.tabKey)}`) +
    "/manifest.webmanifest" +
    (page.machineId === undefined ? "" : `?machine=${encodeURIComponent(page.machineId)}`);
  const html = content.toString("utf8");
  const rewritten = html.replace('href="/manifest.webmanifest"', `href="${href}"`);
  return rewritten === html ? content : Buffer.from(rewritten, "utf8");
}

function registerStaticRoutes(
  app: Hono<AppEnv>,
  resolveSource: () => Promise<WebSource>,
  resolvePluginHost?: () => PluginHost,
  pluginWebCacheDir?: string,
): void {
  // The machine query rides the app page's URL (`/app/...?machine=<id>`) and must reach the
  // manifest-link rewrite; the request path alone does not carry it.
  const machineOf = (c: { req: { query(name: string): string | undefined } }) => {
    const machine = c.req.query("machine");
    return machine === undefined || machine === "" ? undefined : machine;
  };
  app.get("*", async (c) => {
    const reqPath = decodeURIComponent(c.req.path);
    if (reqPath.startsWith("/api/")) {
      return c.json(errorBody("not_found", "Endpoint does not exist."), 404);
    }
    if (
      resolvePluginHost !== undefined &&
      pluginWebCacheDir !== undefined &&
      (reqPath === MODULES_MANIFEST_PATH || reqPath.startsWith(`${MODULES_STATIC_PREFIX}/`))
    ) {
      const source = await resolveSource();
      const host = resolvePluginHost();
      if (reqPath === MODULES_MANIFEST_PATH) {
        const state = await getCachedPluginWebState(host, source, pluginWebCacheDir);
        const body = Buffer.from(JSON.stringify(state.manifest), "utf8");
        return staticResponse(c, body, "assets/modules.json", etagOfBuffer(body));
      }
      const parsed = parsePluginStaticPath(reqPath);
      if (parsed === null) {
        return c.json(errorBody("not_found", "Resource does not exist."), 404);
      }
      const assetFile = await resolveStaticModuleFile(
        host,
        source,
        pluginWebCacheDir,
        parsed.specifier,
        parsed.hash,
        parsed.relPath,
      );
      if (assetFile === null) {
        return c.json(errorBody("not_found", "Resource does not exist."), 404);
      }
      try {
        const content = await fsp.readFile(assetFile);
        return staticResponse(
          c,
          content,
          `assets/modules/${parsed.specifier}/${parsed.hash}/${parsed.relPath}`,
          `"${parsed.hash}:${parsed.relPath}"`,
        );
      } catch {
        return c.json(errorBody("not_found", "Resource does not exist."), 404);
      }
    }
    const rel = reqPath.replace(/^\/+/, "") || "index.html";
    // Resolved per request: the hot host may retarget it between requests.
    const source = await resolveSource();

    if (source.kind === "mem") {
      // No filesystem involved, so no traversal guard is needed: an unknown
      // key simply isn't in the map, same as a missing file on disk.
      const servedPath = source.files.has(rel) ? rel : "index.html"; // SPA fallback
      const content = source.files.get(servedPath);
      if (content === undefined) {
        return c.json(errorBody("not_found", "Resource does not exist."), 404);
      }
      const served =
        servedPath === "index.html"
          ? withWorkbenchManifestLink(content, reqPath, machineOf(c))
          : content;
      return staticResponse(c, served, servedPath, etagOfBuffer(served));
    }

    const webDist = source.dir;
    if (!fs.existsSync(webDist)) {
      return c.json(errorBody("not_found", "Resource does not exist."), 404);
    }
    const resolved = path.resolve(webDist, rel);
    // Guard against path traversal: once resolved, it must still be inside webDist.
    const base = path.resolve(webDist);
    const target =
      resolved === base || resolved.startsWith(base + path.sep)
        ? resolved
        : path.join(base, "index.html");
    let file = target;
    try {
      const stat = await fsp.stat(file);
      if (stat.isDirectory()) file = path.join(file, "index.html");
      await fsp.access(file);
    } catch {
      file = path.join(base, "index.html"); // SPA fallback
    }
    let content: Buffer;
    let mtimeMs = 0;
    try {
      // ONE handle for both, not stat-then-read: a handle names an inode, so the validator
      // is guaranteed to describe the bytes being sent. Read and stat as separate lookups
      // can straddle a file replacement and tag old bytes with a new mtime — after which
      // the client revalidates, matches, and keeps the stale copy indefinitely.
      const handle = await fsp.open(file, "r");
      try {
        mtimeMs = (await handle.stat()).mtimeMs;
        content = await handle.readFile();
      } finally {
        await handle.close();
      }
    } catch {
      return c.json(errorBody("not_found", "Resource does not exist."), 404);
    }
    const served =
      file === path.join(base, "index.html")
        ? withWorkbenchManifestLink(content, reqPath, machineOf(c))
        : content;
    // A weak size+mtime validator, the classic disk-file shape — hashing every response
    // would cost more than the 304s save. A rewritten page is where that shape lies: the
    // rewrite retargets the manifest link per workbench and per tab, so equal-length
    // rewrites of one file are different representations with the same size and mtime,
    // and a validator held for one would wrongly 304 the other. Those carry a hash of
    // the rewritten bytes instead (the same identity the in-memory branch hashes).
    const etag =
      served === content
        ? `W/"${served.byteLength}-${Math.round(mtimeMs)}"`
        : `W/"${createHash("sha256").update(served).digest("base64url").slice(0, 16)}"`;
    return staticResponse(c, served, path.relative(base, file).split(path.sep).join("/"), etag);
  });
}

// ---------------------------------------------------------------------------
// The business surface: everything below travels with the platform version.
// Called from hmr/platform.ts's create() at every App creation — see the module doc.
// ---------------------------------------------------------------------------

/**
 * Assembles the business service graph over the claimed runtime capabilities.
 *
 * The db handle, auth service, channel hub, config object and hmr host come from the
 * claim — one live instance per process, shared with the runtime. Everything else is
 * built fresh per App, which is exactly what makes it hot-swappable.
 */
