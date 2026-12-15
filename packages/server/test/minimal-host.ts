/**
 * Test-only minimal host harness built directly over `bindServer`, `HmrHost`, and `hmrMain`.
 * Exercises real HTTP listener ownership, HMR swaps, disk plugins, auth, and required settings
 * plugins without shipping a parallel host in production `src/`.
 */
import { HmrHost, hmrMain, type Hmr } from "@prismshadow/penguin-hmr";
import { openBareDatabase } from "@prismshadow/penguin-library-db";
import { mintApiToken, storeApiToken } from "@prismshadow/penguin-library-auth/api-token";
import { newAuthRuntimeState } from "@prismshadow/penguin-library-auth/runtime-state";
import type { AuthService } from "@prismshadow/penguin-library-auth/service";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { ChannelHub } from "@prismshadow/penguin-library-http/channel";
import { resolveHostConfig, type ServerConfig } from "../src/host-config.js";
import { bindServer } from "../src/hmr/listener.js";
import { noPlatformResponse } from "../src/hmr/starting.js";
import { applyProxySettings, installGlobalProxyDispatcher } from "../src/net/proxy.js";
import {
  PLATFORM_PLUGINS_PREFIX_RESOURCE_ID,
  registerDefaultPlatformPluginsPrefix,
  type PlatformPluginsPrefix,
} from "../src/plugin/platform-plugins.js";
import {
  MINIMAL_HOST_RESOURCE,
  hotPlatform,
  type MinimalHostApi,
  type MinimalHostShared,
} from "./minimal-host-platform.js";

export interface MinimalHostOptions {
  /** Override the staged platform-plugin prefix (tests use `isolated: true` against a temp dir). */
  platformPluginsPrefix?: PlatformPluginsPrefix;
}

export async function bootMinimalHost(
  config: ServerConfig = resolveHostConfig(),
  options: MinimalHostOptions = {},
) {
  const bound = await bindServer({ root: config.root, host: config.host, port: config.port });
  let hmr: HmrHost<MinimalHostApi> | undefined;
  let db: ReturnType<typeof openBareDatabase> | undefined;
  let channels: ChannelHub | undefined;
  let disposed = false;
  const teardown = async () => {
    if (disposed) return;
    disposed = true;
    try {
      hmr?.dispose();
    } finally {
      try {
        channels?.dispose();
      } finally {
        db?.close();
      }
    }
  };
  try {
    const activeHmr = (hmr = new HmrHost<MinimalHostApi>(config.root, hotPlatform));
    const activeDb = (db = openBareDatabase(config.dbPath));
    const activeChannels = (channels = new ChannelHub());
    installGlobalProxyDispatcher();
    const control: Hmr<MinimalHostApi> = await hmrMain(
      activeHmr,
      () => {},
      async (hmrControl) => {
        const authState = newAuthRuntimeState();
        const apiToken = mintApiToken();
        storeApiToken(config.root, apiToken);
        authState.apiToken = apiToken;
        const shared: MinimalHostShared = {
          config: { ...config, port: bound.port },
          db: activeDb,
          channels: activeChannels,
          authState,
          proxyControl: applyProxySettings,
          hmr: activeHmr,
          hmrControl,
        };
        activeHmr.resources.register(MINIMAL_HOST_RESOURCE, shared);
        if (options.platformPluginsPrefix !== undefined) {
          activeHmr.resources.register(
            PLATFORM_PLUGINS_PREFIX_RESOURCE_ID,
            options.platformPluginsPrefix,
          );
        } else {
          registerDefaultPlatformPluginsPrefix(activeHmr.resources);
        }
      },
    );
    bound.serve({
      async fetch(request) {
        const active = await control.current().catch(() => null);
        if (!active) return noPlatformResponse("Minimal host unavailable");
        return (await active.api.http(request)) ?? new Response("Not Found", { status: 404 });
      },
    });
    const active = await control.current();
    const tree = active.api.business();
    const settings = tree.api<Settings>("ServerSettingsRepo", "Settings");
    applyProxySettings({
      proxyForApp: settings.getProxyForApp(),
      proxyUrl: settings.getProxyUrl(),
    });
    const auth = tree.api<AuthService>("MinimalAuthService", "service");
    await auth.seedAdmin();
    return {
      port: bound.port,
      close: () => bound.close(teardown),
      control,
    };
  } catch (error) {
    await bound.close(teardown);
    throw error;
  }
}
