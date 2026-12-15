import type { DatabaseSync } from "node:sqlite";
import { useInstalledPluginPrefix } from "@prismshadow/penguin-core/plugin-host";
import {
  bootModules,
  moduleDefOf,
  defineIface,
  Module,
  schema,
  type,
  type IfaceTable,
  type Impl,
  type Json,
  type ManifestTable,
  type ModuleClass,
  type ModuleTree,
  type Park,
} from "@prismshadow/penguin-core/kernel";
import type { Hmr, HmrHost, PlatformBundle } from "@prismshadow/penguin-hmr";
import { DbModule } from "@prismshadow/penguin-library-db";
import { DataRootModule, peekLegacyMachineId } from "@prismshadow/penguin-library-scope";
import { UsersRepo } from "@prismshadow/penguin-library-auth/repos/users";
import { AuthSessionsRepo } from "@prismshadow/penguin-library-auth/repos/auth-sessions";
import { ScryptHasher } from "@prismshadow/penguin-library-auth/password";
import type { AuthRuntimeState } from "@prismshadow/penguin-library-auth/runtime-state";
import { PluginLibraryModule } from "@prismshadow/penguin-library-plugin/library-module";
import { loadPluginHost } from "@prismshadow/penguin-library-plugin/loader";
import { pluginsPrefix } from "@prismshadow/penguin-library-plugin/install";
import { PLUGINS_RESOURCE_ID } from "@prismshadow/penguin-library-plugin/host";
import {
  bootWithoutUnsatisfied,
  UnsatisfiedPluginsError,
} from "@prismshadow/penguin-library-plugin/unsatisfied";
import type { UnsatisfiedPlugin } from "../api/types.js";
import type { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { ensurePluginPlatformPorts } from "../plugin/platform-ports.js";
import {
  REQUIRED_PLATFORM_PLUGINS,
  applyModuleReplacements,
  loadPlatformPlugins,
} from "../plugin/platform-plugins.js";
import type { ServerConfig } from "../config.js";
import {
  ConsoleLog,
  RuntimeAuthState,
  RuntimeChannels,
  RuntimeConfig,
  RuntimeHmr,
  RuntimeHmrControl,
  RuntimeProxy,
  SystemClock,
  type ProxyControl,
} from "../hmr/capabilities.js";
import { seamHttp } from "../hmr/hono-seam.js";
import { takePushSlip } from "../hmr/push-plugins.js";
import { HmrRoutes } from "../hmr/routes.js";
import { HttpModule, type Http } from "../http/app.js";
import { AuthRoutes } from "../http/routes/auth.js";
import { StorageModule } from "./storage.js";
import { L1AuthServiceProvider, StandaloneHttpPolicy } from "./policy.js";
import table from "../ifaces.json" with { type: "json" };

@Module({
  children: [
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
    L1AuthServiceProvider,
    AuthRoutes,
    PluginLibraryModule,
    StandaloneHttpPolicy,
    HmrRoutes,
    HttpModule,
  ],
})
export class L1Root {}

export interface L1Api extends Park {
  http(request: Request): Promise<Response | null>;
  business(): ModuleTree;
}

export interface Shared {
  config: ServerConfig;
  db: DatabaseSync;
  channels: ChannelHub;
  proxyControl: ProxyControl;
  authState: AuthRuntimeState;
  hmr: HmrHost<L1Api>;
  hmrControl: Hmr<L1Api>;
}

export const L1_RESOURCE = "penguin.l1";
type State = { modules?: Record<string, Json> };
const iface = defineIface<L1Api, State>({
  name: "l1",
  version: 1,
  methods: ["park", "http", "business"],
  context: schema<State>(type({ "modules?": { "[string]": "unknown" } }) as never),
});

const impl: Impl<L1Api, State> = {
  async create(ctx, state) {
    const shared = ctx.resources.claim<Shared>(L1_RESOURCE);
    if (!shared) throw new Error("No L1 runtime");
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
    // Required platform code plugins (settings, etc.) load strictly from staged builtin prefixes
    // and fail fast if missing or incompatible — distinct from optional user plugins below.
    const platformPlugins = await loadPlatformPlugins(
      ctx.resources,
      REQUIRED_PLATFORM_PLUGINS,
      hmr.assetsDir(),
    );
    // Read the per-machine `machine_id` (when present in web.db) so per-machine plugin
    // preferences keep applying in standalone L1.
    const machineId = peekLegacyMachineId(db);
    const plugins = await loadPluginHost(ctx.resources, config.root, hmr.assetsDir(), machineId);

    let tree: ModuleTree;
    let unsatisfied: UnsatisfiedPlugin[];
    try {
      ({ tree, unsatisfied } = await bootWithoutUnsatisfied(
        [...plugins.entries().values()],
        async (selection) =>
          bootModules(
            moduleDefOf(L1Root, {
              manifests: table.modules as ManifestTable,
              instances,
              extra: [
                ...applyModuleReplacements(platformPlugins.modules(), selection.replacements),
                ...selection.modules,
              ],
              replace: selection.replacements,
            }),
            {
              resources: ctx.resources,
              parked: state.modules,
              ifaces: plugins.ifaces(platformPlugins.ifaces(table as unknown as IfaceTable)),
            },
          ),
        push !== null && !push.leaveOut ? "refuse" : "leave-out",
      ));
    } catch (err) {
      if (push !== null && err instanceof UnsatisfiedPluginsError) {
        push.refused = true;
        push.unsatisfied = err.plugins;
      }
      throw err;
    }

    for (const { specifier, disabled, reason } of unsatisfied) {
      const what = disabled
        ? `left out of this generation: ${reason}`
        : `runs without the contributions this platform has no slot for: ${reason}`;
      if (disabled) console.error(`[l1] plugin '${specifier}' ${what}`);
      else console.log(`[l1] plugin '${specifier}' ${what}`);
    }

    ctx.effect(() => tree.dispose());
    const http = seamHttp(tree.api<Http>("HttpModule", "http"));

    // Commit point: publish the new generation's plugin host and push status only after boot succeeds.
    platformPlugins.commit(ctx.resources);
    plugins.setUnsatisfied(unsatisfied);
    ctx.resources.register(PLUGINS_RESOURCE_ID, plugins);
    if (push !== null) push.unsatisfied = unsatisfied;

    return {
      park: () => ({ modules: tree.park() }),
      http,
      business: () => tree,
    };
  },
};

export const hotPlatform: PlatformBundle = { id: "l1", iface, impl, context: {} };
