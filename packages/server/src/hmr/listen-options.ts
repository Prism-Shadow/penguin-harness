/**
 * Pre-bind listen environment resolution shared by the thin server entry (`src/index.ts`)
 * and full `ServerConfig` (`src/config.ts`).
 *
 * Kept separate from `hmr/listener.ts` so the pure HTTP/WebSocket transport layer has no
 * config or environment dependencies, and imports only `@prismshadow/penguin-core/runtime-env`
 * so the pre-bind path never pulls the full Core barrel.
 */
import { DEFAULT_SERVER_PORT, resolveRoot } from "@prismshadow/penguin-core/runtime-env";
import type { ListenAddress } from "./listener.js";

/** Shared root/host/port environment parsing used by both the thin L0 entry and full ServerConfig. */
export function resolveListenOptions(
  env: NodeJS.ProcessEnv = process.env,
): ListenAddress & { root: string } {
  const root = env.PENGUIN_HOME ?? resolveRoot();
  // An empty PORT string is treated as unset (the common `.env` case of an empty
  // `PORT=`): Number("") === 0 would pass the range check and bind to a random
  // port; this matches the CLI's resolvePort convention.
  const port = Number(env.PORT || DEFAULT_SERVER_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port configuration PORT=${env.PORT}`);
  }
  const host = env.HOST ?? "127.0.0.1";
  return { root, host, port };
}
