/**
 * The server package's CLI module: the five resource commands (agent/project/schedule/cost/config)
 * as @Component contributions to the CLI's `CliCommandsModule.commands` slot, and the server-backed
 * command code they share (approval parsing, agent listing, `--root` resolution, language
 * persistence). `penguin browser` and `penguin org` are not here: they are the browser-automation
 * and agent-company plugins' CLI modules, which the CLI's build compiles in. The connection client,
 * stored sign-in, terminal input and table renderer live in the CLI face
 * (`@prismshadow/penguin-library-cli`) and are re-exported here.
 *
 * The CLI collects the contributions at boot (its generated table carries this package's
 * manifest) and imports the shared code back through this subpath; type-only DTO shapes the
 * CLI commands mention re-export here as well, so the CLI names only this subpath.
 */
export * from "./i18n.js";
export * from "@prismshadow/penguin-library-session/cli";
export * from "@prismshadow/penguin-library-agent/cli";
export * from "@prismshadow/penguin-library-auth/cli";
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
export * from "@prismshadow/penguin-library-cli/table";
export * from "@prismshadow/penguin-library-cli/cut-text";
export * from "@prismshadow/penguin-library-cli/zip-folder";
// `penguin plugin install <file.tgz>` unpacks a package tarball with the installer's own reader.
export {
  extractTarballToDirectory,
  TarballError,
} from "@prismshadow/penguin-library-plugin/tarball";
export { resolveRootOption } from "@prismshadow/penguin-library-cli/root-option";
export {
  applyLanguageToRc,
  restartShell,
  resolveShellRc,
  upsertBlock,
} from "@prismshadow/penguin-library-setting/cli/lang-config";
export type { ShellKind, ShellRc } from "@prismshadow/penguin-library-setting/cli/lang-config";
export * from "@prismshadow/penguin-library-observability/cli/cost";
export * from "@prismshadow/penguin-library-observability/cli/cost.messages";
export * from "@prismshadow/penguin-library-project/cli";
export type {
  ClientMessages,
  ClientText,
  CliHostMessages,
} from "@prismshadow/penguin-library-cli/messages";

// DTO shapes the CLI's own commands mention (type-only; nothing of the server loads at runtime).
export type {
  AgentSummary,
  AgentsResponse,
  GoalServerEvent,
  InstalledPlugin,
  InstalledPluginsResponse,
  MeResponse,
  MessagesResponse,
  ModelRefDto,
  ModelsResponse,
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
} from "../api/types.js";
