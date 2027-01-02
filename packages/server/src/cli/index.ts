/**
 * The server package's CLI module: the five resource commands (agent/project/schedule/cost/config)
 * as @Component contributions to the CLI's `CliCommandsModule.commands` slot, the org command
 * as a contribution to this package's own `CompanyCommandsModule.commands` slot
 * (`companyCommands()`), and the server-backed command code they share (approval parsing,
 * agent listing, `--root` resolution, language persistence). `penguin browser` is not here: it is
 * the browser-automation plugin's CLI module, which the CLI's build compiles in. The connection client,
 * stored sign-in, terminal input and table renderer live in the CLI face
 * (`@prismshadow/penguin-library-cli`) and are re-exported here.
 *
 * The CLI collects the contributions at boot (its generated table carries this package's
 * manifest) and imports the shared code back through this subpath; type-only DTO shapes the
 * CLI commands mention re-export here as well, so the CLI names only this subpath.
 */
import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { assertNoLegacyKitData } from "@prismshadow/penguin-core";
import { pluginDataPaths } from "@prismshadow/penguin-library-http/data-dirs";
import { acquireRootOwner } from "../lock.js";
import type { IfaceTable, ManifestTable } from "@prismshadow/penguin-core/kernel";
import { loadTypeScript } from "@prismshadow/penguin-library-http/typescript";
import { committedAssetsDir } from "@prismshadow/penguin-library-plugin/loader";
import { ensurePluginPlatformPorts } from "../plugin/platform-ports.js";
import {
  bootCompanyCommands as bootCompanyCommandsWithTable,
  type CompanyCommand,
} from "@prismshadow/penguin-library-organization/cli";

export * from "./i18n.js";
export * from "@prismshadow/penguin-library-session/cli";
export {
  CompanyCommands,
  CompanyCommandsModule,
  OrgCommand,
  companyCommands,
  registerOrgCommand,
  type CompanyCommand,
  type CompanyCommandsSlots,
} from "@prismshadow/penguin-library-organization/cli";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCompanyIfacesTable(value: unknown): value is IfaceTable & { modules: ManifestTable } {
  return (
    isRecord(value) &&
    isRecord(value.ifaces) &&
    isRecord(value.types) &&
    isRecord(value.modules) &&
    Object.values(value.modules).every((entry) => isRecord(entry))
  );
}

/**
 * Boots `CompanyCommandsModule` against this package's generated interface table, which is loaded
 * for it. For the tests, and kept as a public export: the CLI asks {@link companyCommands}, which
 * answers with the same commands without either.
 */
export async function bootCompanyCommands(): Promise<readonly CompanyCommand[]> {
  const { default: serverIfaces } = await import("../ifaces.json", { with: { type: "json" } });
  const table: {
    readonly ifaces: typeof serverIfaces.ifaces;
    readonly types: typeof serverIfaces.types;
    readonly modules: typeof serverIfaces.modules;
  } = serverIfaces;
  if (!isCompanyIfacesTable(table)) {
    throw new Error("Server ifaces.json is missing required ifaces, types, or modules tables");
  }
  return bootCompanyCommandsWithTable(table);
}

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
} from "../api/types.js";

/** Claim the selected Home's preview before the CLI writes any build output. */
export async function prepareKitPreview(
  directory: string,
  root: string,
): Promise<{
  dir: string;
  build: string;
  compiler: Awaited<ReturnType<typeof loadTypeScript>> | null;
  open(): Promise<string>;
}> {
  const dir = await realpath(directory);
  await assertNoLegacyKitData(dir);
  const home = path.resolve(root);
  const paths = pluginDataPaths(home, "kit", `${path.basename(dir)}-dev`);
  const claim = await acquireRootOwner(paths.stateDir);
  if (!claim.ok) throw Error(`Kit preview already running for ${paths.dataDir}`);
  // HTTP close does not guarantee that the last handler has finished writing.
  process.once("exit", claim.owner.release);
  ensurePluginPlatformPorts();
  // Distribution packages already have an ESM entry; open it without loading TypeScript.
  const compiler = existsSync(path.join(dir, "index.ts"))
    ? await loadTypeScript(await committedAssetsDir(home))
    : null;
  const build = compiler ? path.join(paths.cacheDir, "build") : dir;
  if (compiler) {
    await rm(build, { recursive: true, force: true });
    await mkdir(build);
    await writeFile(path.join(build, "package.json"), JSON.stringify({ type: "module" }));
  }
  return {
    dir,
    build,
    compiler,
    async open() {
      const { serveWorkbench } = await import("./kit-run.js");
      return serveWorkbench(dir, paths, build);
    },
  };
}
