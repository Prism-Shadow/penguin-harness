/**
 * Scope-driven, domain-agnostic configuration service (`Config` / `ConfigService`).
 *
 * Modeled after VS Code's `IConfigurationService`, adapted to PenguinHarness `Scope`
 * paths (`[]` is the server root; descendant paths like `["projects", projectId]` or
 * `["projects", projectId, "agents", agentId]` inherit along their prefix chain):
 * - `get(key, scope?)`: synchronous read merging mounted backends from `[]` down to `scope`.
 * - `inspect(key, scope?)`: returns per-layer values along the prefix chain and the effective value.
 * - `update(key, value, scope?)`: writes to the target scope (`[]` -> SQLite `server_settings`,
 *   mounted child scopes -> their OS-locked `ConfigFile` / `ConfigBackend`).
 * - `at(scope)`: returns a scope-bound `ScopedConfig` view so callers inside a scope never
 *   repeat the scope argument.
 * - `mount(resolver)`: lets owning domains mount their canonical `TomlConfigFile` /
 *   `YamlConfigFile` onto a scope path without hardcoding domain names or paths in `library/setting`.
 * - `onDidChange(listener)`: fires with `event.affects(key, scope?)` across prefix inheritance.
 *
 * Legacy flat `ServerConfig` properties remain on `Config` as `COMPAT(0.3.0)` getters so
 * existing consumers and external plugins keep working without breaking changes until v0.3.0.
 */
import { Component, Interface, Use, type Opaque } from "@prismshadow/penguin-core/kernel";
import type {
  BootstrapConfig,
  CliLaunchSettings,
} from "@prismshadow/penguin-library-http/host-ports";
import type { Settings } from "./setting.js";
import { ConfigValidationError, type ConfigBackend } from "./config-file.js";
import { getServerCliOptions } from "./server-env.js";

/** Canonical scope path segments matching `library/scope` (`[]` is the server root). */
export type ConfigScope = readonly string[];

/** Resolves a `ConfigScope` path to its mounted storage backend, or `null` if unhandled. */
export type ConfigScopeResolver = (scope: ConfigScope) => ConfigBackend | null;

/** Value defined at one scope layer along the prefix chain. */
export interface ConfigLayerValue {
  scope: ConfigScope;
  value: unknown;
}

/** Per-scope breakdown returned by {@link Config.inspect}. */
export interface ConfigInspect {
  key: string;
  scope: ConfigScope;
  value: unknown;
  layers: ConfigLayerValue[];
}

/** Change notification emitted after a committed configuration update. */
export interface ConfigChangeEvent {
  readonly scope: ConfigScope;
  readonly key: string | null;
  affects(key: string, scope?: ConfigScope): boolean;
}

/** Scope-bound configuration view returned by {@link Config.at}. */
export interface ScopedConfig {
  readonly scope: ConfigScope;
  get<T = unknown>(key: string): T | undefined;
  inspect(key: string): ConfigInspect;
  update(key: string, value: unknown): Promise<void>;
  onDidChange(listener: (event: ConfigChangeEvent) => void): () => void;
}

const ROOT_SCOPE: ConfigScope = Object.freeze([]);
const BOOTSTRAP_ONLY_KEYS = new Set([
  "root",
  "host",
  "port",
  "web_dist",
  "trust_proxy",
  "seed_admin_password",
  "cli_entry",
  "port_file",
  "profile",
  "machine",
]);

function normalizeHttpOrigin(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  try {
    const url = new URL(trimmed);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.host === "") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function normalizeScope(scope?: ConfigScope): ConfigScope {
  return scope === undefined || scope.length === 0 ? ROOT_SCOPE : [...scope];
}

function isScopePrefix(prefix: ConfigScope, target: ConfigScope): boolean {
  if (prefix.length > target.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (prefix[i] !== target[i]) return false;
  }
  return true;
}

function keyAffects(changedKey: string | null, queriedKey: string): boolean {
  if (changedKey === null) return true;
  return (
    changedKey === queriedKey ||
    queriedKey.startsWith(`${changedKey}.`) ||
    changedKey.startsWith(`${queriedKey}.`)
  );
}

function createChangeEvent(scope: ConfigScope, key: string | null): ConfigChangeEvent {
  const frozenScope = Object.freeze([...scope]);
  return {
    scope: frozenScope,
    key,
    affects(queriedKey: string, targetScope?: ConfigScope): boolean {
      if (!keyAffects(key, queriedKey)) return false;
      if (targetScope === undefined) return true;
      return isScopePrefix(frozenScope, targetScope);
    },
  };
}

function parseStoredValue(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function readBootstrapFallback(runtime: BootstrapConfig, key: string): unknown {
  switch (key) {
    case "root":
      return runtime.root;
    case "host":
      return runtime.host;
    case "port":
      return runtime.port;
    case "web_dist":
      return runtime.webDist;
    case "trust_proxy":
      return runtime.trustProxy;
    case "seed_admin_password":
      return runtime.seedAdminPassword;
    case "cli_entry":
      return runtime.cliEntry ?? null;
    case "port_file":
      return runtime.portFile;
    case "profile": {
      const hasCliOptions = Symbol.for("penguin.server.cliOptions") in globalThis;
      if (hasCliOptions) return getServerCliOptions().profile ?? "release";
      return process.env.PENGUIN_PROFILE?.trim() === "dev" ? "dev" : "release";
    }
    case "machine": {
      const hasCliOptions = Symbol.for("penguin.server.cliOptions") in globalThis;
      if (hasCliOptions) return getServerCliOptions().machine === true;
      return process.env.PENGUIN_MACHINE === "1";
    }
    // HMR runtime fallbacks when `server_settings` has no explicit override yet:
    case "preview_origin":
      return runtime.previewOrigin ?? null;
    case "penguin_go_origin":
      return runtime.penguinGoOrigin;
    case "modelscope_bridge_url":
      return runtime.modelscopeBridgeUrl;
    case "plugin_market_url":
      return runtime.pluginMarketUrl;
    case "auth_session_ttl_ms":
      return runtime.authSessionTtlMs;
    case "auth_session_renew_ms":
      return runtime.authSessionRenewMs;
    default:
      return undefined;
  }
}

/**
 * Config: domain-agnostic, scope-driven configuration service (`penguin#Config`).
 *
 * Legacy flat `ServerConfig` properties are marked `COMPAT(0.3.0)` and will be removed
 * in v0.3.0 once remaining consumers finish migrating to `get(key, scope?)`.
 */
@Interface()
export abstract class Config {
  abstract get(key: string, scope?: ConfigScope): unknown;
  abstract inspect(key: string, scope?: ConfigScope): ConfigInspect;
  abstract update(key: string, value: unknown, scope?: ConfigScope): Promise<void>;
  abstract at(scope: ConfigScope): Opaque<"ScopedConfig", ScopedConfig>;
  abstract mount(
    resolver: Opaque<"ConfigScopeResolver", ConfigScopeResolver>,
  ): Opaque<"ConfigDispose", () => void>;
  abstract onDidChange(
    listener: Opaque<"ConfigChangeListener", (event: ConfigChangeEvent) => void>,
  ): Opaque<"ConfigDispose", () => void>;

  /** COMPAT(0.3.0): use `get("root")`. */
  abstract readonly root: string;
  /** COMPAT(0.3.0): use `get("host")`. */
  abstract readonly host: string;
  /** COMPAT(0.3.0): use `get("port")`. */
  abstract readonly port: number;
  /** COMPAT(0.3.0): startup-only dev SPA port. */
  abstract readonly devAppPort?: number;
  /** COMPAT(0.3.0): fixed at `<root>/web.db`. */
  abstract readonly dbPath: string;
  /** COMPAT(0.3.0): use `get("web_dist")`. */
  abstract readonly webDist: string;
  /** COMPAT(0.3.0): use `get("preview_origin")`. */
  abstract readonly previewOrigin: string | null;
  /** COMPAT(0.3.0): use `get("penguin_go_origin")`. */
  abstract readonly penguinGoOrigin?: string;
  /** COMPAT(0.3.0): use `get("modelscope_bridge_url")`. */
  abstract readonly modelscopeBridgeUrl?: string;
  /** COMPAT(0.3.0): use `get("seed_admin_password")`. */
  abstract readonly seedAdminPassword: string | null;
  /** COMPAT(0.3.0): use `get("auth_session_ttl_ms")`. */
  abstract readonly authSessionTtlMs: number;
  /** COMPAT(0.3.0): use `get("auth_session_renew_ms")`. */
  abstract readonly authSessionRenewMs: number;
  /** COMPAT(0.3.0): always null; retained for pre-link HMR handshake compatibility. */
  abstract readonly desktopToken: string | null;
  /** COMPAT(0.3.0): always false; removed transition flag. */
  abstract readonly acceptOwnOrigin?: boolean;
  /** COMPAT(0.3.0): use `get("port_file")`. */
  abstract readonly portFile: string | null;
  /** COMPAT(0.3.0): use `get("trust_proxy")`. */
  abstract readonly trustProxy: boolean;
  /** COMPAT(0.3.0): use `get("plugin_market_url")`. */
  abstract readonly pluginMarketUrl?: string | null;
  /** COMPAT(0.3.0): use `get("cli_entry")`. */
  abstract readonly cliEntry?: string | null;
  /** COMPAT(0.3.0): CLI launch metadata captured at boot. */
  abstract readonly cliLaunch?: CliLaunchSettings;
}

@Component()
export class ConfigService implements Config {
  @Use() private readonly runtime!: BootstrapConfig;
  @Use() private readonly settings!: Settings;
  private readonly resolvers: ConfigScopeResolver[] = [];
  private readonly listeners = new Set<(event: ConfigChangeEvent) => void>();
  private unwatchSettings: (() => void) | null = null;

  setup(): void {
    this.unwatchSettings = this.settings.watch((key) => {
      this.emitChange(ROOT_SCOPE, key);
    });
  }

  dispose(): void {
    this.unwatchSettings?.();
    this.unwatchSettings = null;
  }

  private resolveMountedBackend(scope: ConfigScope): ConfigBackend | null {
    for (let i = this.resolvers.length - 1; i >= 0; i--) {
      const backend = this.resolvers[i]!(scope);
      if (backend !== null) return backend;
    }
    return null;
  }

  private readRootValue(key: string): unknown {
    if (BOOTSTRAP_ONLY_KEYS.has(key)) {
      return readBootstrapFallback(this.runtime, key);
    }
    const stored = parseStoredValue(this.settings.get(key));
    const raw =
      stored !== undefined && !(typeof stored === "string" && stored.trim() === "")
        ? stored
        : readBootstrapFallback(this.runtime, key);
    if (key === "preview_origin") {
      return normalizeHttpOrigin(raw);
    }
    return raw;
  }

  private emitChange(scope: ConfigScope, key: string | null): void {
    const event = createChangeEvent(scope, key);
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        // Isolate listener failures so updates and sibling listeners stand.
      }
    }
  }

  inspect(key: string, scope?: ConfigScope): ConfigInspect {
    const target = normalizeScope(scope);
    const layers: ConfigLayerValue[] = [];
    const rootVal = this.readRootValue(key);
    if (rootVal !== undefined) {
      layers.push({ scope: ROOT_SCOPE, value: rootVal });
    }
    for (let len = 1; len <= target.length; len++) {
      const prefix = target.slice(0, len);
      const backend = this.resolveMountedBackend(prefix);
      if (backend === null) continue;
      const value = backend.get(key);
      if (value !== undefined) {
        layers.push({ scope: prefix, value });
      }
    }
    const effective = layers.length > 0 ? layers[layers.length - 1]!.value : undefined;
    return { key, scope: target, value: effective, layers };
  }

  get(key: string, scope?: ConfigScope): unknown {
    return this.inspect(key, scope).value;
  }

  async update(key: string, value: unknown, scope?: ConfigScope): Promise<void> {
    const target = normalizeScope(scope);
    if (target.length === 0) {
      if (BOOTSTRAP_ONLY_KEYS.has(key)) {
        throw new ConfigValidationError(
          `Cannot update startup-only config key "${key}" at runtime.`,
        );
      }
      // `undefined` resets a server_settings override back to empty/default.
      this.settings.set(key, value === undefined ? JSON.stringify("") : JSON.stringify(value));
      // `settings.watch` emits when wired via `setup()`; emit directly if `setup()` was skipped.
      if (this.unwatchSettings === null) {
        this.emitChange(ROOT_SCOPE, key);
      }
      return;
    }
    const backend = this.resolveMountedBackend(target);
    if (backend === null) {
      throw new ConfigValidationError(`No config backend mounted for scope /${target.join("/")}`);
    }
    await backend.update(key, value);
    this.emitChange(target, key);
  }

  at(scope: ConfigScope): Opaque<"ScopedConfig", ScopedConfig> {
    const bound = Object.freeze([...normalizeScope(scope)]);
    return {
      scope: bound,
      get: <T = unknown>(key: string): T | undefined => this.get(key, bound) as T | undefined,
      inspect: (key: string): ConfigInspect => this.inspect(key, bound),
      update: (key: string, value: unknown): Promise<void> => this.update(key, value, bound),
      onDidChange: (listener: (event: ConfigChangeEvent) => void): (() => void) =>
        this.onDidChange((event) => {
          if (isScopePrefix(event.scope, bound)) listener(event);
        }),
    };
  }

  mount(
    resolver: Opaque<"ConfigScopeResolver", ConfigScopeResolver>,
  ): Opaque<"ConfigDispose", () => void> {
    this.resolvers.push(resolver);
    return () => {
      const idx = this.resolvers.indexOf(resolver);
      if (idx >= 0) this.resolvers.splice(idx, 1);
    };
  }

  onDidChange(
    listener: Opaque<"ConfigChangeListener", (event: ConfigChangeEvent) => void>,
  ): Opaque<"ConfigDispose", () => void> {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // --- COMPAT(0.3.0) flat getters (remove at v0.3.0) ---

  get root(): string {
    return this.runtime.root;
  }

  get host(): string {
    return this.runtime.host;
  }

  get port(): number {
    return this.runtime.port;
  }

  get devAppPort(): number | undefined {
    return this.runtime.devAppPort;
  }

  get dbPath(): string {
    return this.runtime.dbPath;
  }

  get webDist(): string {
    return this.runtime.webDist;
  }

  get previewOrigin(): string | null {
    return normalizeHttpOrigin(this.get("preview_origin"));
  }

  get penguinGoOrigin(): string | undefined {
    const value = this.get("penguin_go_origin");
    return typeof value === "string" ? value : undefined;
  }

  get modelscopeBridgeUrl(): string | undefined {
    const value = this.get("modelscope_bridge_url");
    return typeof value === "string" ? value : undefined;
  }

  get seedAdminPassword(): string | null {
    const value = this.get("seed_admin_password");
    return typeof value === "string" ? value : null;
  }

  get authSessionTtlMs(): number {
    const value = this.get("auth_session_ttl_ms");
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0
      ? value
      : this.runtime.authSessionTtlMs;
  }

  get authSessionRenewMs(): number {
    const ttl = this.authSessionTtlMs;
    const value = this.get("auth_session_renew_ms");
    const renew =
      typeof value === "number" && Number.isSafeInteger(value) && value > 0
        ? value
        : this.runtime.authSessionRenewMs;
    return Math.min(ttl, renew);
  }

  get desktopToken(): string | null {
    return this.runtime.desktopToken;
  }

  get acceptOwnOrigin(): boolean | undefined {
    return this.runtime.acceptOwnOrigin;
  }

  get portFile(): string | null {
    return this.runtime.portFile;
  }

  get trustProxy(): boolean {
    return this.runtime.trustProxy;
  }

  get pluginMarketUrl(): string | null | undefined {
    const value = this.get("plugin_market_url");
    return typeof value === "string" || value === null ? value : undefined;
  }

  get cliEntry(): string | null | undefined {
    return this.runtime.cliEntry;
  }

  get cliLaunch(): CliLaunchSettings | undefined {
    return this.runtime.cliLaunch;
  }
}
