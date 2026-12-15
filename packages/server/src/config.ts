/**
 * Server runtime config (ServerConfig) — parsed from environment variables.
 *
 * The base host config lives in `./host-config.ts` so standalone L1 can resolve host
 * settings without pulling upper-layer model or market modules. Full server startup calls
 * {@link resolveServerConfig}, which layers model-provider origins and plugin-market URL
 * resolution on top.
 * Docs: /docs/configuration § "Environment variables".
 */
import { resolvePluginMarketUrl } from "@prismshadow/penguin-library-plugin/market";
import {
  normalizeModelScopeBridgeUrl,
  normalizePenguinGoOrigin,
} from "@prismshadow/penguin-library-model/origins";
import { resolveHostConfig, type ServerConfig } from "./host-config.js";

export { resolveHostConfig, type ServerConfig } from "./host-config.js";

/**
 * PENGUIN_GO_ORIGIN and MODELSCOPE_BRIDGE_URL validators — the flow origins' vocabulary moved
 * to the model domain package (services+http+cli restack S1); re-exported here for the server's
 * own import paths (the routes read the default off them too).
 */
export { normalizePenguinGoOrigin, normalizeModelScopeBridgeUrl };

/** Parses server config from environment variables (PORT / PENGUIN_DEV_APP_PORT / HOST / PENGUIN_HOME / PENGUIN_WEB_DIST / PENGUIN_WEB_DB / PENGUIN_PREVIEW_ORIGIN / PENGUIN_GO_ORIGIN / MODELSCOPE_BRIDGE_URL / PENGUIN_SEED_ADMIN_PASSWORD / PENGUIN_DESKTOP_TOKEN / PENGUIN_PORT_FILE / PENGUIN_TRUST_PROXY / PENGUIN_CLI_ENTRY). */
export function resolveServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    ...resolveHostConfig(env),
    penguinGoOrigin: normalizePenguinGoOrigin(env.PENGUIN_GO_ORIGIN),
    modelscopeBridgeUrl: normalizeModelScopeBridgeUrl(env.MODELSCOPE_BRIDGE_URL),
    pluginMarketUrl: resolvePluginMarketUrl(env.PENGUIN_PLUGIN_MARKET),
  };
}
