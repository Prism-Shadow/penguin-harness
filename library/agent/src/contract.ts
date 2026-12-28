/**
 * The agent domain's mechanisms: AgentConfig (what AgentConfigService implements), Memory
 * (what MemoryService implements), Snapshots (what SnapshotService implements) and
 * AgentLifecycle (what AgentService implements). Moved from the server's mechanisms/agents.ts
 * so the contracts live beside their implementations (services+http+cli restack S3 and S10).
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { AgentAuthor } from "@prismshadow/penguin-core";
import type { ModuleActor } from "@prismshadow/penguin-library-http/plugin-ports";
import type {
  AgentConfigDto,
  AgentConfigUpdateRequest,
  AgentDeletionInfo,
  AgentKernelUpdateResponse,
  MemoryFileResponse,
  MemoryFilesResponse,
  MemoryImportMode,
  MemoryImportResponse,
  MemoryOverviewResponse,
  MemoryScopeInfo,
  PluginUpdateRef,
  SessionMemoryScope,
  VaultResponse,
  VaultUpdateRequest,
} from "./types.js";

export type { ModuleActor };

export interface AgentConfigView {
  agentsMd: string;
  systemConfigYaml: string;
  config: AgentConfigDto;
  stateDir: string;
}

/** One Agent as the list carries it (the service's answer, the list route's projection). */
export interface AgentListItem {
  agentId: string;
  name?: string;
  description?: string;
  /** Who made the Agent (system_config.yaml `author`; missing or unknown = `user`). */
  author: AgentAuthor;
  createdAt?: string;
  /** Last config modification time: the later of system_config.yaml / AGENTS.md mtime. */
  updatedAt?: string;
  /** Tool count: number of tools.builtin + tools.mcpServers entries (MCP counted per server). */
  toolCount: number;
  /** Agent State version number (missing field treated as 1). */
  version: number;
  /** Whether the config's kernel stamp is behind the current defaults generation (missing stamp = outdated) — the list card's update hint. */
  kernelOutdated: boolean;
  /** Number of vault keys. */
  vaultKeyCount: number;
  /** Number of scheduled tasks (count of .toml files directly under schedule/, including invalid ones; archived files under schedule/expired/ are not counted). */
  scheduleCount: number;
  /** Workbench folders with a manifest, including ones with a load error. */
  workbenchCount: number;
  /** Distinct packages with at least one installed Agent part. */
  pluginCount?: number;
  /** Number of installed Skills (count of skills/<name>/ directories that contain a SKILL.md). */
  skillCount: number;
  /** Number of installed hook packages (hooks/<name>/ directories with a hooks.json). */
  hookCount: number;
  /** Installed skills and hook packages the library has a newer version of, by plugin, each carrying that library version. */
  pluginUpdates: PluginUpdateRef[];
  /** Installed plugins whose copy is newer than the library's, each carrying the library's (older) version. */
  pluginsAhead?: PluginUpdateRef[];
  /** Number of memory topic files across every scope directory under memory/ (independent of the memory switch, like skillCount). */
  memoryCount: number;
  /** The content revision of the Agent's own picture (the agent domain library's agent-avatar); absent when it has none. */
  avatarRev?: string;
  /** Present on the system Agent only (core state/system-agent.ts). */
  system?: true;
}

/** What a new Agent starts with, besides its id. Every field is optional. */
export interface AgentCreation {
  /** Display name; the id when omitted (an imported package keeps its own instead). */
  name?: string;
  description?: string;
  /** Who is creating it; `user` when omitted. An imported package keeps its own. */
  author?: AgentAuthor;
  /** Library plugin names to install into it. */
  plugins?: readonly string[];
  /** Whether the library's default-install plugins join `plugins`; omitted = true. */
  defaultPlugins?: boolean;
  /** Skills to import from a directory the creator picked. */
  directory?: { path: string; names: readonly string[] };
  /** An Agent package (the import route's) to start from instead of the default template. */
  archive?: AgentPackage;
  /** Who creates it, for the `plugins`' server modules (PRFC-0031). */
  actor?: ModuleActor | null;
}

/** AgentConfig: the mechanism AgentConfigService implements. */
@Interface()
export abstract class AgentConfig {
  abstract exists(projectId: string, agentId: string): Promise<boolean>;
  abstract requireExists(projectId: string, agentId: string): Promise<void>;
  /** Whether the Agent is the Project's system Agent (core state/system-agent.ts). */
  abstract isSystemAgent(projectId: string, agentId: string): Promise<boolean>;
  /** Whether the Agent is built in, and so never deleted: the system Agent counts only as itself. */
  abstract isBuiltinAgent(projectId: string, agentId: string): Promise<boolean>;
  abstract readCardMeta(
    projectId: string,
    agentId: string,
  ): Promise<{
    name?: string;
    description?: string;
    author: AgentAuthor;
    toolCount: number;
    /** Package owners from valid stored MCP entries, omitted if the config could not be read. */
    mcpPluginNames?: string[];
    version: number;
    kernelOutdated: boolean;
    system?: true;
  }>;
  abstract getConfig(projectId: string, agentId: string): Promise<AgentConfigView>;
  abstract updateConfig(
    projectId: string,
    agentId: string,
    req: AgentConfigUpdateRequest,
  ): Promise<void>;
  /** Writes `author` only into a config that has none; false when it had one or there is no config. */
  abstract stampMissingAuthor(
    projectId: string,
    agentId: string,
    author: AgentAuthor,
  ): Promise<boolean>;
  abstract resetConfig(projectId: string, agentId: string): Promise<void>;
  abstract kernelUpdate(projectId: string, agentId: string): Promise<AgentKernelUpdateResponse>;
  abstract insertTemplatePlaceholder(
    projectId: string,
    agentId: string,
    feature: "vault" | "skills" | "schedules",
  ): Promise<AgentConfigView>;
  abstract getVault(projectId: string, agentId: string): Promise<VaultResponse>;
  abstract updateVault(
    projectId: string,
    agentId: string,
    req: VaultUpdateRequest,
  ): Promise<VaultResponse>;
}

/** Memory: the mechanism MemoryService implements. */
@Interface()
export abstract class Memory {
  abstract overview(projectId: string, agentId: string): Promise<MemoryOverviewResponse>;
  abstract insertTemplatePlaceholder(
    projectId: string,
    agentId: string,
  ): Promise<MemoryOverviewResponse>;
  abstract listScopes(projectId: string, agentId: string): Promise<MemoryScopeInfo[]>;
  abstract listSessionFiles(
    projectId: string,
    agentId: string,
    workspace: string,
    changed: string[],
  ): Promise<SessionMemoryScope[]>;
  abstract listFiles(
    projectId: string,
    agentId: string,
    scopeKey: string,
  ): Promise<MemoryFilesResponse>;
  /** `filePath` is the file's place in the scope: a topic's name, or `<folder>/<path>` for a file it keeps. */
  abstract readFile(
    projectId: string,
    agentId: string,
    scopeKey: string,
    filePath: string,
  ): Promise<MemoryFileResponse>;
  /** The scope folder as a zip. */
  abstract exportScope(projectId: string, agentId: string, scopeKey: string): Promise<Uint8Array>;
  abstract importScope(
    projectId: string,
    agentId: string,
    scopeKey: string,
    request: { mode: MemoryImportMode; confirm: boolean; payload?: unknown; dataBase64?: string },
  ): Promise<MemoryImportResponse>;
  /** `filePath` as in `readFile`; a topic goes together with the folder of files it keeps. */
  abstract deleteFile(
    projectId: string,
    agentId: string,
    scopeKey: string,
    filePath: string,
  ): Promise<void>;
}

/** A package an import swaps in: a zip of the Agent's directory, or a `.tar.gz` snapshot. */
export interface AgentPackage {
  bytes: Buffer<ArrayBufferLike>;
  /** Given the package's `traces/` once its State is in place, before the staging goes. */
  landTraces?: (dir: string) => Promise<void>;
}

/** Snapshots: the mechanism SnapshotService implements. */
@Interface()
export abstract class Snapshots {
  abstract currentVersion(projectId: string, agentId: string): Promise<number>;
  abstract importArchive(
    projectId: string,
    agentId: string,
    pkg: AgentPackage,
    opts: { preSnapshot: boolean },
  ): Promise<{ version: number; backup?: string }>;
}

/** AgentLifecycle: the mechanism AgentService implements — the list, the creation, the delete and the plugin update surface. */
@Interface()
export abstract class AgentLifecycle {
  abstract listAgents(projectId: string): Promise<AgentListItem[]>;
  /**
   * The Agents {@link listAgents} lists, in its order, by name alone (the id where a card has
   * none): for a caller that shows no card, and so should not pay for the plugins, the Vault and
   * the memory of every Agent.
   */
  abstract agentNames(projectId: string): Promise<{ agentId: string; name: string }[]>;
  /** Every id `createAgent` refuses as taken, as names only, including a folder that does not list. */
  abstract takenAgentIds(projectId: string): Promise<string[]>;
  /**
   * Moves the Agent's folder out of the agents directory in one rename and drops its index row,
   * so it is gone from every list and route at once; its files are then removed in the background,
   * as the returned deletion reports. Refuses a built-in Agent, and a folder another program
   * holds open (409 `agent_folder_busy`, nothing deleted).
   */
  abstract deleteAgent(projectId: string, agentId: string): Promise<AgentDeletionInfo>;
  /** Where one deletion stands; null once it is unknown here (finished long ago, or never was). */
  abstract agentDeletion(projectId: string, deletionId: string): AgentDeletionInfo | null;
  /** Removes whatever deleted Agents left behind when the server last stopped mid-removal. */
  abstract resumeDeletions(): Promise<void>;
  abstract createAgent(
    projectId: string,
    agentId: string,
    creation?: AgentCreation,
  ): Promise<AgentListItem>;
  abstract pluginVersion(
    projectId: string,
    agentId: string,
    pluginName: string,
  ): Promise<{ installed: string | null; library: string | null }>;
  abstract updatePlugin(projectId: string, agentId: string, pluginName: string): Promise<void>;
}
