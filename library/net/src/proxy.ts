/**
 * Outbound proxy for every `fetch()` call the server process makes — LLM provider SDKs
 * (MMSP), messaging connectors (Telegram, QQ), update checks, webhook calls.
 *
 * Node 24's built-in `globalThis.fetch` does not honor `HTTP_PROXY` / `HTTPS_PROXY` unless
 * `NODE_USE_ENV_PROXY=1` is set on the process, and even then only reads the environment
 * once at startup. Instead, we install an undici global dispatcher via `setGlobalDispatcher`
 * so `applyProxySettings()` can swap it at runtime without restarting the server.
 *
 * Why `setGlobalDispatcher` instead of replacing `globalThis.fetch` with `undici`'s own
 * `fetch`: Node's `globalThis.fetch` resolves the process-global dispatcher (`getGlobalDispatcher`)
 * per call using the runtime's built-in `Request` / `Response` / `Headers` classes. Calling
 * npm `undici`'s `fetch` with a `Request` constructed by Node's built-in `Request` (which the
 * Gemini SDK does) fails undici's private-brand check (`#state`). Keeping Node's `globalThis.fetch`
 * untouched and only swapping its dispatcher avoids that brand mismatch; code that imports
 * undici's fetch on purpose pairs it with undici's own classes (`library/messaging`'s
 * `telegram-api`).
 *
 * Dispatcher per settings state (keyed on the "application uses the proxy" switch; the
 * separate agent-environment switch never touches the dispatcher — it only drives the
 * command-subprocess policy):
 *   - app switch off: a plain `Agent` — direct connections, proxy variables ignored;
 *   - on, no explicit address (default): `EnvHttpProxyAgent` — honors `HTTP_PROXY` /
 *     `HTTPS_PROXY` (both spellings; undici reads the lowercase name first) with a
 *     `NO_PROXY` list merged from the environment plus the loopback names;
 *   - on with an explicit address (`proxyUrl`): `EnvHttpProxyAgent` again, but with its
 *     `httpProxy` / `httpsProxy` options pinned to that URL — undici consults those
 *     BEFORE the environment (`httpProxy ?? process.env.http_proxy ?? process.env.HTTP_PROXY`),
 *     so the explicit address governs both http and https traffic regardless of ambient env,
 *     while the merged `NO_PROXY` keeps working through the same `noProxy` option. The pinned
 *     address may be a `socks5://` / `socks://` URL: undici's `ProxyAgent` (which
 *     `EnvHttpProxyAgent` builds per address) tunnels through SOCKS5 since 7.29.
 *
 * The loopback merge is load-bearing in every state: the CLI's readiness probe, SSE, and
 * Workspace previews all ride the loopback names, so a proxy that intercepts loopback would
 * take the whole App down. `localhost,127.0.0.1,::1` is therefore ALWAYS appended to the
 * effective `NO_PROXY`, regardless of what the environment declares.
 *
 * Local destinations go direct in both switch-on states, whatever the proxy settings say:
 * loopback, the private ranges and link-local (`LOCAL_NETWORKS`), and `localhost` /
 * `*.local` names. undici's own `NO_PROXY` parser matches names and exact addresses but not
 * CIDR ranges, so the choice is made per request in front of `EnvHttpProxyAgent`
 * (`LocalFirstDispatcher`), and the user's own `NO_PROXY` keeps working inside it as before.
 * Names are matched as written, not resolved.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import { Agent, Dispatcher, EnvHttpProxyAgent, ProxyAgent, setGlobalDispatcher } from "undici";
import { isLocalDestination, mergedNoProxy } from "./no-proxy.js";

/**
 * Sends each request to `direct` when its destination is local (`isLocalDestination`)
 * and to `proxied` otherwise. A dispatcher of its own because undici's `NO_PROXY` cannot
 * express an address range.
 */
export class LocalFirstDispatcher extends Dispatcher {
  readonly #direct: Dispatcher;
  readonly #proxied: Dispatcher;

  constructor(direct: Dispatcher, proxied: Dispatcher) {
    super();
    this.#direct = direct;
    this.#proxied = proxied;
  }

  override dispatch(
    options: Dispatcher.DispatchOptions,
    handler: Dispatcher.DispatchHandler,
  ): boolean {
    const origin = options.origin;
    let host = "";
    try {
      host = origin === undefined ? "" : new URL(String(origin)).hostname;
    } catch {
      // No origin to read: the proxied side decides, as it would have alone.
    }
    return (isLocalDestination(host) ? this.#direct : this.#proxied).dispatch(options, handler);
  }

  override close(): Promise<void>;
  override close(callback: () => void): void;
  override close(callback?: () => void): Promise<void> | void {
    const closed = Promise.all([this.#direct.close(), this.#proxied.close()]).then(() => {});
    if (callback === undefined) return closed;
    void closed.then(callback, callback);
  }

  override destroy(): Promise<void>;
  override destroy(err: Error | null): Promise<void>;
  override destroy(callback: () => void): void;
  override destroy(err: Error | null, callback: () => void): void;
  override destroy(
    errOrCallback?: Error | null | (() => void),
    callback?: () => void,
  ): Promise<void> | void {
    const err = typeof errOrCallback === "function" ? null : (errOrCallback ?? null);
    const done = typeof errOrCallback === "function" ? errOrCallback : callback;
    const destroyed = Promise.all([this.#direct.destroy(err), this.#proxied.destroy(err)]).then(
      () => {},
    );
    if (done === undefined) return destroyed;
    void destroyed.then(done, done);
  }
}

/**
 * Outbound proxy settings mirrored into the process-global fetch dispatcher.
 *
 * Persisted in SQLite by `Settings` (`@prismshadow/penguin-library-setting`) and applied
 * live through `Proxy.apply`. Subprocess proxy injection (`proxyForAgent`) is handled
 * separately by `SessionEnv.proxyEnv()`.
 */
export interface ProxySettings {
  /** Whether server outbound `fetch()` requests use a proxy (default `true`). When `false`, requests connect directly and ignore proxy environment variables. */
  proxyForApp: boolean;
  /** Normalized explicit proxy URL (`http://`, `https://`, `socks5://`, `socks://`), or `null` to follow ambient `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY`. */
  proxyUrl: string | null;
}

/**
 * Process-wide outbound proxy control interface (`@prismshadow/penguin-library-net`).
 *
 * Implemented at runtime by `RuntimeProxy` (exported by `RuntimeModule` in
 * `@prismshadow/penguin-server`), which forwards `apply()` to the host's
 * `platform.proxyControl` capability so hot-reloaded generations update the single
 * process-global undici dispatcher without a restart. Local destinations (loopback,
 * private RFC1918/link-local/ULA CIDR ranges, and `*.local`) always bypass the proxy.
 */
@Interface()
export abstract class Proxy {
  /** Applies updated outbound proxy settings to the process-global fetch dispatcher immediately without a restart. */
  abstract apply(settings: ProxySettings): void;
}

/**
 * Normalizes a proxy address to its canonical URL, or `null` when it is not acceptable.
 * Accepted forms: any proxy URL undici's dispatcher takes — `http://`, `https://` and
 * the `socks5://` / `socks://` schemes, credentials included — plus the bare
 * `host[:port]` / `host` shorthand (normalized to `http://…`). Beyond URL-parseability
 * the gate is acceptance by undici itself rather than a scheme list duplicated here:
 * `buildProxyDispatcher` constructs a `ProxyAgent` from the stored value at every startup,
 * and undici throws synchronously on schemes it cannot speak (`socks4`, `ftp`, …) —
 * persisting such a value would keep the server from booting again.
 */
export function normalizeProxyUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  // Explicit URLs must carry `://` so bare `host:port` shorthands like `http:8080` are not
  // misparsed by WHATWG URL as `http://0.0.31.144`, and malformed single-slash forms like
  // `https:/proxy.example` are rejected rather than rewritten.
  let url: URL | null = null;
  const direct = URL.parse(trimmed);
  if (direct !== null && trimmed.toLowerCase().startsWith(`${direct.protocol}//`)) {
    url = direct;
  } else if (!trimmed.includes("/")) {
    const shorthand = URL.parse(`http://${trimmed}`);
    if (
      shorthand !== null &&
      shorthand.hostname !== "" &&
      shorthand.pathname === "/" &&
      shorthand.search === "" &&
      shorthand.hash === "" &&
      shorthand.username === "" &&
      shorthand.password === ""
    ) {
      url = shorthand;
    }
  }
  if (url === null || url.hostname === "") return null;
  // href is the canonical form (lowercased scheme, default ports dropped) that — unlike
  // origin, which drops credentials and reads "null" for non-special schemes like
  // socks — keeps the whole address intact; only the parser's bare trailing "/" (its normal
  // form for an absent path/query/hash) is trimmed off.
  const normalized =
    url.pathname === "/" && url.search === "" && url.hash === "" && url.href.endsWith("/")
      ? url.href.slice(0, -1)
      : url.href;
  try {
    // Acceptance probe: the same constructor EnvHttpProxyAgent runs per pinned address.
    // An idle agent's close resolves immediately; nothing was connected.
    void new ProxyAgent({ uri: normalized }).close();
  } catch {
    return null;
  }
  return normalized;
}

/** The `EnvHttpProxyAgent` option subset this module assembles. */
export interface EnvProxyAgentOptions {
  httpProxy?: string;
  httpsProxy?: string;
  noProxy: string;
}

/**
 * The `EnvHttpProxyAgent` options for the switch-on states (pure choice, exported for
 * tests): always the merged `NO_PROXY` — passed via `opts.noProxy`, which REPLACES the
 * environment lookup inside `EnvHttpProxyAgent`, so merging is this module's job — plus,
 * with an explicit address, the `httpProxy` / `httpsProxy` overrides that pin both traffic
 * kinds to it.
 */
export function envProxyAgentOptions(
  proxyUrl: string | null,
  env?: NodeJS.ProcessEnv,
): EnvProxyAgentOptions {
  const noProxy = mergedNoProxy(env);
  return proxyUrl === null ? { noProxy } : { httpProxy: proxyUrl, httpsProxy: proxyUrl, noProxy };
}

/**
 * Builds the global dispatcher for a settings state (pure choice, exported for tests):
 * app switch off -> direct-connect `Agent`, on -> local destinations direct and the rest
 * through `EnvHttpProxyAgent` (env-driven, or pinned to the explicit address; see
 * `envProxyAgentOptions`). `direct` is the dispatcher local destinations take.
 */
export function buildProxyDispatcher(
  settings: ProxySettings,
  env?: NodeJS.ProcessEnv,
  direct: Dispatcher = new Agent(),
): Dispatcher {
  if (!settings.proxyForApp) return direct;
  return new LocalFirstDispatcher(
    direct,
    new EnvHttpProxyAgent(envProxyAgentOptions(settings.proxyUrl, env)),
  );
}

/** Current settings mirrored for the dispatcher (the DB rows are the persisted truth). */
let current: ProxySettings = { proxyForApp: true, proxyUrl: null };
/** True once `installGlobalProxyDispatcher` has run; until then settings are only recorded. */
let installed = false;

/**
 * One-time install at the startup entry, before anything can fetch: sets the initial
 * process-global dispatcher, which the runtime's `fetch` resolves per call. Starts from
 * the defaults (on, no explicit address) — the entry applies the persisted values via
 * `applyProxySettings` as soon as the database is open, before any outbound request exists.
 * `globalThis.fetch` is not replaced.
 */
export function installGlobalProxyDispatcher(): void {
  installed = true;
  setGlobalDispatcher(buildProxyDispatcher(current));
}

/**
 * Updates the global dispatcher to match the admin proxy settings (no restart needed).
 * No-op when the settings have not changed. Safe to call before
 * `installGlobalProxyDispatcher` (tests that exercise the routes without running `boot.ts`
 * leave the runtime's default dispatcher untouched).
 */
export function applyProxySettings(settings: ProxySettings): void {
  if (settings.proxyForApp === current.proxyForApp && settings.proxyUrl === current.proxyUrl) {
    return;
  }
  current = { proxyForApp: settings.proxyForApp, proxyUrl: settings.proxyUrl };
  if (installed) setGlobalDispatcher(buildProxyDispatcher(current));
}
