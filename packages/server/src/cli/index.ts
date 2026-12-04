/**
 * The server package's CLI module: the five resource commands (agent/project/schedule/cost/config)
 * as @Component contributions to the CLI's `CliCommandsModule.commands` slot, the org command
 * as a contribution to this package's own `CompanyCommandsModule.commands` slot
 * (`bootCompanyCommands()`), and the server-backed command code they share (approval parsing,
 * agent listing, `--root` resolution, language persistence). `penguin browser` is not here: it is
 * the browser-automation plugin's CLI module, which the CLI's build compiles in. The connection client,
 * stored sign-in, terminal input and table renderer live in the CLI face
 * (`@prismshadow/penguin-library-cli`) and are re-exported here.
 *
 * The CLI collects the contributions at boot (its generated table carries this package's
 * manifest) and imports the shared code back through this subpath; type-only DTO shapes the
 * CLI commands mention re-export here as well, so the CLI names only this subpath.
 */
export * from "./i18n.js";
export * from "./approval.js";
export * from "./agents.js";
export * from "./auth-session.js";
export * from "@prismshadow/penguin-library-cli/console-input";
export {
  type Connection,
  connectionLabel,
  isLoopbackUrl,
  normalizeServerUrl,
  autoStartEntry,
  autoStartServer,
  resolveConnection,
} from "@prismshadow/penguin-library-cli/connection";
export * from "@prismshadow/penguin-library-cli/client";
export * from "./table.js";
export * from "@prismshadow/penguin-library-cli/cut-text";
export * from "./zip-folder.js";
export { resolveRootOption } from "./root-option.js";
export * from "./lang-config.js";
export * from "./render.js";
export * from "./server-session.js";
export * from "./company.js";
export * from "./commands/agent.js";
export * from "./commands/cost.js";
export * from "./commands/project.js";
export * from "./commands/schedule.js";
export * from "./commands/config.js";
export * from "./commands/org.js";
export type {
  ClientMessages,
  ClientText,
  CliHostMessages,
} from "@prismshadow/penguin-library-cli/messages";

// DTO shapes the CLI's own commands mention (type-only; nothing of the server loads at runtime).
export type {
  AgentSummary,
  AgentsResponse,
  CompactionConfigInspectResponse,
  CompactionHookSummaryDto,
  CompactionPreviewResult,
  GoalServerEvent,
  InstalledPlugin,
  InstalledPluginsResponse,
  MeResponse,
  MessagesResponse,
  ModelRefDto,
  ModelsResponse,
  OrgCalendarItem,
  OrgCalendarResponse,
  OrgCalendarWriteResponse,
  OrgChannelDetail,
  OrgChannelItem,
  OrgChannelMessage,
  OrgChannelMessagesResponse,
  OrgChannelNoticeKind,
  OrgChannelsResponse,
  OrgChartResponse,
  OrgDeskResponse,
  OrgEmployeeItem,
  OrgFinanceResponse,
  OrgHandbookFileResponse,
  OrgHandbookFilesResponse,
  OrgTicketDetail,
  OrgTicketItem,
  OrgTicketPriority,
  OrgTicketStartResponse,
  OrgTicketStatus,
  OrgTicketsResponse,
  OrganizationDetail,
  OrganizationsResponse,
  PluginCliCommandInfo,
  PluginCliCommandInputFile,
  PluginCliCommandOutputFile,
  PluginCliCommandRunRequest,
  PluginCliCommandRunResponse,
  PluginCliCommandsResponse,
  PluginLibraryResponse,
  SessionCreateResponse,
  SessionInfo,
  SessionResponse,
  SessionsResponse,
  TaskCreateResponse,
} from "../api/types.js";
