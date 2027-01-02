/**
 * The host capability ports: the runtime→platform capability contract's interface classes,
 * declared where every domain package can import them. `library/http` is a leaf of the
 * workspace — nothing here imports the server — so a domain library that exports its own
 * `@Module()` names its capability fields against these classes instead of reaching into
 * `packages/server`.
 *
 * The `@Interface()` abstract classes moved here unchanged from the server's
 * hmr/capabilities.ts, which re-exports them: the classes are the DI handles the platform
 * tree's nodes are typed by (the kernel checks a provider against the class's member set at
 * boot; identity of the class object is what one import site guarantees).
 *
 * The plain types alongside them are structural port types: member-for-member restatements
 * of shapes the server or a dependent library owns, declared here because importing the
 * owner would point the dependency the wrong way (`library/session` depends on this
 * package; `net/proxy.ts` and `services/cli-shim.ts` are server code). The server file
 * keeps the compile-time proofs that pin each copy to the shape it restates.
 */
import { Interface, Opaque } from "@prismshadow/penguin-core/kernel";
import type { Resources } from "@prismshadow/penguin-core/kernel";
import type { HmrHost } from "@prismshadow/penguin-hmr";
/** Re-exported as type: the repos' `@Use() db!: Db` fields name this interface, without
 * pulling `@prismshadow/penguin-library-db` into `library/http` at runtime. */
export type { Db } from "@prismshadow/penguin-library-db";

/**
 * A numbered channel event; `id` is `<epoch>-<seq>`, `data` is serialized single-line JSON.
 * The structural twin of `@prismshadow/penguin-library-session`'s `ChannelEvent`, which this
 * package cannot import (the session package depends on this one).
 */
export interface ChannelEvent {
  id: string;
  /** SSE event name; omitted (a record) means no `event:` line. */
  event?: string;
  data: string;
}

/** A channel event sink; the structural twin of the server's `runtime/channel.ts` alias. */
export type ChannelListener = (evt: ChannelEvent) => void;

/** What one side of the seam speaks about a single SSE channel, as `Channels.get` returns. */
export interface ChannelApi {
  /** Broadcast an event: number it, buffer it (evicting the oldest), notify all subscribers. */
  publish(data: unknown, event?: string): ChannelEvent;
  /** Unicast an event to a single subscriber: consumes a seq but doesn't buffer or broadcast. */
  sendTo(listener: ChannelListener, data: unknown, event?: string): ChannelEvent;
  subscribe(listener: ChannelListener): () => void;
  /** Replay the buffered events after an id (`<epoch>-<seq>`); `hit` says the id is still buffered. */
  replayAfter(lastEventId: string): { hit: boolean; events: ChannelEvent[] };
  /** The channel's newest event id, a position marker (the value is a position, not a buffer). */
  readonly lastEventId: string;
}

/**
 * One SSE channel (the server's `Channel` class is the live one behind this port).
 */
@Interface()
export abstract class Channels {
  abstract get(key: string): ChannelApi;
  abstract peek(key: string): ChannelApi | undefined;
  abstract broadcast(prefix: string, data: unknown, event?: string): void;
  abstract dispose(): void;
  abstract setActivityProbe(probe: (key: string) => boolean): void;
}

/**
 * The outbound-proxy settings the runtime's global fetch dispatcher follows. The structural
 * twin of the server's `net/proxy.ts` `ProxySettings`, which this package cannot import.
 */
export interface ProxySettings {
  /** The "application uses the proxy" switch (default on). */
  proxyForApp: boolean;
  /** Explicit proxy URL (normalized); null = follow the proxy environment variables. */
  proxyUrl: string | null;
}

/** The global fetch dispatcher's settings — runtime-owned, since only the runtime's copy of net/proxy.js installed that dispatcher. */
@Interface()
export abstract class Proxy {
  abstract apply(settings: ProxySettings): void;
}

/** Where an offered CLI comes from: an explicit entry, the checkout's source, or its build. */
export type CliOrigin = "env" | "source" | "build";

/**
 * How the shim runs the offered CLI entry and where it came from: the interpreter options
 * before it, the checkout this server runs from, the origin, and — when there is no entry on
 * a checkout — why its CLI cannot run. The structural twin of the server's
 * `services/cli-shim.ts` `CliLaunch` minus its `entry` (the one member that stays
 * server-side), which this package cannot import.
 */
export interface CliLaunchSettings {
  /** Interpreter options the shim puts before `entry`: the TypeScript loader for a source run. */
  execArgs: string[];
  /** The checkout this server runs from — a development instance — or null for an installation. */
  checkout: string | null;
  /** Where `entry` came from; null when there is no entry. */
  origin: CliOrigin | null;
  /** Why a checkout's own CLI cannot be offered (its entry is then null); null otherwise. */
  unavailable: string | null;
}

/**
 * The process configuration object — one per process; the listen callback writes the real port into it.
 */
@Interface()
export abstract class Config {
  /** Local data root directory (shared with the SDK/CLI). */
  abstract root: string;
  /** HTTP listen address and port (defaults to 127.0.0.1:7364, deliberately avoiding common ports like 3000/8080). */
  abstract host: string;
  /**
   * Listen port. `0` asks the OS for an ephemeral port (the desktop shell always does),
   * in which case the value is only a request: index.ts writes the ACTUAL bound port back
   * here once listening, because preview URLs are built from the server's own port rather
   * than the browser's (dev serves the SPA on a different port; see resolvePreviewTarget).
   */
  abstract port: number;
  /**
   * Port the first-login link points at instead of `port` (PENGUIN_DEV_APP_PORT). `pnpm dev`
   * sets it to Vite's 7365: there the App is served by Vite, while this server only answers
   * the API, so a link on this server's own port lands on a page that does not exist. Only
   * that link uses it — previews and the Agents' API URL must keep reaching this server.
   *
   * OPTIONAL like cliEntry, and left out of the server's interface table: only index.ts reads it.
   */
  abstract devAppPort?: number;
  /** SQLite database path; ":memory:" for test injection. */
  abstract dbPath: string;
  /** Frontend static assets directory; whether it's enabled is decided by checking existence when the app is assembled. */
  abstract webDist: string;
  /**
   * Origin that serves Workspace HTML previews (PENGUIN_PREVIEW_ORIGIN), e.g.
   * `https://preview.example.com`. It must differ from the App origin by **hostname** —
   * cookies ignore ports, so a second port would still share the session cookie. Unset
   * is the norm locally: the loopback counterpart (`127.0.0.1` <-> `localhost`) is
   * derived per request instead.
   */
  abstract previewOrigin: string | null;
  /**
   * Trusted Penguin Go origin (PENGUIN_GO_ORIGIN); never supplied by a browser request.
   *
   * OPTIONAL like cliEntry: a runtime older than this field publishes none, and a pushed
   * platform must still boot there — authorization and balance consumers then use the
   * default `normalizePenguinGoOrigin(undefined)` returns.
   */
  abstract penguinGoOrigin?: string;
  /**
   * Base URL of the ModelScope authorization bridge (MODELSCOPE_BRIDGE_URL), without a
   * trailing slash — e.g. `https://go.penguin.ooo/modelscope`. The harness sends the
   * start/poll exchange here and never to ModelScope itself: the bridge holds the OAuth
   * client secret. Unlike `penguinGoOrigin` this value carries a path prefix in production,
   * because the bridge is mounted under one and strips it from the incoming request.
   *
   * OPTIONAL for the same reason as penguinGoOrigin; ModelScopeAuthProvider defaults it.
   */
  abstract modelscopeBridgeUrl?: string;
  /**
   * Fixed initial password for the seeded built-in admin (PENGUIN_SEED_ADMIN_PASSWORD),
   * used by automated tests and e2e. Null is the norm: the seed then generates a random
   * password that is hashed and discarded unseen, and the account is claimed through the
   * first-login link instead.
   */
  abstract seedAdminPassword: string | null;
  /** Login session validity period (30 days). */
  abstract authSessionTtlMs: number;
  /**
   * Sliding renewal threshold: a session validated with less than this much left is renewed to
   * the full TTL. Set one day below the TTL, so any session used at least a day after it was
   * issued renews — in practice a session in regular use never expires, and the TTL is the
   * idle timeout.
   */
  abstract authSessionRenewMs: number;
  /**
   * Always null on a current layer (an older one sets it in its desktop mode). There is no desktop mode any more — the server behaves the same whoever
   * started it — and PENGUIN_DESKTOP_TOKEN is no longer read. The member stays, null, only
   * because platforms pushed before its removal name it in the handshake (the server's hmr/capabilities.ts
   * HMR_INTERFACES) and read null as "no desktop shell"; remove it at 1.0.
   */
  abstract desktopToken: string | null;
  /** PENGUIN_ACCEPT_OWN_ORIGIN=1 (see public-origin.ts originRule); absent on a layer that predates it. */
  abstract acceptOwnOrigin?: boolean;
  /**
   * Port announcement file (PENGUIN_PORT_FILE): once the App is up, the actual
   * bound port is written here — the supervising process's way to learn the port when
   * it starts the server with PORT=0.
   */
  abstract portFile: string | null;
  /**
   * Trust `x-forwarded-proto` and `x-forwarded-host` from the request (PENGUIN_TRUST_PROXY=1),
   * each only as a single value (@prismshadow/penguin-library-http/public-origin). Off by default: the headers are
   * caller-supplied, so on a non-loopback bind an untrusted caller could set the scheme to
   * `https` to walk through the hot-update network gate (hmr/routes.ts) while actually speaking
   * plaintext, get session cookies stamped `Secure` over plain HTTP, which the browser then never
   * sends back (a sign-in that never takes), or choose where a provider's authorization
   * redirects. Enable this only behind a reverse proxy that terminates TLS, keeps `Host`,
   * overwrites `x-forwarded-proto` with one value and overwrites or strips `x-forwarded-host`
   * before the request reaches this process. The origin check reads the scheme alone, with the
   * raw `Host`. An HTTPS deployment that leaves it off issues session cookies WITHOUT the
   * `Secure` flag (auth/middleware.ts cookieOptions). The desktop shell always sets it.
   */
  abstract trustProxy: boolean;
  /**
   * The published plugin market document this deployment reads (PENGUIN_PLUGIN_MARKET), or null
   * for the one embedded in the build alone. Unset = the community repository's; `off` = no
   * outbound request for the market, its document or its pictures; any other value replaces the
   * URL, and the pictures are read beside it (plugin/market.ts).
   *
   * OPTIONAL like `pluginIndexUrl`: a runtime older than this field publishes none, and the
   * market then reads the variable from its own process environment (http/routes/plugin-market.ts).
   */
  abstract pluginMarketUrl?: string | null;
  /**
   * The CLI entry script this harness offers as `penguin` to the Agents it runs and in its
   * terminals — the file the `<root>/bin/penguin` shim runs (see the server's
   * services/cli-shim.ts). `PENGUIN_CLI_ENTRY` when set: `penguin server|web` exports its own
   * entry there, and the desktop shell passes the bundled one to the server it forks. Otherwise,
   * on a server running from a checkout, that checkout's CLI: its source while the server runs
   * from source, else its build. Null = no CLI to offer; see cliLaunch for why.
   *
   * Related to but wider than the self-update endpoint's use of the same variable
   * (http/routes/version.ts), which accepts only an INSTALLED entry it can re-run as
   * `penguin update`: a checkout has no release to update to, but its CLI is exactly the
   * one an Agent working on that checkout should be running.
   *
   * OPTIONAL for the same reason: absent — a runtime older than this field — reads as null,
   * no CLI to offer and no shim written.
   */
  abstract cliEntry?: string | null;
  /**
   * How the shim runs cliEntry and where it came from: the interpreter options before it (the
   * TypeScript loader for a source run), the checkout this server runs from, the origin, and —
   * when cliEntry is null on a checkout — why its CLI cannot run, which the shim and the
   * terminals then say instead of falling through to another installation's `penguin`.
   *
   * OPTIONAL like cliEntry, and for the same reason: a runtime older than this field publishes
   * none, which reads as a plain entry from an installation — no options, no checkout, nothing
   * to report.
   */
  abstract cliLaunch?: CliLaunchSettings;
}

/**
 * The frozen hot-update operations (packages/hmr's main.ts), as the platform's routes drive
 * them. The instance and the outcome are host objects to the contract.
 */
@Interface()
export abstract class HmrControl {
  abstract current(): Promise<Opaque<"PlatformInstance", Awaited<ReturnType<HmrHost["ensure"]>>>>;
  abstract upgrade(
    target: Opaque<"UpgradeAllTarget", Parameters<HmrHost["upgradeAll"]>[0]>,
  ): Promise<Opaque<"UpgradeOutcome", Awaited<ReturnType<HmrHost["upgradeAll"]>>>>;
  abstract endpoint(request: Opaque<"Request", Request>): Promise<Opaque<"Response", Response>>;
}

/**
 * Whether a registry resource group inherited from the previous App may be adopted — the
 * platform node decides from the parked declaration (the server's hmr/platform.ts); a
 * module that parks handles asks before claiming them back.
 */
@Interface()
export abstract class ResourceGroups {
  abstract adoptable(group: string): boolean;
}

/** The hot-update host: the cross-generation resource registry and the current App. */
@Interface()
export abstract class Hmr {
  abstract resources: Resources;
  abstract ensure(): Promise<Opaque<"PlatformInstance", Awaited<ReturnType<HmrHost["ensure"]>>>>;
  abstract resolveWebSource(): Opaque<
    "WebSource",
    NonNullable<ReturnType<HmrHost["resolveWebSource"]>>
  > | null;
  abstract assetsDir(): string | null;
  abstract dispose(): void;
}

/** Narrow HMR port for consumers that only resolve the active web asset source (`Hmr` satisfies this structurally). */
@Interface()
export abstract class WebSourceHmr {
  abstract resolveWebSource(): Opaque<
    "WebSource",
    NonNullable<ReturnType<HmrHost["resolveWebSource"]>>
  > | null;
}

/** A pushed build's body, as read from or laid down into an HMR store. */
export interface PushedBuildBody {
  platform: string;
  cli: string;
  web: { files: Record<string, string> };
  assets?: { files: Record<string, string>; exec?: string[] };
  source?: { repo: string; revision: string };
}

/** Host adapter over `hmr/pushed-build.ts` so library plugins never import server HMR storage directly. */
@Interface()
export abstract class PushedBuildHost {
  abstract readBuild(dataRoot: string): Buffer | null;
  abstract writeBuild(hmrDir: string, build: PushedBuildBody, at: Date): Promise<string>;
}

/** Startup/ready callback contributed to `AppInitializersModule.init` or `AppInitializersModule.ready`. */
export type AppInitializerFn = () => unknown;

/** Where the data lives — what most nodes actually want from the config. */
@Interface()
export abstract class Paths {
  abstract root: string;
}

export type { StreamControlEvent } from "./types.js";
