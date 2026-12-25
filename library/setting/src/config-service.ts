/**
 * Unified server configuration service (`Config` / `ConfigService`).
 *
 * Hides configuration origin (process bootstrap env/CLI flags vs SQLite
 * `server_settings` vs canonical scoped config files) behind one L1 contract
 * (`penguin#Config`) so downstream domains never read `process.env` or touch
 * config files directly.
 *
 * HMR compatibility:
 * - Process-scoped bootstrap inputs (`root`, `host`, bound `port`, `webDist`,
 *   `trustProxy`, `seedAdminPassword`, `cliEntry`, `portFile`) remain in the
 *   runtime's `platform.config` resource (`BootstrapConfig`) across hot swaps.
 * - `ConfigService` itself lives inside the platform module tree (rebuilt on
 *   every swap), claims `BootstrapConfig` from the runtime as its read-only
 *   bootstrap layer, overlays `server_settings` from `Db`, and provides `Config`.
 * - Legacy flat `ServerConfig` properties on `Config` are retained as
 *   `COMPAT(0.3.0)` getters so existing consumers and external plugins keep
 *   working without breaking changes until v0.3.0 removes them.
 */
import { Component, Interface, Use, type Opaque } from "@prismshadow/penguin-core/kernel";
import type {
  BootstrapConfig,
  CliLaunchSettings,
} from "@prismshadow/penguin-library-http/host-ports";
import type { Settings } from "./setting.js";
import {
  agentConfigFile,
  agentVaultConfigFile,
  orgConfigFile,
  projectConfigFile,
  type TomlConfigFile,
  type YamlConfigFile,
} from "./config-file.js";
import { getServerCliOptions, type ServerProfile } from "./server-env.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_AUTH_SESSION_TTL_MS = 30 * DAY_MS;
export const DEFAULT_AUTH_SESSION_RENEW_MS = 29 * DAY_MS;

export const PREVIEW_ORIGIN_KEY = "preview_origin";
export const PENGUIN_GO_ORIGIN_KEY = "penguin_go_origin";
export const MODELSCOPE_BRIDGE_URL_KEY = "modelscope_bridge_url";
export const PLUGIN_MARKET_URL_KEY = "plugin_market_url";
export const UPDATE_CHECK_ENABLED_KEY = "update_check_enabled";
export const AUTH_SESSION_TTL_MS_KEY = "auth_session_ttl_ms";
export const AUTH_SESSION_RENEW_MS_KEY = "auth_session_renew_ms";

/** Auth session policy returned to `library/auth` without exposing value origin. */
export interface AuthConfigView {
  seedAdminPassword: string | null;
  authSessionTtlMs: number;
  authSessionRenewMs: number;
}

/** Process-level bootstrap inputs captured by the runtime and preserved across HMR swaps. */
export interface RuntimeBootstrapView {
  root: string;
  host: string;
  port: number;
  webDist: string;
  trustProxy: boolean;
  cliEntry: string | null;
  portFile: string | null;
  profile: ServerProfile;
  machine: boolean;
}

/**
 * Config: unified, source-agnostic server configuration and canonical config file entry point.
 *
 * Legacy flat properties inherited from `ServerConfig` are marked `COMPAT(0.3.0)` and
 * will be removed in v0.3.0 once remaining consumers finish migrating to the typed methods.
 */
@Interface()
export abstract class Config {
  abstract getAuthConfig(): AuthConfigView;
  abstract getBootstrap(): RuntimeBootstrapView;
  abstract getPreviewOrigin(): string | null;
  abstract setPreviewOrigin(origin: string | null): void;
  abstract getPenguinGoOrigin(): string | undefined;
  abstract setPenguinGoOrigin(origin: string | null): void;
  abstract getModelScopeBridgeUrl(): string | undefined;
  abstract setModelScopeBridgeUrl(url: string | null): void;
  abstract getPluginMarketUrl(): string | null | undefined;
  abstract setPluginMarketUrl(url: string | null | undefined): void;
  abstract getUpdateCheckEnabled(): boolean;
  abstract setUpdateCheckEnabled(enabled: boolean): void;
  abstract projectFile(projectId: string): Opaque<"TomlConfigFile", TomlConfigFile>;
  abstract agentFile(projectId: string, agentId: string): Opaque<"YamlConfigFile", YamlConfigFile>;
  abstract agentVaultFile(
    projectId: string,
    agentId: string,
  ): Opaque<"TomlConfigFile", TomlConfigFile>;
  abstract orgFile(projectId: string, orgId: string): Opaque<"TomlConfigFile", TomlConfigFile>;

  /** COMPAT(0.3.0): use `getBootstrap().root`. */
  abstract readonly root: string;
  /** COMPAT(0.3.0): use `getBootstrap().host`. */
  abstract readonly host: string;
  /** COMPAT(0.3.0): use `getBootstrap().port`. */
  abstract readonly port: number;
  /** COMPAT(0.3.0): startup-only dev SPA port. */
  abstract readonly devAppPort?: number;
  /** COMPAT(0.3.0): fixed at `<root>/web.db`. */
  abstract readonly dbPath: string;
  /** COMPAT(0.3.0): use `getBootstrap().webDist`. */
  abstract readonly webDist: string;
  /** COMPAT(0.3.0): use `getPreviewOrigin()`. */
  abstract readonly previewOrigin: string | null;
  /** COMPAT(0.3.0): use `getPenguinGoOrigin()`. */
  abstract readonly penguinGoOrigin?: string;
  /** COMPAT(0.3.0): use `getModelScopeBridgeUrl()`. */
  abstract readonly modelscopeBridgeUrl?: string;
  /** COMPAT(0.3.0): use `getAuthConfig().seedAdminPassword`. */
  abstract readonly seedAdminPassword: string | null;
  /** COMPAT(0.3.0): use `getAuthConfig().authSessionTtlMs`. */
  abstract readonly authSessionTtlMs: number;
  /** COMPAT(0.3.0): use `getAuthConfig().authSessionRenewMs`. */
  abstract readonly authSessionRenewMs: number;
  /** COMPAT(0.3.0): always null; retained for pre-link HMR handshake compatibility. */
  abstract readonly desktopToken: string | null;
  /** COMPAT(0.3.0): always false; removed transition flag. */
  abstract readonly acceptOwnOrigin?: boolean;
  /** COMPAT(0.3.0): use `getBootstrap().portFile`. */
  abstract readonly portFile: string | null;
  /** COMPAT(0.3.0): use `getBootstrap().trustProxy`. */
  abstract readonly trustProxy: boolean;
  /** COMPAT(0.3.0): use `getPluginMarketUrl()`. */
  abstract readonly pluginMarketUrl?: string | null;
  /** COMPAT(0.3.0): use `getBootstrap().cliEntry`. */
  abstract readonly cliEntry?: string | null;
  /** COMPAT(0.3.0): CLI launch metadata captured at boot. */
  abstract readonly cliLaunch?: CliLaunchSettings;
}

function readJsonString(settings: Settings, key: string): string | null | undefined {
  const raw = settings.get(key);
  if (raw === null) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null) return null;
    if (typeof parsed === "string") {
      const trimmed = parsed.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }
    return undefined;
  } catch {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
}

function readPositiveMs(settings: Settings, key: string, fallback: number): number {
  const raw = settings.get(key);
  if (raw === null) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "number" && Number.isSafeInteger(parsed) && parsed > 0
      ? parsed
      : fallback;
  } catch {
    return fallback;
  }
}

@Component()
export class ConfigService implements Config {
  @Use() private readonly runtime!: BootstrapConfig;
  @Use() private readonly settings!: Settings;

  getAuthConfig(): AuthConfigView {
    const ttlDefault = this.runtime.authSessionTtlMs || DEFAULT_AUTH_SESSION_TTL_MS;
    const renewDefault = this.runtime.authSessionRenewMs || DEFAULT_AUTH_SESSION_RENEW_MS;
    const authSessionTtlMs = readPositiveMs(this.settings, AUTH_SESSION_TTL_MS_KEY, ttlDefault);
    const authSessionRenewMs = Math.min(
      authSessionTtlMs,
      readPositiveMs(this.settings, AUTH_SESSION_RENEW_MS_KEY, renewDefault),
    );
    return {
      seedAdminPassword: this.runtime.seedAdminPassword,
      authSessionTtlMs,
      authSessionRenewMs,
    };
  }

  getBootstrap(): RuntimeBootstrapView {
    const cli = getServerCliOptions();
    return {
      root: this.runtime.root,
      host: this.runtime.host,
      port: this.runtime.port,
      webDist: this.runtime.webDist,
      trustProxy: this.runtime.trustProxy,
      cliEntry: this.runtime.cliEntry ?? null,
      portFile: this.runtime.portFile,
      profile: cli.profile ?? "release",
      machine: cli.machine === true,
    };
  }

  getPreviewOrigin(): string | null {
    const stored = readJsonString(this.settings, PREVIEW_ORIGIN_KEY);
    if (stored !== undefined) return stored;
    // HMR fallback: honor an older runtime's published `previewOrigin` when DB has no override.
    return this.runtime.previewOrigin ?? null;
  }

  setPreviewOrigin(origin: string | null): void {
    this.settings.set(PREVIEW_ORIGIN_KEY, JSON.stringify(origin));
  }

  getPenguinGoOrigin(): string | undefined {
    const stored = readJsonString(this.settings, PENGUIN_GO_ORIGIN_KEY);
    if (stored !== undefined) return stored ?? undefined;
    return this.runtime.penguinGoOrigin;
  }

  setPenguinGoOrigin(origin: string | null): void {
    this.settings.set(PENGUIN_GO_ORIGIN_KEY, JSON.stringify(origin));
  }

  getModelScopeBridgeUrl(): string | undefined {
    const stored = readJsonString(this.settings, MODELSCOPE_BRIDGE_URL_KEY);
    if (stored !== undefined) return stored ?? undefined;
    return this.runtime.modelscopeBridgeUrl;
  }

  setModelScopeBridgeUrl(url: string | null): void {
    this.settings.set(MODELSCOPE_BRIDGE_URL_KEY, JSON.stringify(url));
  }

  getPluginMarketUrl(): string | null | undefined {
    const stored = readJsonString(this.settings, PLUGIN_MARKET_URL_KEY);
    if (stored !== undefined) return stored;
    // HMR fallback: honor an older runtime's published `pluginMarketUrl` when DB has no override.
    return this.runtime.pluginMarketUrl;
  }

  setPluginMarketUrl(url: string | null | undefined): void {
    if (url === undefined) {
      this.settings.set(PLUGIN_MARKET_URL_KEY, JSON.stringify(""));
      return;
    }
    this.settings.set(PLUGIN_MARKET_URL_KEY, JSON.stringify(url));
  }

  getUpdateCheckEnabled(): boolean {
    return this.settings.get(UPDATE_CHECK_ENABLED_KEY) !== "false";
  }

  setUpdateCheckEnabled(enabled: boolean): void {
    this.settings.set(UPDATE_CHECK_ENABLED_KEY, JSON.stringify(enabled));
  }

  projectFile(projectId: string): Opaque<"TomlConfigFile", TomlConfigFile> {
    return projectConfigFile(this.runtime.root, projectId);
  }

  agentFile(projectId: string, agentId: string): Opaque<"YamlConfigFile", YamlConfigFile> {
    return agentConfigFile(this.runtime.root, projectId, agentId);
  }

  agentVaultFile(projectId: string, agentId: string): Opaque<"TomlConfigFile", TomlConfigFile> {
    return agentVaultConfigFile(this.runtime.root, projectId, agentId);
  }

  orgFile(projectId: string, orgId: string): Opaque<"TomlConfigFile", TomlConfigFile> {
    return orgConfigFile(this.runtime.root, projectId, orgId);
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
    return this.getPreviewOrigin();
  }

  get penguinGoOrigin(): string | undefined {
    return this.getPenguinGoOrigin();
  }

  get modelscopeBridgeUrl(): string | undefined {
    return this.getModelScopeBridgeUrl();
  }

  get seedAdminPassword(): string | null {
    return this.getAuthConfig().seedAdminPassword;
  }

  get authSessionTtlMs(): number {
    return this.getAuthConfig().authSessionTtlMs;
  }

  get authSessionRenewMs(): number {
    return this.getAuthConfig().authSessionRenewMs;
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
    return this.getPluginMarketUrl();
  }

  get cliEntry(): string | null | undefined {
    return this.runtime.cliEntry;
  }

  get cliLaunch(): CliLaunchSettings | undefined {
    return this.runtime.cliLaunch;
  }
}
