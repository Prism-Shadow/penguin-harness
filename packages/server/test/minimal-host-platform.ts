/**
 * Test-only minimal platform bundle exercising StorageModule, auth, HTTP/HMR routes, required
 * platform plugins, and optional disk plugins without pulling in upper domain libraries.
 */
import type { DatabaseSync } from "node:sqlite";
import { useInstalledPluginPrefix } from "@prismshadow/penguin-core/plugin-host";
import {
  bootModules,
  defineIface,
  moduleDefOf,
  parseManifest,
  schema,
  type,
  type IfaceTable,
  type Impl,
  type Json,
  type ManifestTable,
  type ModuleClass,
  type ModuleDef,
  type ModuleTree,
  type Park,
} from "@prismshadow/penguin-core/kernel";
import type { Hmr, HmrHost, PlatformBundle } from "@prismshadow/penguin-hmr";
import { DbModule } from "@prismshadow/penguin-library-db";
import { DataRootModule, peekLegacyMachineId } from "@prismshadow/penguin-library-scope";
import type { AuthSessions, Users } from "@prismshadow/penguin-library-auth";
import { UsersRepo } from "@prismshadow/penguin-library-auth/repos/users";
import { AuthSessionsRepo } from "@prismshadow/penguin-library-auth/repos/auth-sessions";
import { ScryptHasher, type PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import type { AuthRuntimeState } from "@prismshadow/penguin-library-auth/runtime-state";
import { AuthService } from "@prismshadow/penguin-library-auth/service";
import type { ChannelHub } from "@prismshadow/penguin-library-http/channel";
import { PluginLibraryModule } from "@prismshadow/penguin-library-plugin/library-module";
import { loadPluginHost } from "@prismshadow/penguin-library-plugin/loader";
import { pluginsPrefix } from "@prismshadow/penguin-library-plugin/install";
import type { ServerConfig } from "../src/host-config.js";
import {
  ConsoleLog,
  RuntimeAuthState,
  RuntimeChannels,
  RuntimeConfig,
  RuntimeHmr,
  RuntimeHmrControl,
  RuntimeProxy,
  SystemClock,
  type AuthState,
  type Clock,
  type Config,
  type ProxyControl,
} from "../src/hmr/capabilities.js";
import { seamHttp } from "../src/hmr/hono-seam.js";
import { takePushSlip } from "../src/hmr/push-plugins.js";
import { HmrRoutes } from "../src/hmr/routes.js";
import { HttpModule, type Http } from "../src/http/app.js";
import type { HttpPolicy } from "../src/http/policy.js";
import { AuthRoutes } from "../src/http/routes/auth.js";
import { ensurePluginPlatformPorts } from "../src/plugin/platform-ports.js";
import { REQUIRED_PLATFORM_PLUGINS, loadPlatformPlugins } from "../src/plugin/platform-plugins.js";
import {
  bootWithComposedPlugins,
  commitComposedPlugins,
  composedPluginIfaces,
  composedPluginModules,
  logUnsatisfiedPlugins,
} from "../src/plugin/plugin-composition.js";
import { StorageModule } from "../src/storage.js";
import table from "../src/ifaces.json" with { type: "json" };

export interface MinimalHostApi extends Park {
  http(request: Request): Promise<Response | null>;
  business(): ModuleTree;
}

export interface MinimalHostShared {
  config: ServerConfig;
  db: DatabaseSync;
  channels: ChannelHub;
  proxyControl: ProxyControl;
  authState: AuthRuntimeState;
  hmr: HmrHost<MinimalHostApi>;
  hmrControl: Hmr<MinimalHostApi>;
}

export const MINIMAL_HOST_RESOURCE = "penguin.test.minimal-host";
type State = { modules?: Record<string, Json> };

const iface = defineIface<MinimalHostApi, State>({
  name: "minimal-host",
  version: 1,
  methods: ["park", "http", "business"],
  context: schema<State>(type({ "modules?": { "[string]": "unknown" } }) as never),
});

/**
 * Production manifests with `PlatformModule`-specific `from` pins cleared so the kernel resolves
 * shared modules by interface against this minimal test tree.
 */
const minimalManifests: ManifestTable = Object.fromEntries(
  Object.entries(table.modules as ManifestTable).map(([name, m]) => [
    name,
    {
      ...m,
      requires: Object.fromEntries(
        Object.entries(m.requires).map(([slot, req]) => [slot, { iface: req.iface }]),
      ),
    },
  ]),
);

const minimalAuthServiceDef: ModuleDef = {
  manifest: parseManifest({
    name: "MinimalAuthService",
    kind: "module",
    requires: {
      users: { iface: "@prismshadow/penguin-library-auth#Users" },
      authSessions: { iface: "@prismshadow/penguin-library-auth#AuthSessions" },
      state: { iface: "@prismshadow/penguin-server#AuthState" },
      config: { iface: "@prismshadow/penguin-library-http#Config" },
      clock: { iface: "@prismshadow/penguin-library-http#Clock" },
      hasher: { iface: "@prismshadow/penguin-server#PasswordHasher" },
    },
    provides: {
      service: "@prismshadow/penguin-server#AuthService",
      auth: "@prismshadow/penguin-library-auth#Auth",
    },
    contributes: {},
    children: [],
  }),
  create: (ctx) => {
    const service = new AuthService();
    Object.assign(service, {
      users: ctx.use.users as Users,
      authSessions: ctx.use.authSessions as AuthSessions,
      state: ctx.use.state as AuthState,
      config: ctx.use.config as Config,
      clock: ctx.use.clock as Clock,
      hasher: ctx.use.hasher as PasswordHasher,
    });
    service.setup();
    return { api: { service, auth: service } };
  },
};

const minimalHttpPolicyDef: ModuleDef = {
  manifest: parseManifest({
    name: "MinimalHttpPolicy",
    kind: "component",
    requires: {},
    provides: {
      HttpPolicy: "@prismshadow/penguin-server#HttpPolicy",
    },
    contributes: {},
    children: [],
  }),
  create: () => {
    const policy: HttpPolicy = {
      record(err: Error): void {
        console.error(err);
      },
      uploadLimit(): number | null {
        return null;
      },
    };
    return { api: { HttpPolicy: policy } };
  },
};

const CORE_MODULES: readonly ModuleClass[] = [
  StorageModule,
  RuntimeConfig,
  RuntimeAuthState,
  RuntimeChannels,
  RuntimeProxy,
  RuntimeHmr,
  RuntimeHmrControl,
  ConsoleLog,
  SystemClock,
  UsersRepo,
  AuthSessionsRepo,
  ScryptHasher,
  AuthRoutes,
  PluginLibraryModule,
  HmrRoutes,
  HttpModule,
];

function minimalHostTree(
  instances: Map<ModuleClass, object>,
  extra: ModuleDef[],
  replace: ReadonlyMap<string, ModuleDef>,
): ModuleDef {
  const children: ModuleDef[] = [
    ...CORE_MODULES.map((cls) =>
      moduleDefOf(cls, { manifests: minimalManifests, instances, replace }),
    ),
    minimalAuthServiceDef,
    minimalHttpPolicyDef,
    ...extra,
  ];
  return {
    manifest: parseManifest({
      name: "MinimalHostRoot",
      kind: "module",
      requires: {},
      provides: {},
      contributes: {},
      children: [...children.map((c) => c.manifest.name), "*"],
    }),
    children,
    create: () => ({ api: {} }),
  };
}

const impl: Impl<MinimalHostApi, State> = {
  async create(ctx, state) {
    const shared = ctx.resources.claim<MinimalHostShared>(MINIMAL_HOST_RESOURCE);
    if (!shared) throw new Error("No minimal host runtime");
    const { config, db, hmr } = shared;
    const instances = new Map<ModuleClass, object>([
      [DbModule, new DbModule(db)],
      [DataRootModule, new DataRootModule(config.root)],
      [RuntimeConfig, new RuntimeConfig(shared)],
      [RuntimeAuthState, new RuntimeAuthState(shared)],
      [RuntimeChannels, new RuntimeChannels(shared)],
      [RuntimeProxy, new RuntimeProxy(shared)],
      [RuntimeHmr, new RuntimeHmr(shared)],
      [RuntimeHmrControl, new RuntimeHmrControl(shared)],
    ]);

    ensurePluginPlatformPorts();
    useInstalledPluginPrefix(pluginsPrefix(config.root));

    const push = takePushSlip(ctx.resources);
    const platformPlugins = await loadPlatformPlugins(
      ctx.resources,
      REQUIRED_PLATFORM_PLUGINS,
      hmr.assetsDir(),
    );
    const machineId = peekLegacyMachineId(db);
    const plugins = await loadPluginHost(ctx.resources, config.root, hmr.assetsDir(), machineId);

    const { tree, unsatisfied } = await bootWithComposedPlugins(plugins, push, (selection) =>
      bootModules(
        minimalHostTree(
          instances,
          composedPluginModules(platformPlugins, selection),
          selection.replacements,
        ),
        {
          resources: ctx.resources,
          parked: state.modules,
          ifaces: composedPluginIfaces(table as unknown as IfaceTable, platformPlugins, plugins),
        },
      ),
    );

    logUnsatisfiedPlugins("minimal-host", unsatisfied);

    ctx.effect(() => tree.dispose());
    const http = seamHttp(tree.api<Http>("HttpModule", "http"));

    // Commit point: publish the new generation's plugin host and push status only after boot succeeds.
    commitComposedPlugins(ctx.resources, platformPlugins, plugins, unsatisfied, push);

    return {
      park: () => ({ modules: tree.park() }),
      http,
      business: () => tree,
    };
  },
};

export const hotPlatform: PlatformBundle = { id: "minimal-host", iface, impl, context: {} };
