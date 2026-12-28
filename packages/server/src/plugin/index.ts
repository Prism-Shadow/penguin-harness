/**
 * The harness's plugin surface — the `@prismshadow/penguin-server/plugin` subpath.
 *
 * The contract is `@prismshadow/penguin-core/plugin` (a plugin is a set of
 * modules) and this module does not re-export it: a plugin imports the contract from
 * core and this subpath only for what its name promises, so a package's import sites say
 * which of the two it needs — a sandbox backend, written against the sandbox vocabulary
 * and nothing else, names core alone. What the harness adds is the set of INTERFACES an
 * plugin module may require — a component class (`AgentService`, whose public surface
 * is its contract) or an `@Interface()` interface class declared
 * beside its owner — reachable as `<module>#<Export>` in a manifest's `requires`.
 *
 * A code plugin reaches the host through this module alone (API shapes, types only, come from
 * `@prismshadow/penguin-server/api`): never a path inside the server, and never a private
 * `library/*` package for a type — those are bundled into the plugin, not resolved from the
 * prefix. So besides the interfaces it carries the capability interfaces a plugin module
 * `@Use`s (the runtime's, the settings', the identity and Session indexes'), and the few small
 * VALUES a route of its own needs. The values are bundled into the plugin as copies, so none of
 * them keeps state a copy would split: they compute from their arguments or the environment,
 * `ensureInstallId` reads (and on a root's first use writes) the data root's `install-id` file,
 * and an HttpError a plugin throws answers with its own status and code because the host knows
 * it by its brand (http/errors.ts, `isHttpError`), not by `instanceof`.
 *
 * A slot or a slot field is as old as the platform that added it: an older platform's check
 * refuses a contribution naming one it does not know, and drops the module's contributions to
 * that slot. A plugin published to npm states the oldest platform it needs.
 */
export type { Channels, Clock, Config, Db, Desktop, Log, Paths } from "../hmr/capabilities.js";
export type { Users } from "@prismshadow/penguin-library-principal";
export type { SessionDrivers, SessionIndex } from "@prismshadow/penguin-library-session";
export type { Settings, UiPrefsStore } from "@prismshadow/penguin-library-setting";
export type { Access, ProjectConfigStore, Projects } from "@prismshadow/penguin-library-project";
export type {
  SessionCategory,
  TraceIndex,
  TraceIndexStore,
  Traces,
} from "@prismshadow/penguin-library-trace";
export type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
export type { DataLayout } from "../mechanisms/data-layout.js";
export type { DeletingFolders, DeletingPlace } from "../mechanisms/deleting-folders.js";
export type { SessionActivity } from "@prismshadow/penguin-library-session/runtime/session-activity";
export type { ListingView } from "@prismshadow/penguin-library-session/runtime/listing-view";
// A plugin that adds or replaces an Agent's State from a package goes through the snapshot import.
export type { AgentConfig, Snapshots } from "@prismshadow/penguin-library-agent/contract";
export type { FileReveal } from "../mechanisms/workspace.js";
export type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
export type { ShellPort } from "@prismshadow/penguin-library-setting/desktop-update-port";
export type { UpgradeCaller, WebSocketUpgrade } from "../http/upgrade-endpoints.js";
export type { MeRoutes, MeRoutesSlots, OwnedPref } from "../http/routes/me.js";
export {
  HttpError,
  badRequest,
  errorBody,
  isHttpError,
} from "@prismshadow/penguin-library-http/errors";
export { publicOriginOf } from "@prismshadow/penguin-library-http/public-origin";
export { parseNonNegativeInt, readJson } from "@prismshadow/penguin-library-http/validate";
// The host's settings vocabulary a browser plugin mounts its limits and its extension switch
// with, and the registry of the Chromes it drives — values that compute from their arguments
// or from the Settings a module already has, so a bundled copy never splits state.
export { readResourceLimit } from "@prismshadow/penguin-library-setting/resource-limits";
export { DEFAULT_BROWSER_LIMIT } from "@prismshadow/penguin-library-setting/resource-limits";
export { BROWSER_EXTENSIONS_KEY } from "@prismshadow/penguin-library-setting/repos/server-settings";
export { BrowserExtensionsRepo } from "@prismshadow/penguin-library-machine/browser-extensions";
export { listingViewOfRequest } from "@prismshadow/penguin-library-session/runtime/listing-view";
export { FsLimiter } from "@prismshadow/penguin-library-agent/tree-purge";
export { requireHuman } from "@prismshadow/penguin-library-auth/require-human";
export { userChannelKey } from "../http/user-channel.js";
export { ensureInstallId } from "@prismshadow/penguin-library-setting/install-id";
export { shellPortOf } from "@prismshadow/penguin-library-setting/desktop-update-port";
export { profileFromEnv } from "@prismshadow/penguin-library-machine/profile";
export type { Sandbox, SandboxSlots } from "@prismshadow/penguin-library-sandbox/service";
export type {
  AgentStateEngines,
  AgentStateEnginesSlots,
} from "@prismshadow/penguin-library-workbench/engines";
export type { Terminals } from "../terminal/manager.js";
export type {
  Sessions,
  SessionServiceIface,
} from "@prismshadow/penguin-library-platform/session-manager";
export type { PendingApproval } from "@prismshadow/penguin-library-session/runtime/approvals";
// A plugin that shows what an Agent's apps run reads the Workbench listing for each page's id
// (`WorkbenchInfo.pageId`), and the usage rows and priced totals for what a page's Sessions cost.
export type { Workbenches } from "@prismshadow/penguin-library-workbench";
export type { UsageStore, UsageQueries } from "@prismshadow/penguin-library-observability";
export type { AgentService } from "../services/agent-service.js";
export type { AgentLifecycle } from "@prismshadow/penguin-library-agent/contract";
export type { AgentConfigService } from "../services/agent-config-service.js";
export type { Messaging, MessagingSlots } from "../runtime/messaging/module.js";
export type {
  PluginConfig,
  PluginConfigField,
  PluginConfiguration,
  PluginConfigSlots,
  SettingsGroupDecl,
} from "@prismshadow/penguin-library-plugin/config";
export type {
  PluginStatusCheck,
  PluginStatusReport,
  PluginStatusSummary,
  PluginStatusVersion,
  SettingsGroupStatus,
} from "@prismshadow/penguin-library-plugin/config-page";
/**
 * The HTTP surface's two route slots: `HttpModule.routes` hands the host a Hono app the module
 * built itself, `HttpModule.mounts` gets the group built by the host and fills it (a
 * {@link RouteMount}). A platform older than `mounts` drops a contribution naming it and keeps
 * the rest of the module, so a bundle compiled against this face cannot crash an older host
 * with a mount (the two-slot split exists for exactly that).
 */
export type { Http, HttpSlots } from "../http/app.js";
export type { RouteGroup, RouteMount } from "../http/app.js";
export type { WebShell, WebShellSlots } from "../http/routes/contributions.js";
export type {
  PluginLibrary,
  PluginLibrarySlots,
} from "@prismshadow/penguin-library-plugin/library-module";
export type {
  PluginCliCommand,
  PluginCliCommandRun,
  PluginCliCommands,
  PluginCliCommandsSlots,
} from "./cli-commands.js";
export type {
  SystemAppData,
  SystemApps,
  SystemAppsSlots,
} from "@prismshadow/penguin-library-plugin/system-app-modules";
export type {
  DeclaredBinding,
  ToolModelBindingCode,
  ToolModelBindingData,
  ToolModelBindings,
  ToolModelBindingsSlots,
  ToolModelBindingTitle,
  ToolModelCandidate,
  ToolModelTestRequest,
  ToolModelTestSubject,
} from "../services/tool-model-bindings.js";
export type {
  ProjectModelRequest,
  ProjectModelRequests,
  ProjectModelScope,
} from "@prismshadow/penguin-library-project/model-requests";

// What a system app a plugin provides needs of the host (PRFC-0036): its own folders in a
// Project, Agent tasks started as a person, the read views, the files it serves its page from,
// the archive guards, and the slots of a Project's creation, the semantic ids and the start page.
export type { AppData, AppDataPaths } from "@prismshadow/penguin-library-setting/app-data";
export type {
  AgentTasks,
  AgentTaskStart,
  AgentTaskState,
  AgentTaskStatus,
} from "../services/agent-tasks.js";
export type { AgentSkills } from "../services/agent-skills.js";
export type { AppSeedData, AppSeeds, AppSeedsSlots } from "../services/app-seeds.js";
export type {
  SemanticIdKindData,
  SemanticIdKinds,
  SemanticIdKindsSlots,
  SemanticIdKindSource,
} from "@prismshadow/penguin-library-project/semantic-id-kinds";
export type { StartPage, StartPageSlots } from "@prismshadow/penguin-library-setting/start-page";
export type { MachineDial, ProjectMachines, ProjectModels } from "./views.js";
export type { ProxyTarget } from "@prismshadow/penguin-library-machine/proxy";
export type { MachineApi } from "@prismshadow/penguin-library-machine/machine-api";
export type { WorkspaceFiles } from "../mechanisms/workspace.js";
export { containedFile, isSafeRelPath, uiFileResponse } from "../http/static-files.js";
export {
  MAX_ARCHIVE_BYTES,
  MAX_ARCHIVE_FILES,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  assertSafeEntryPath,
  unzipBounded,
} from "@prismshadow/penguin-library-http/skill-import-limits";
export type { UnzipLimits } from "@prismshadow/penguin-library-http/skill-import-limits";
export {
  CONTROL_CHARACTER,
  assertDistinctPaths,
  specialEntries,
} from "@prismshadow/penguin-library-http/zip-entries";

export {
  closeSessionResources,
  countSessionResources,
} from "@prismshadow/penguin-library-session/resources";
export type { SessionResourceAccess } from "@prismshadow/penguin-library-session/resources";
