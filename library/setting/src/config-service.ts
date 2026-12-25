/**
 * Unified server configuration service (`ConfigStore` / `ConfigService`).
 *
 * Hides configuration origin (process bootstrap env/CLI flags vs SQLite
 * `server_settings` vs canonical scoped config files) behind one narrow L1
 * contract so downstream domains (such as `library/auth`, update-check, and
 * plugin-market) never read `process.env` or touch config files directly.
 *
 * HMR compatibility (Option B):
 * - Process-scoped bootstrap inputs (`root`, `host`, bound `port`, `webDist`,
 *   `trustProxy`, `seedAdminPassword`, `cliEntry`, `portFile`) remain in the
 *   runtime's `platform.config` resource across hot swaps.
 * - `ConfigService` itself lives inside the platform module tree (rebuilt on
 *   every swap) and claims `Config` from the runtime as its read-only bootstrap
 *   layer, overlaying `server_settings` from `Db` on top.
 */
import { Component, Interface, Use, type Opaque } from "@prismshadow/penguin-core/kernel";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import type { Settings } from "./setting.js";
import {
  type ConfigFileCoordinator,
  sharedConfigFileCoordinator,
} from "./config-file-coordinator.js";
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
  devAppPort?: number;
  profile: ServerProfile;
  machine: boolean;
}

/** ConfigStore: unified, source-agnostic config and canonical file coordinator. */
@Interface()
export abstract class ConfigStore {
  abstract getAuthConfig(): AuthConfigView;
  abstract getBootstrap(): RuntimeBootstrapView;
  abstract getPreviewOrigin(): string | null;
  abstract setPreviewOrigin(origin: string | null): void;
  abstract getPenguinGoOrigin(): string | null;
  abstract setPenguinGoOrigin(origin: string | null): void;
  abstract getModelScopeBridgeUrl(): string | null;
  abstract setModelScopeBridgeUrl(url: string | null): void;
  /** `undefined` = use built-in default market URL; `null` = disabled (`off`); string = custom URL. */
  abstract getPluginMarketUrl(): string | null | undefined;
  abstract setPluginMarketUrl(url: string | null | undefined): void;
  abstract getUpdateCheckEnabled(): boolean;
  abstract setUpdateCheckEnabled(enabled: boolean): void;
  abstract files(): Opaque<"ConfigFileCoordinator", ConfigFileCoordinator>;
}

function readJsonString(settings: Settings, key: string): string | null | undefined {
  const raw = settings.get(key);
  if (raw === null) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null) return null;
    return typeof parsed === "string" && parsed.trim() !== "" ? parsed.trim() : null;
  } catch {
    return undefined;
  }
}

function readPositiveMs(settings: Settings, key: string, fallback: number): number {
  const raw = settings.get(key);
  if (raw === null) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "number" && Number.isSafeInteger(parsed) && parsed > 0
      ? parsed
      : fallback;
  } catch {
    return fallback;
  }
}

@Component()
export class ConfigService implements ConfigStore {
  @Use() private readonly config!: Config;
  @Use() private readonly settings!: Settings;
  private coordinator!: ConfigFileCoordinator;

  setup(): void {
    this.coordinator = sharedConfigFileCoordinator(this.config.root);
  }

  getAuthConfig(): AuthConfigView {
    const ttlDefault = this.config.authSessionTtlMs || DEFAULT_AUTH_SESSION_TTL_MS;
    const renewDefault = this.config.authSessionRenewMs || DEFAULT_AUTH_SESSION_RENEW_MS;
    const authSessionTtlMs = readPositiveMs(this.settings, AUTH_SESSION_TTL_MS_KEY, ttlDefault);
    const authSessionRenewMs = Math.min(
      authSessionTtlMs,
      readPositiveMs(this.settings, AUTH_SESSION_RENEW_MS_KEY, renewDefault),
    );
    return {
      seedAdminPassword: this.config.seedAdminPassword,
      authSessionTtlMs,
      authSessionRenewMs,
    };
  }

  getBootstrap(): RuntimeBootstrapView {
    const cli = getServerCliOptions();
    return {
      root: this.config.root,
      host: this.config.host,
      port: this.config.port,
      webDist: this.config.webDist,
      trustProxy: this.config.trustProxy,
      cliEntry: this.config.cliEntry ?? null,
      portFile: this.config.portFile,
      ...(this.config.devAppPort !== undefined ? { devAppPort: this.config.devAppPort } : {}),
      profile: cli.profile ?? "release",
      machine: cli.machine === true,
    };
  }

  getPreviewOrigin(): string | null {
    const stored = readJsonString(this.settings, PREVIEW_ORIGIN_KEY);
    if (stored !== undefined) return stored;
    // HMR Option B fallback: honor an older runtime's published `previewOrigin` when DB has no override.
    return this.config.previewOrigin ?? null;
  }

  setPreviewOrigin(origin: string | null): void {
    this.settings.set(PREVIEW_ORIGIN_KEY, JSON.stringify(origin));
  }

  getPenguinGoOrigin(): string | null {
    const stored = readJsonString(this.settings, PENGUIN_GO_ORIGIN_KEY);
    if (stored !== undefined) return stored;
    return this.config.penguinGoOrigin ?? null;
  }

  setPenguinGoOrigin(origin: string | null): void {
    this.settings.set(PENGUIN_GO_ORIGIN_KEY, JSON.stringify(origin));
  }

  getModelScopeBridgeUrl(): string | null {
    const stored = readJsonString(this.settings, MODELSCOPE_BRIDGE_URL_KEY);
    if (stored !== undefined) return stored;
    return this.config.modelscopeBridgeUrl ?? null;
  }

  setModelScopeBridgeUrl(url: string | null): void {
    this.settings.set(MODELSCOPE_BRIDGE_URL_KEY, JSON.stringify(url));
  }

  getPluginMarketUrl(): string | null | undefined {
    const stored = readJsonString(this.settings, PLUGIN_MARKET_URL_KEY);
    if (stored !== undefined) return stored;
    // HMR Option B fallback: honor an older runtime's published `pluginMarketUrl` when DB has no override.
    return this.config.pluginMarketUrl;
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

  files(): Opaque<"ConfigFileCoordinator", ConfigFileCoordinator> {
    return this.coordinator ?? sharedConfigFileCoordinator(this.config.root);
  }
}
