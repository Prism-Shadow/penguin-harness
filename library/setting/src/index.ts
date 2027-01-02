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
export { BackgroundImageStore, Settings, UiPrefsStore } from "./setting.js";
export type { StoredBackgroundImage } from "./setting.js";
export {
  accountPrefsRoutes,
  BACKGROUND_IMAGE_MAX_CHARS,
  type AccountPrefs,
  type AccountPrefsResponse,
  type AccountPrefsRouteDeps,
  type BackgroundImagePutResponse,
  type BackgroundImageRequest,
  type BackgroundImageResponse,
  type BackgroundSettingsDto,
  type OwnedPref,
  type PinnedBalance,
} from "./account-prefs-routes.js";
export { validateAccountSettings } from "./account-settings.js";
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
export type { WebFiles } from "./theme-store.js";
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
  DesktopUpdateAutoCheck,
  DesktopUpdateAutoCheckRequest,
  DesktopUpdateAutoCheckMessage,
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
export { SETTINGS_SCHEMA, SettingsSchema } from "./schema.js";
export { default } from "./plugin.js";
