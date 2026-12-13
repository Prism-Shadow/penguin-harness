/**
 * Standalone L1Root assembly — composes ONLY L0 (`core`) + the 8 L1 packages:
 *   db, events, net, scope, setting, auth, http, plugin-host.
 *
 * ZERO imports from L2 (`peer`, `bootstrap`), L3 (`project`, `session`, `agent`, `workbench`,
 * `messaging`, `trace`, `model`, `observability`, `terminal`, `sandbox`, `workspace`), or
 * L3 (`remote`, `organization`, `plugin`, `platform`).
 *
 * Used by the Phase 6 cold-boot acceptance gate (and future minimal L1 profiles) to prove
 * that L0 + L1 form a closed, self-hosting HTTP + Auth + Events + Scope + Settings +
 * OutboundProxy + PluginHost server.
 */
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { getRequestListener } from "@hono/node-server";
import { SystemClock } from "@prismshadow/penguin-core/clock";
import {
  Bind,
  bootModules,
  Component,
  Lifecycle,
  LifecycleModule,
  Module,
  moduleDefOf,
  type IfaceTable,
  type Manifest,
  type ModuleClass,
  type ModuleDef,
  type ModuleTree,
  type Resources,
  type StartupHook,
  Use,
} from "@prismshadow/penguin-core/kernel";
import { ConsoleLog } from "@prismshadow/penguin-core/log";
import { DbModule } from "@prismshadow/penguin-library-db";
import { DefaultEventHub, EventHubModule } from "@prismshadow/penguin-library-events";
import { OutboundProxyModule, type ProxySettings } from "@prismshadow/penguin-library-net/proxy";
import {
  DataRootModule,
  ScopeModule,
  ScopeNodesRepo,
  ScopeSchema,
  ServerIdentityModule,
} from "@prismshadow/penguin-library-scope";
import { ServerSettingsRepo } from "@prismshadow/penguin-library-setting/repos/server-settings";
import { UiPrefsRepo } from "@prismshadow/penguin-library-setting/repos/ui-prefs";
import { SettingsSchema } from "@prismshadow/penguin-library-setting/schema";
import {
  AuthCoreModule,
  AuthModule,
  FirstAdmin,
  type AuthOptions,
} from "@prismshadow/penguin-library-auth/module";
import { PasswordHasher, ScryptHasher } from "@prismshadow/penguin-library-auth/password";
import {
  AuthRuntimeStateModule,
  newAuthRuntimeState,
} from "@prismshadow/penguin-library-auth/runtime-state";
import { AuthSchema } from "@prismshadow/penguin-library-auth/schema";
import { Http, HttpModule, type HttpOptions } from "@prismshadow/penguin-library-http/http-module";
import {
  LocalEndpointModule,
  MutableLocalEndpoint,
} from "@prismshadow/penguin-library-http/local-endpoint";
import { PluginHost } from "@prismshadow/penguin-library-plugin-host/host";
import { PluginLibraryModule } from "@prismshadow/penguin-library-plugin-host/library-module";
import {
  AppReassembly,
  type ReassemblyChange,
} from "@prismshadow/penguin-library-plugin-host/reassembly";
import { bootWithoutUnsatisfied } from "@prismshadow/penguin-library-plugin-host/unsatisfied";

@Component({
  contributes: {
    "LifecycleModule.startup": [{ id: "l1.seed-admin", label: "seed first admin", order: 10 }],
  },
})
export class L1AdminStartup {
  @Use() private readonly firstAdmin!: FirstAdmin;
  @Bind("l1.seed-admin") hook!: StartupHook;

  setup() {
    this.hook = {
      run: async () => {
        await this.firstAdmin.seedAdmin();
      },
    };
  }
}

@Module({
  children: [
    // L0 primitives
    SystemClock,
    ConsoleLog,
    LifecycleModule,
    // L1 DB schemas (zero-@Use(Db) contributors before DbModule)
    AuthSchema,
    SettingsSchema,
    ScopeSchema,
    // L1 storage & scope
    DbModule,
    DataRootModule,
    ServerIdentityModule,
    ScopeNodesRepo,
    ScopeModule,
    // L1 events & net
    EventHubModule,
    OutboundProxyModule,
    // L1 settings & auth
    ServerSettingsRepo,
    UiPrefsRepo,
    ScryptHasher,
    AuthRuntimeStateModule,
    AuthCoreModule,
    AuthModule,
    // L1 plugin host
    AppReassembly,
    PluginLibraryModule,
    // L1 HTTP surface
    LocalEndpointModule,
    L1AdminStartup,
    HttpModule,
  ],
})
export class L1Root {}

export interface L1ServerOptions {
  readonly root: string;
  readonly dbPath?: string;
  readonly host?: string;
  readonly port?: number;
  readonly ifaces: IfaceTable;
  readonly manifests: Record<string, Manifest>;
  readonly authOptions?: AuthOptions;
  readonly httpOptions?: HttpOptions;
  readonly hasher?: PasswordHasher;
  readonly applyProxy?: (settings: ProxySettings) => void;
  readonly pluginHost?: () => PluginHost;
}

export interface RunningL1Server {
  readonly server: http.Server;
  readonly endpoint: MutableLocalEndpoint;
  readonly events: DefaultEventHub;
  tree: ModuleTree;
  reassemble(change?: ReassemblyChange): Promise<boolean>;
  close(): Promise<void>;
}

const NO_RESOURCES: Resources = {
  claim: () => {
    throw new Error("L1Root uses no external runtime resources");
  },
  register: () => () => {},
};

/**
 * Cold-boots a real HTTP server backed exclusively by L0 + the 8 L1 packages, supporting
 * live plugin mounting and in-process hot reassembly via {@link Reassembly}.
 */
export async function bootL1Server(options: L1ServerOptions): Promise<RunningL1Server> {
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 0;
  const endpoint = new MutableLocalEndpoint(host, requestedPort, false);
  const events = new DefaultEventHub();
  const authState = newAuthRuntimeState();
  const dbPath = options.dbPath ?? path.join(options.root, "l1.db");

  let activeTree!: ModuleTree;

  const buildDef = (
    pluginModules: readonly ModuleDef[],
    replacements?: ReadonlyMap<string, ModuleDef>,
  ) => {
    const instances = new Map<ModuleClass, object>([
      [DbModule, new DbModule({ dbPath })],
      [DataRootModule, new DataRootModule(options.root)],
      [EventHubModule, new EventHubModule(events)],
      [OutboundProxyModule, new OutboundProxyModule(options.applyProxy)],
      [AuthRuntimeStateModule, new AuthRuntimeStateModule(authState)],
      [AuthCoreModule, new AuthCoreModule(options.authOptions)],
      [LocalEndpointModule, new LocalEndpointModule(endpoint)],
      [AppReassembly, new AppReassembly(reassemble)],
      [
        HttpModule,
        new HttpModule(
          options.httpOptions ?? {
            trustProxy: false,
            previewOrigin: null,
            acceptOwnOrigin: true,
          },
        ),
      ],
    ]);
    if (options.hasher) {
      instances.set(ScryptHasher, options.hasher);
    }
    return moduleDefOf(L1Root, {
      manifests: options.manifests,
      instances,
      extra: [...pluginModules],
      replace: replacements,
    });
  };

  const bootOnce = async (): Promise<ModuleTree> => {
    const pHost = options.pluginHost?.() ?? new PluginHost();
    const mergedIfaces = pHost.ifaces(options.ifaces);
    const { tree } = await bootWithoutUnsatisfied([...pHost.entries().values()], async (sel) => {
      const def = buildDef(sel.modules, sel.replacements);
      return bootModules(def, { ifaces: mergedIfaces, resources: NO_RESOURCES });
    });
    const lifecycle = tree.api<Lifecycle>("LifecycleModule", "lifecycle");
    await lifecycle.runStartup();
    return tree;
  };

  async function reassemble(change?: ReassemblyChange): Promise<boolean> {
    if (change) await change.write();
    try {
      const next = await bootOnce();
      const prev = activeTree;
      activeTree = next;
      if (prev) {
        const prevLc = prev.api<Lifecycle>("LifecycleModule", "lifecycle");
        await prevLc.runShutdown();
        await prev.dispose();
      }
      return true;
    } catch (err) {
      if (change) await change.undo();
      throw err;
    }
  }

  activeTree = await bootOnce();

  const requestListener = getRequestListener((req) => {
    const surface = activeTree.api<Http>("HttpModule", "http");
    return surface.fetch(req);
  });

  const server = http.createServer(requestListener);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, host, () => {
      const addr = server.address() as AddressInfo | null;
      if (addr) endpoint.setBoundPort(addr.port);
      resolve();
    });
  });

  return {
    server,
    endpoint,
    events,
    get tree() {
      return activeTree;
    },
    set tree(t: ModuleTree) {
      activeTree = t;
    },
    reassemble,
    async close() {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      events.clear();
      const lc = activeTree.api<Lifecycle>("LifecycleModule", "lifecycle");
      await lc.runShutdown();
      await activeTree.dispose();
    },
  };
}
