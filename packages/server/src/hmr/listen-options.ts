/**
 * Pre-bind listen options resolution shared by the thin server entry (`src/index.ts`)
 * and full `ServerConfig` (`src/config.ts`).
 *
 * Kept separate from `hmr/listener.ts` so the pure HTTP/WebSocket transport layer has no
 * config or environment dependencies. Only `PENGUIN_HOME` is read from the environment
 * here; `host` and `port` come from explicit CLI flags (`--host` / `--port`).
 */
import { DEFAULT_SERVER_PORT, resolveRoot } from "@prismshadow/penguin-core/runtime-env";
import {
  assertNoRemovedServerEnv,
  getServerCliOptions,
  type ServerCliOptions,
} from "@prismshadow/penguin-library-setting/server-env";
import type { ListenAddress } from "./listener.js";

/** Shared root/host/port resolution used by both the thin L0 entry and full ServerConfig. */
export function resolveListenOptions(
  env: NodeJS.ProcessEnv = process.env,
  cliOpts: ServerCliOptions = getServerCliOptions(),
): ListenAddress & { root: string } {
  assertNoRemovedServerEnv(env);
  const root = env.PENGUIN_HOME ?? resolveRoot();
  const port = cliOpts.port ?? DEFAULT_SERVER_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port configuration --port=${String(port)}`);
  }
  const host = cliOpts.host ?? "127.0.0.1";
  return { root, host, port };
}
