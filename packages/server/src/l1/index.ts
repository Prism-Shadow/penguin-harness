/** Standalone L1 uses the same listener, loader, kernel and upgrade routes as the full server. */
import type { Hmr } from "@prismshadow/penguin-hmr";
import { openBareDatabase } from "@prismshadow/penguin-library-db";
import { mintApiToken, storeApiToken } from "@prismshadow/penguin-library-auth/api-token";
import { newAuthRuntimeState } from "@prismshadow/penguin-library-auth/runtime-state";
import type { AuthService } from "@prismshadow/penguin-library-auth/service";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { ChannelHub } from "@prismshadow/penguin-library-http/channel";
import { resolveHostConfig, type ServerConfig } from "../host-config.js";
import { startL0 } from "../l0.js";
import { applyProxySettings, installGlobalProxyDispatcher } from "../net/proxy.js";
import { noPlatformResponse } from "../hmr/starting.js";
import {
  PLATFORM_PLUGINS_PREFIX_RESOURCE_ID,
  registerDefaultPlatformPluginsPrefix,
  type PlatformPluginsPrefix,
} from "../plugin/platform-plugins.js";
import { hotPlatform, L1_RESOURCE, type L1Api, type Shared } from "./platform.js";

export interface StartL1Options {
  /** Override the staged platform-plugin prefix (tests use `isolated: true` against a temp dir). */
  platformPluginsPrefix?: PlatformPluginsPrefix;
}

export async function startL1(
  config: ServerConfig = resolveHostConfig(),
  options: StartL1Options = {},
) {
  const runtime = await startL0(config);
  try {
    installGlobalProxyDispatcher();
    const control: Hmr<L1Api> = await runtime.activate<L1Api>(
      hotPlatform,
      () => {},
      async (hmr, hmrControl) => {
        const db = openBareDatabase(config.dbPath);
        const channels = new ChannelHub();
        try {
          const authState = newAuthRuntimeState();
          const apiToken = mintApiToken();
          storeApiToken(config.root, apiToken);
          authState.apiToken = apiToken;
          const shared: Shared = {
            config: { ...config, port: runtime.port },
            db,
            channels,
            authState,
            proxyControl: applyProxySettings,
            hmr,
            hmrControl,
          };
          hmr.resources.register(L1_RESOURCE, shared, () => {
            channels.dispose();
            db.close();
          });
          if (options.platformPluginsPrefix !== undefined) {
            hmr.resources.register(
              PLATFORM_PLUGINS_PREFIX_RESOURCE_ID,
              options.platformPluginsPrefix,
            );
          } else {
            registerDefaultPlatformPluginsPrefix(hmr.resources);
          }
        } catch (err) {
          channels.dispose();
          db.close();
          throw err;
        }
      },
      () => ({
        async fetch(request) {
          const active = await control.current().catch(() => null);
          if (!active) return noPlatformResponse("L1 unavailable");
          return (await active.api.http(request)) ?? new Response("Not Found", { status: 404 });
        },
      }),
    );
    const active = await control.current();
    const tree = active.api.business();
    const settings = tree.api<Settings>("ServerSettingsRepo", "Settings");
    applyProxySettings({
      proxyForApp: settings.getProxyForApp(),
      proxyUrl: settings.getProxyUrl(),
    });
    const auth = tree.api<AuthService>("L1AuthService", "service");
    await auth.seedAdmin();
    return { port: runtime.port, close: runtime.close, control };
  } catch (error) {
    await runtime.close();
    throw error;
  }
}
