/**
 * The settings domain as a library package: the Settings and UiPrefsStore mechanisms
 * (the contracts a node requires), the attachment size arithmetic those settings govern,
 * the theme packs an admin imports, the account's keyboard-shortcut overrides, the
 * desktop shell relay, and the repos that store them. One package, no server
 * dependencies — packages/server imports these; nothing here imports the server.
 *
 * The repos depend on the Db capability from @prismshadow/penguin-library-db: the
 * database, its schema and migrations live there, and every domain's repo takes the
 * handle as an injected capability.
 *
 * Subpaths:
 * - `.` — the two mechanism contracts (Settings, UiPrefsStore).
 * - `./attachment-limits` — the one place every attachment size number is defined.
 * - `./plugin-module-requests` — the PluginModuleRequests mechanism and its row (PRFC-0031).
 * - `./plugin-module-preinstalls` — the PluginModulePreinstalls mechanism (PRFC-0030).
 * - `./project-data-migrations` — the ProjectDataMigrations mechanism (one-time file migrations).
 * - `./theme-store` — the installed theme packs under the data root.
 * - `./keybindings` — the bounds on the account's keyboard-shortcut overrides.
 * - `./languages-service` — the languages plugins contribute (the listing and the grammars).
 * - `./languages-routes` — the two endpoints that serve them.
 * - `./cli/lang-config` — the CLI's language persistence into the shell startup file.
 * - `./desktop-service` — what the linked desktop shell pushed and the commands relayed to it.
 * - `./desktop-link` — the desktop link: the WebSocket a desktop shell opens to this server.
 * - `./desktop-update-port` — the relay's frames, wired to the link.
 * - `./types` — the domain's API vocabulary.
 * - `./repos` (and per-file) — the storing components, wired by the server's platform.
 */
export { Settings, UiPrefsStore } from "./setting.js";
export {
  Config,
  ConfigService,
  DEFAULT_AUTH_SESSION_TTL_MS,
  DEFAULT_AUTH_SESSION_RENEW_MS,
  PREVIEW_ORIGIN_KEY,
  PENGUIN_GO_ORIGIN_KEY,
  MODELSCOPE_BRIDGE_URL_KEY,
  PLUGIN_MARKET_URL_KEY,
  UPDATE_CHECK_ENABLED_KEY,
  AUTH_SESSION_TTL_MS_KEY,
  AUTH_SESSION_RENEW_MS_KEY,
  type AuthConfigView,
  type RuntimeBootstrapView,
} from "./config-service.js";
export {
  ConfigFile,
  TomlConfigFile,
  YamlConfigFile,
  ConfigCorruptError,
  ConfigConflictError,
  ConfigValidationError,
  projectConfigFile,
  agentConfigFile,
  agentVaultConfigFile,
  orgConfigFile,
  type ConfigFileOptions,
  type TomlConfigFileOptions,
  type ConfigFileWatcher,
  type TableUpdateOutcome,
  type SectionUpdateOutcome,
  type YamlUpdateOutcome,
} from "./config-file.js";
export {
  ALLOWED_SERVER_ENV_KEYS,
  REMOVED_SERVER_ENV_HINTS,
  RemovedServerEnvError,
  SERVER_CLI_OPTIONS_GLOBAL,
  assertNoRemovedServerEnv,
  findRemovedServerEnv,
  getServerCliOptions,
  parseServerCliArgs,
  setServerCliOptions,
  type RemovedEnvEntry,
  type ServerCliOptions,
  type ServerProfile,
} from "./server-env.js";
export { PluginModuleRequests } from "./plugin-module-requests.js";
export type { PluginModuleRequestRow, PluginModuleVia } from "./plugin-module-requests.js";
export { PluginModulePreinstalls } from "./plugin-module-preinstalls.js";
export { ProjectDataMigrations } from "./project-data-migrations.js";
export type { ProjectDataMigrationRow } from "./project-data-migrations.js";
export { ThemeStore } from "./theme-store.js";
export type { ThemeStoreDeps } from "./theme-store.js";
export {
  KEYBINDINGS_SECTION_MAX,
  KEYBINDINGS_ID_MAX,
  KEYBINDINGS_CHORD_MAX,
  KEYBINDINGS_BYTES_MAX,
  validateKeybindings,
} from "./keybindings.js";
export { DesktopService } from "./desktop-service.js";
export type { UpdaterCommand, FolderAccessSender } from "./desktop-service.js";
export {
  FOLDER_ACCESS_TIMEOUT_MS,
  parseUpdaterStatusMessage,
  parseHostCommandsMessage,
  parseTrayStatusMessage,
  parseFolderAccessResultMessage,
  shellPortOf,
  wireShellUpdatePort,
} from "./desktop-update-port.js";
export type { ShellPort, ShellFrames } from "./desktop-update-port.js";
export {
  DesktopLink,
  LINK_REPLACED,
  DESKTOP_LINK_GLOBAL,
  publishDesktopLink,
} from "./desktop-link.js";
export type { LinkSocket } from "./desktop-link.js";
export type { WebFiles } from "./types.js";
export type {
  ThemePackMode,
  ThemePackBase,
  ThemePackSwatch,
  ThemePackAccentPreset,
  ThemePackDto,
  ThemePacksResponse,
  ThemePackImportResponse,
  ThemePackErrorCode,
  ThemeInvalidDetails,
  StoredKeybindings,
  DesktopUpdateStatus,
  DesktopUpdateStatusResponse,
  DesktopWorkResponse,
  DesktopUpdaterStatusMessage,
  DesktopUpdaterCommandMessage,
  DesktopTrayLocale,
  DesktopTrayStatus,
  DesktopTrayPatch,
  DesktopTrayStatusResponse,
  DesktopTrayStatusMessage,
  DesktopTrayCommandMessage,
  DesktopFolderAccessResult,
  DesktopFolderAccessMessage,
  DesktopFolderAccessResultMessage,
  DirAccessResponse,
  DesktopPrivacyPane,
  DesktopOpenPrivacySettingsMessage,
  DesktopOpenWindowMessage,
  HostCommandsResponse,
} from "./types.js";
export { HOST_COMMANDS, LEGACY_HOST_COMMANDS } from "./types.js";
export type {
  HostCommand,
  HostCommandNotice,
  HostCommandOffer,
  HostCommandsMessage,
  HostCommandMessage,
} from "./types.js";

export {
  DEFAULT_BROWSER_LIMIT,
  DEFAULT_TERMINAL_LIMIT,
  readResourceLimit,
  writeResourceLimit,
  type ResourceLimit,
} from "./resource-limits.js";
