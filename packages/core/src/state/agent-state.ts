/**
 * Loading and initialization of Agent State (semantics modeled on Hugging Face model loading).
 *
 * - Initializes when the target Agent directory is empty (no `system_config.yaml`): creates
 *   `agent_state/`, `tools/`, `memory/`, `skills/`, and the sibling `scratchpad/`, and writes
 *   the default `system_config.yaml` and `AGENTS.md`.
 * - Otherwise loads the existing system config and editable Prompt for the given `agentId`.
 *
 * The full runtime Prompt is rendered from the system-level Prompt template in
 * `system_config.yaml`; placeholders in the template are replaced with `AGENTS.md` and the
 * concrete Session runtime environment fields. Built-in tools and MCP Server config
 * come from `system_config.yaml`.
 */
import fs from "node:fs/promises";
import * as fsSync from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMap, isSeq, parseDocument, parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type { YAMLSeq } from "yaml";
import { libraryPluginPackage, loadPreinstalledPlugins } from "../plugin/library-reader.js";
import type { HookManifest, LibraryPlugin } from "../plugin/library-reader.js";
import type { HookCommand } from "../plugin/library.js";
import { readInstalledIcon } from "../plugin/icon.js";
import type { IconImage } from "../plugin/icon.js";
import { iconFileName, isIconFileName } from "../plugin/icon-format.js";
import { parseSkillFrontmatter } from "../plugin/skill-frontmatter.js";
import type { SkillMetadata } from "../plugin/skill-frontmatter.js";
import type { MCPServerConfig, ToolConfig, ToolDefinitionConfig } from "../interfaces/index.js";
import {
  PLUGIN_ROOT_REF,
  collectVaultRefs,
  mapConfigStrings,
  needsSignIn,
  readsVaultReferences,
  resolveMCPServer,
  withoutMcpPublicMetadata,
} from "../environment/mcp/config.js";
import { atomicWriteFile } from "../internal/atomic-write.js";
import {
  assertPluginWorkbenchesInstallable,
  installPluginWorkbenches,
} from "./plugin-workbenches.js";
import { loadAgentVault } from "./agent-vault.js";
import { assertValidId, isValidId } from "./ids.js";
import { isWindowsReservedName, WINDOWS_RESERVED_RULE } from "./reserved-names.js";
import {
  AGENT_ID_PLACEHOLDER,
  AGENTS_MD_PLACEHOLDER,
  VAULT_KEYS_PLACEHOLDER,
  SKILL_METADATA_PLACEHOLDER,
  CWD_PLACEHOLDER,
  PROVIDER_PLACEHOLDER,
  MODEL_ID_PLACEHOLDER,
  DATE_PLACEHOLDER,
  MEMORY_PLACEHOLDER,
  VAULT_PLACEHOLDER,
  SKILLS_PLACEHOLDER,
  SCHEDULES_PLACEHOLDER,
  SCHEDULE_LIST_PLACEHOLDER,
  SCHEDULE_LIST_EMPTY_NOTE,
  WORKSPACE_MEMORY_DIR_PLACEHOLDER,
  WORKSPACE_MEMORY_INDEX_PLACEHOLDER,
  USER_MEMORY_INDEX_PLACEHOLDER,
  MEMORY_INDEX_EMPTY_NOTE,
  MEMORY_INDEX_MAX_LINES,
  MEMORY_INDEX_MAX_CHARS,
  DEFAULT_MEMORY_PROMPT,
  DEFAULT_MEMORY_WORKSPACE_PROMPT,
  DEFAULT_VAULT_PROMPT,
  DEFAULT_SKILLS_PROMPT,
  DEFAULT_SCHEDULES_PROMPT,
  type MemoryConfig,
  type VaultConfig,
  type SkillsConfig,
  type SchedulesConfig,
  agentStateVersion,
  defaultAgentsMd,
  defaultSystemConfig,
  resolveCodemodeMode,
  OS_VERSION_PLACEHOLDER,
  PLATFORM_PLACEHOLDER,
  PROJECT_DIR_PLACEHOLDER,
  SESSION_ID_PLACEHOLDER,
  SHELL_PLACEHOLDER,
  type SystemConfig,
} from "./default-config.js";
import {
  builtinProjectAgentPresets,
  SYSTEM_AGENT_ID,
  systemAgentPreset,
  type AgentPreset,
} from "./builtin-agents.js";
import { isSystemAgentConfig } from "./system-agent.js";
import { ensureUserMemoryDir, type SessionMemory } from "./memory.js";
import {
  agentDir,
  agentsMdPath,
  agentStateDir,
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  hooksDir,
  memoryDir,
  resolveRoot,
  scheduleDir,
  scratchpadDir,
  skillsDir,
  systemConfigPath,
  toolsDir,
} from "./paths.js";

// The id rule lives in its own module, which a code plugin bundles through core's plugin subpath.
export { assertValidId, isValidId };
export type { IdKind } from "./ids.js";

/** A loaded Agent State handle. */
export interface AgentState {
  root: string;
  projectId: string;
  agentId: string;
  stateDir: string;
  systemConfig: SystemConfig;
  /** `AGENTS.md` as read when the State was loaded. A Session never runs on a State object it did not load itself: every model context is assembled from a fresh `loadAgentState` (see Agent.createSession). */
  agentsMd: string;
}

export interface SessionEnvironmentValues {
  sessionId: string;
  cwd: string;
  /** The Agent id this Session belongs to (system Prompt placeholder {{AGENT_ID}}). */
  agentId: string;
  /** Absolute path to this Project's directory — PenguinHarness's app data root, injected via {{PROJECT_DIR}} and shown to the model as the Environment's "App Data Dir" line (Agent State/scratchpad paths live under its `agents/`). */
  projectDir: string;
  /** The session model's provider group (system Prompt placeholder {{PROVIDER}}; paired with modelId to form the model reference). */
  provider: string;
  /** The session model's upstream model id (system Prompt placeholder {{MODEL_ID}}). */
  modelId: string;
  platform: string;
  osVersion: string;
  /** The shell command sessions run in (system Prompt placeholder {{SHELL}}; e.g. "bash", "pwsh") — tells the model which command syntax exec_command speaks. */
  shell: string;
  date: string;
  /** Whether the `penguin mcp` CLI host bridge is reachable from `exec_command` in this Session (defaults to true when `exec_command` is enabled). */
  mcpCliReachable?: boolean;
}

/** Reads the Agent's `AGENTS.md` as it is on disk right now; a missing file reads as the default content (see `loadAgentState`). */
export async function readAgentsMd(
  root: string,
  projectId: string,
  agentId: string,
): Promise<string> {
  const mdPath = agentsMdPath(root, projectId, agentId);
  return (await fileExists(mdPath)) ? await fs.readFile(mdPath, "utf8") : defaultAgentsMd();
}

/**
 * THE Agent State loader — the one function behind initialization and rotation alike.
 *
 * Loads the State as it is on disk right now (`system_config.yaml` and `AGENTS.md`). With
 * `init` given and no `system_config.yaml` present, the directory is treated as a new Agent
 * and initialized first (structure, default config, preinstalled Skills; `init.preset`
 * applies there only) — the create-or-load entry `createAgent` and project provisioning use.
 * Without `init`, a missing Agent throws: the other caller is a model context opening —
 * Session creation, the context a completed compaction opens, a resume that finds its
 * context closed — which must never re-create a deleted Agent as a side effect. Either way
 * an edit to the Agent State lands in the next context and never in the one that is
 * running; the snapshot a long-lived Agent object holds is not what a Session runs on.
 * Docs: /docs/agent-loop § "Compaction".
 */
export async function loadAgentState(opts?: {
  agentId?: string;
  projectId?: string;
  root?: string;
  /** Initialize a not-yet-initialized Agent instead of throwing (`preset` applies on that path only; an existing Agent is never overwritten). */
  init?: { preset?: AgentPreset };
}): Promise<AgentState> {
  const root = opts?.root ?? resolveRoot();
  const projectId = opts?.projectId ?? DEFAULT_PROJECT_ID;
  const agentId = opts?.agentId ?? DEFAULT_AGENT_ID;

  // Validate before building paths, to prevent path traversal.
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);

  const stateDir = agentStateDir(root, projectId, agentId);
  const configPath = systemConfigPath(root, projectId, agentId);

  if (await fileExists(configPath)) {
    // Load path: the State as it is on disk.
    const parsed = parseYaml(await fs.readFile(configPath, "utf8")) as unknown;
    // Defensive check: if the file is empty/corrupted, parseYaml may return null/a non-object,
    // or system_prompt may be missing — otherwise "undefined" would get spliced into the system
    // Prompt. Throw a clear error when validation fails.
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      typeof (parsed as SystemConfig).system_prompt !== "string"
    ) {
      throw new Error(
        `Invalid Agent State config: ${configPath} is empty, corrupted, or missing the system_prompt field.`,
      );
    }
    const systemConfig = parsed as SystemConfig;
    if (
      resolveCodemodeMode(systemConfig.codemode) === "on" &&
      !isSystemAgentConfig(agentId, systemConfig)
    ) {
      await ensureCodemodeSkillInstalled(root, projectId, agentId);
    }
    return {
      root,
      projectId,
      agentId,
      stateDir,
      systemConfig,
      agentsMd: await readAgentsMd(root, projectId, agentId),
    };
  }

  if (!opts?.init) {
    throw new Error(`Agent State is not initialized: ${configPath} does not exist.`);
  }

  // Init path: create the directory structure and write default config (preset only takes effect here).
  await Promise.all([
    fs.mkdir(stateDir, { recursive: true }),
    fs.mkdir(toolsDir(root, projectId, agentId), { recursive: true }),
    // Creates memory/user/ (and memory/ above it) with an empty MEMORY.md, so the User scope
    // exists from the Agent's first day; Workspace scopes appear at Session creation.
    ensureUserMemoryDir(root, projectId, agentId),
    fs.mkdir(skillsDir(root, projectId, agentId), { recursive: true }),
    fs.mkdir(hooksDir(root, projectId, agentId), { recursive: true }),
    fs.mkdir(scratchpadDir(root, projectId, agentId), { recursive: true }),
  ]);
  const preset = opts.init.preset;
  const systemConfig: SystemConfig = {
    ...defaultSystemConfig(),
    ...(preset?.name !== undefined ? { name: preset.name } : {}),
    ...(preset?.description !== undefined ? { description: preset.description } : {}),
    ...(preset?.system === true ? { system: true } : {}),
  };
  const agentsMd = preset?.agentsMd ?? defaultAgentsMd();
  // Only installs the plugins specified by preset (a plain newly created Agent gets none
  // pre-installed). A default_agent with no preset (e.g. created on first CLI run) still gets
  // the library's preinstalled set (plugins marked `preinstall: false` stay manual-install) —
  // the install policy follows Agent identity, not whether creation came from the server or
  // was done directly via SDK/CLI.
  // Skills have no dedicated tool: metadata is injected via {{SKILL_METADATA}}, and the model
  // reads SKILL.md with shell and follows it. Hook packages run at the loop's hook points.
  const plugins =
    preset === undefined && agentId === DEFAULT_AGENT_ID
      ? loadPreinstalledPlugins()
      : (preset?.plugins ?? []);
  await assertPluginWorkbenchesInstallable(root, projectId, agentId, plugins);
  // A plugin's MCP servers join the config written below, not a file of their own (see
  // installPlugin for the rules they are merged by).
  if (plugins.some((plugin) => plugin.mcpServers.length > 0)) {
    systemConfig.tools = {
      ...systemConfig.tools,
      mcpServers: plugins.reduce<unknown[]>(
        (entries, plugin) => withPluginMcpServers(entries, plugin, agentId),
        systemConfig.tools?.mcpServers ?? [],
      ) as MCPServerConfig[],
    };
  }
  // A workbench's data is never written on this path: a workbench seeds its own data folder when
  // it first loads (the Self-Evolution Workbench's Benchmarks included).
  await Promise.all([
    atomicWriteFile(agentsMdPath(root, projectId, agentId), agentsMd, { followSymlinks: true }),
    ...plugins.map((plugin) => installPluginFiles(root, projectId, agentId, plugin)),
  ]);
  // system_config.yaml is written last: its existence is the "initialization complete" marker
  // (the load/init decision point). If this fails partway (disk full / crash), the next run
  // still takes the init path and self-heals, so no half-initialized state with missing Skills is left behind.
  await atomicWriteFile(configPath, stringifyYaml(systemConfig), { followSymlinks: true });
  if (
    resolveCodemodeMode(systemConfig.codemode) === "on" &&
    !isSystemAgentConfig(agentId, systemConfig)
  ) {
    await ensureCodemodeSkillInstalled(root, projectId, agentId);
  }

  return { root, projectId, agentId, stateDir, systemConfig, agentsMd };
}

/**
 * Initializes a Project's built-in Agents and their workbenches.
 *
 * Calls the init-enabled `loadAgentState` for each one: an Agent whose directory already
 * exists (including a default_agent created earlier by the CLI) is only loaded, never
 * overwritten (preset only takes effect on initialization). Returns the list of built-in
 * Agent ids, without `system_agent` where an Agent of the user's holds that id.
 */
export async function provisionProjectAgents(opts?: {
  root?: string;
  projectId?: string;
}): Promise<string[]> {
  const agentIds: string[] = [];
  for (const { agentId, preset } of builtinProjectAgentPresets(
    opts?.projectId ?? DEFAULT_PROJECT_ID,
  )) {
    const state = await loadAgentState({
      ...(opts?.root !== undefined ? { root: opts.root } : {}),
      ...(opts?.projectId !== undefined ? { projectId: opts.projectId } : {}),
      agentId,
      init: { preset },
    });
    // An Agent of the user's that already held the system Agent's id is not built in.
    if (preset.system === true && !isSystemAgentConfig(agentId, state.systemConfig)) continue;
    agentIds.push(agentId);
  }
  return agentIds;
}

/**
 * Gives a Project made before the system Agent existed its system Agent, the way Project
 * creation provisions it: initialized from its preset where the Project has no `system_agent`,
 * while one that exists is only loaded, never changed (an Agent the user already named so stays
 * theirs, system-agent.ts). Answers whether the Project's `system_agent` is the system Agent.
 */
export async function provisionSystemAgent(opts?: {
  root?: string;
  projectId?: string;
}): Promise<boolean> {
  const state = await loadAgentState({
    ...(opts?.root !== undefined ? { root: opts.root } : {}),
    ...(opts?.projectId !== undefined ? { projectId: opts.projectId } : {}),
    agentId: SYSTEM_AGENT_ID,
    init: { preset: systemAgentPreset() },
  });
  return isSystemAgentConfig(SYSTEM_AGENT_ID, state.systemConfig);
}

/**
 * Rewrites an Agent's `system_config.yaml` to the current code defaults
 * (`defaultSystemConfig()`) — the config-side analogue of updating an installed Skill to
 * the current library version.
 *
 * Exact semantics: only the identity fields of the existing file are preserved — `name`,
 * `description`, `author`, the system Agent's `system` key and the Agent State `version` (an
 * invalid or missing version normalizes to 1); **everything else is replaced by the defaults**: `system_prompt`, `max_turns`,
 * `model.*`, `compaction.*` (including its prompt) and `tools` (the builtin list and
 * `mcpServers` — a plugin's servers too: installing the plugin again puts them back). Keys
 * outside the default schema are dropped, and YAML comments are not
 * preserved (the file is rewritten from the default object). Other Agent State files
 * (AGENTS.md, skills/, vault, memory/ …) are untouched. Returns the config written.
 *
 * Requires an existing Agent: unlike an init-enabled `loadAgentState` this never initializes a new
 * one — it throws when `system_config.yaml` is missing.
 */
export async function resetSystemConfigToDefaults(
  root: string,
  projectId: string,
  agentId: string,
): Promise<SystemConfig> {
  // Validate before building paths, to prevent path traversal.
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  const configPath = systemConfigPath(root, projectId, agentId);
  if (!(await fileExists(configPath))) {
    throw new Error(`Agent State config not found: ${configPath} (the Agent does not exist).`);
  }
  const parsed = parseYaml(await fs.readFile(configPath, "utf8")) as unknown;
  const prev = (
    parsed !== null && typeof parsed === "object" ? parsed : {}
  ) as Partial<SystemConfig>;
  const next: SystemConfig = {
    ...(typeof prev.name === "string" ? { name: prev.name } : {}),
    ...(typeof prev.description === "string" ? { description: prev.description } : {}),
    // Kept as written, an unknown value included: who made the Agent is not a default.
    ...(prev.author !== undefined ? { author: prev.author } : {}),
    // What the Agent is, not a default: the system Agent stays the system Agent.
    ...(prev.system === true ? { system: true } : {}),
    ...defaultSystemConfig(),
    version: agentStateVersion(prev),
  };
  await atomicWriteFile(configPath, stringifyYaml(next), { followSymlinks: true });
  return next;
}

/**
 * The vault key-name list: the replacement value for `{{VAULT_KEYS}}`, one `- KEY` per line;
 * returns an empty string when there are no keys.
 * **Contains only key names, never values** — values are only injected into the exec_command
 * subprocess environment, never the model context. The statement of the vault's purpose lives
 * in `vault.prompt` (legacy templates carry it in the template body) and is kept even with no
 * vault.
 */
function vaultKeysList(keys: string[]): string {
  return keys.map((key) => `- ${key}`).join("\n");
}

/**
 * An index for injection: the trimmed `MEMORY.md` content, or the empty note so the model reads
 * "nothing saved" instead of a blank line. Injection is capped at `MEMORY_INDEX_MAX_LINES`
 * lines (one memory per line by convention), then at `MEMORY_INDEX_MAX_CHARS` as a backstop
 * for indexes whose few lines are enormous — past a cap the rest is replaced by a note telling
 * the model to open the full file, and the file itself is never touched.
 */
function indexForInjection(index: string): string {
  const trimmed = index.trim();
  if (trimmed.length === 0) return MEMORY_INDEX_EMPTY_NOTE;
  const totalLines = trimmed.split("\n").length;
  let kept = trimmed.split("\n").slice(0, MEMORY_INDEX_MAX_LINES).join("\n");
  if (kept.length > MEMORY_INDEX_MAX_CHARS) {
    // Cut at a line boundary; only a single line exceeding the cap on its own is cut mid-line.
    const cut = kept.lastIndexOf("\n", MEMORY_INDEX_MAX_CHARS);
    kept = kept.slice(0, cut > 0 ? cut : MEMORY_INDEX_MAX_CHARS);
  }
  if (kept.length === trimmed.length) return trimmed;
  const keptLines = kept.split("\n").length;
  const reason =
    keptLines < totalLines
      ? `showing ${keptLines} of ${totalLines} lines`
      : `showing the first ${MEMORY_INDEX_MAX_CHARS} characters`;
  return `${kept}\n(index truncated: ${reason} — open MEMORY.md for the rest)`;
}

/**
 * The `{{MEMORY}}` replacement value: the Agent's own `memory.prompt` (the User scope and its
 * index, which every Session has), plus `memory.workspace_prompt` when the Session also runs
 * in a persistent Workspace. An empty string when this Session has no Memory (disabled) or
 * when every half that would render is emptied. Both prompts are per-Agent config, editable
 * on the Web App's Memory tab.
 *
 * The two blocks are separate config keys because substitution has no conditionals: a
 * temporary Workspace must never be handed the Workspace scope's section (its directory line
 * and the scope-choice rule), so that half is simply not appended there.
 *
 * Every word of the block comes from `system_config.yaml`; the only text this function can add
 * is `MEMORY_INDEX_EMPTY_NOTE` (via `indexForInjection`, which also caps the index). The only
 * injection points are the two indexes and the Workspace directory
 * (`{{WORKSPACE_MEMORY_DIR}}`, whose key segment is a hash the model could not compose
 * itself) — the User directory stays a literal pattern in the prompt. Topic bodies are never
 * injected — the indexes say what exists, and the model opens what it needs.
 */
function memorySection(
  config: MemoryConfig | undefined,
  memory: SessionMemory | null | undefined,
): string {
  if (!memory) return "";
  // Missing keys fall back to the built-in defaults — matching compaction and the config DTO —
  // so an Agent whose yaml predates Memory injects the very prompts the Memory tab shows it.
  // An explicitly emptied half drops that half alone (`??`, not `||`): the two are edited
  // independently on the Memory tab, so clearing one must never silence the other.
  const promptText = config?.prompt ?? DEFAULT_MEMORY_PROMPT;
  const workspacePromptText = config?.workspace_prompt ?? DEFAULT_MEMORY_WORKSPACE_PROMPT;
  const substituteUser = (text: string): string =>
    text.split(USER_MEMORY_INDEX_PLACEHOLDER).join(indexForInjection(memory.userIndex));

  const userBlock = substituteUser(promptText).trim();
  const workspace = memory.workspace;
  const workspaceBlock =
    workspace && workspacePromptText ? substituteUser(workspacePromptText).trim() : "";
  const joined =
    userBlock && workspaceBlock ? `${userBlock}\n\n${workspaceBlock}` : userBlock || workspaceBlock;
  // The Workspace placeholders substitute over the whole joined block, so one written into
  // the main prompt resolves too (with a real value in a persistent Workspace, blank
  // otherwise) instead of leaking literally.
  return joined
    .split(WORKSPACE_MEMORY_INDEX_PLACEHOLDER)
    .join(workspace ? indexForInjection(workspace.index) : "")
    .split(WORKSPACE_MEMORY_DIR_PLACEHOLDER)
    .join(workspace?.dir ?? "")
    .trim();
}

/**
 * The `{{VAULT}}` replacement value: the Agent's `vault.prompt` (missing key falls back to the
 * built-in default, matching memorySection and the config DTO) with its `{{VAULT_KEYS}}`
 * injection point replaced by the key-name list. An empty string when the section is switched
 * off (`vault.enabled === false`) or no key data was supplied at all; an empty key **list**
 * still renders the statement, so the model is told what the vault is even when it is empty.
 */
function vaultSection(config: VaultConfig | undefined, keys: string[] | undefined): string {
  if (config?.enabled === false || keys === undefined) return "";
  const promptText = config?.prompt ?? DEFAULT_VAULT_PROMPT;
  return promptText.split(VAULT_KEYS_PLACEHOLDER).join(vaultKeysList(keys)).trim();
}

/**
 * The `{{SKILLS}}` replacement value: the Agent's `skills.prompt` (default fallback like
 * memorySection) with its `{{SKILL_METADATA}}` injection point replaced by the installed
 * Skills' metadata lines. An empty string when the section is switched off
 * (`skills.enabled === false`) or no skill data was supplied at all; an empty skill **list**
 * still renders the statement. Metadata only — bodies are read on demand via shell.
 */
function skillsSection(
  config: SkillsConfig | undefined,
  skills: SkillMetadata[] | undefined,
): string {
  if (config?.enabled === false || skills === undefined) return "";
  const promptText = config?.prompt ?? DEFAULT_SKILLS_PROMPT;
  return promptText.split(SKILL_METADATA_PLACEHOLDER).join(skillMetadataSection(skills)).trim();
}

/**
 * The `{{SCHEDULE_LIST}}` roster: one `- name` line per schedule file, or the empty note so
 * the model reads "no tasks" instead of a blank line under `Current tasks:` (the same empty
 * handling as indexForInjection). Names only — the model opens the files it needs.
 */
function scheduleListForInjection(names: string[]): string {
  if (names.length === 0) return SCHEDULE_LIST_EMPTY_NOTE;
  return names.map((name) => `- ${name}`).join("\n");
}

/**
 * The `{{SCHEDULES}}` replacement value: the Agent's `schedules.prompt` (default fallback like
 * memorySection) with its `{{SCHEDULE_LIST}}` injection point replaced by the task-name
 * roster. An empty string when the section is switched off (`schedules.enabled === false`) or
 * no roster was supplied at all; an empty roster still renders the guidance with the empty
 * note, so the model learns the task system before the first task exists.
 */
function schedulesSection(
  config: SchedulesConfig | undefined,
  scheduleNames: string[] | undefined,
): string {
  if (config?.enabled === false || scheduleNames === undefined) return "";
  const promptText = config?.prompt ?? DEFAULT_SCHEDULES_PROMPT;
  return promptText
    .split(SCHEDULE_LIST_PLACEHOLDER)
    .join(scheduleListForInjection(scheduleNames))
    .trim();
}

/**
 * Guards a Skill auxiliary-file path (relative to the skill directory) before it's written:
 * rejects empty, absolute, backslash-bearing, and any `..`-segment path so a file entry can never
 * escape `skills/<name>/`. Mirrors the archive route's zip-slip check for the library-install path.
 */
function assertSafeSkillFile(rel: string): void {
  if (
    rel.length === 0 ||
    path.isAbsolute(rel) ||
    rel.includes("\\") ||
    rel.split("/").some((segment) => segment === "..")
  ) {
    throw new Error(
      `Invalid skill file path ${JSON.stringify(rel)}: it must stay within the skill directory.`,
    );
  }
}

/** The icon file an install writes, `icon.<ext>` for its format; none without an icon. */
function iconEntries(icon: IconImage | undefined): Array<[string, Uint8Array]> {
  return icon === undefined ? [] : [[iconFileName(icon.format), icon.bytes]];
}

/**
 * Installs a Skill into the target Agent: writes `skills/<name>/SKILL.md` verbatim (the full
 * SKILL.md content including frontmatter, ensuring a trailing newline). An optional icon (a
 * library skill's is its plugin's icon, stamped by the loader; a user-authored skill's is its
 * own), written as `icon.<ext>` for its format, and any auxiliary `files` the SKILL.md references
 * (e.g. `reference/API.md`, subdirectories preserved) are written alongside it; an auxiliary file
 * named like an icon is not, so the directory holds one icon at most. The directory is replaced
 * wholesale, so reinstalling updates to the latest content and drops files the new version no
 * longer ships — an icon of another format included. Each file path is checked to stay within the
 * skill directory before anything is written.
 * Docs: /docs/skills § "Installation and storage".
 */
export async function installSkill(
  root: string,
  projectId: string,
  agentId: string,
  skill: { name: string; content: string; icon?: IconImage; files?: Record<string, string> },
): Promise<void> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  assertValidId("skill_name", skill.name);
  const auxiliary = Object.entries(skill.files ?? {});
  for (const [rel] of auxiliary) assertSafeSkillFile(rel);
  const dir = path.join(skillsDir(root, projectId, agentId), skill.name);
  const content = skill.content.endsWith("\n") ? skill.content : `${skill.content}\n`;
  const files: Array<[string, string | Uint8Array]> = [
    ["SKILL.md", content],
    ...iconEntries(skill.icon),
    ...auxiliary.filter(([rel]) => !isIconFileName(rel)),
  ];
  // Clean replace: no stale file survives a reinstall (same semantics as the archive route).
  await replaceSkillDirectory(dir, files);
}

/**
 * Replaces one Skill directory with exactly `files` (relative path → content, subdirectories
 * created as needed). Everything is written into a staging directory and swapped in as the last
 * step, so an interrupted install cannot leave a half-written Skill standing under the real name
 * — the loader's only completeness criterion is that `<name>/SKILL.md` exists, which a directory
 * written file-by-file satisfies long before it is complete. The staging name is dot-prefixed
 * (never a valid Skill name, so it is skipped by the listings) and is cleared first, so a
 * leftover from an earlier crash is never merged into this install.
 *
 * Shared with the server's archive-import route, which installs the same directory from a zip.
 */
export async function replaceSkillDirectory(
  dir: string,
  files: Iterable<[string, string | Uint8Array]>,
): Promise<void> {
  // A new directory takes no name Windows refuses; one already on disk is replaced as it is.
  const name = path.basename(dir);
  if (isWindowsReservedName(name) && (await fs.lstat(dir).catch(() => null)) === null) {
    throw new Error(`Invalid name ${JSON.stringify(name)}: ${WINDOWS_RESERVED_RULE}.`);
  }
  const staging = `${path.join(path.dirname(dir), `.${path.basename(dir)}`)}.incoming`;
  await fs.rm(staging, { recursive: true, force: true });
  await fs.mkdir(staging, { recursive: true });
  try {
    await Promise.all(
      [...files].map(async ([rel, data]) => {
        const file = path.join(staging, rel);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, data);
      }),
    );
    // rename(2) refuses to replace a non-empty directory, so the old one goes first. The window
    // between the two is the one case this cannot make atomic; it is bounded by a single rm and
    // leaves the Skill absent rather than corrupt.
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rename(staging, dir);
  } catch (err) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}

/** Uninstalls a Skill: deletes the entire `skills/<name>/` directory; idempotent, no error if it doesn't exist. */
export async function removeSkill(
  root: string,
  projectId: string,
  agentId: string,
  name: string,
): Promise<void> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  assertValidId("skill_name", name);
  await fs.rm(path.join(skillsDir(root, projectId, agentId), name), {
    recursive: true,
    force: true,
  });
}

/** An installed Skill entry: frontmatter metadata (including an optional short description) + the icon in its directory, if any. */
export interface InstalledSkill extends SkillMetadata {
  /** `skills/<name>/icon.<ext>` (readInstalledIcon) — the plugin's icon for a library install, a custom one for a user-authored skill; omitted when there is none that reads clean (the frontend then draws the book glyph). */
  icon?: IconImage;
}

/**
 * Lists the metadata of Skills installed on the target Agent: scans `skills/<name>/SKILL.md` and
 * parses its frontmatter (optional fields like short_description(_zh) pass through as parsed),
 * also reading the icon in the directory (readInstalledIcon). Tolerant: a directory whose
 * frontmatter fails to parse or is missing `name` falls back to
 * `{ name: <directory name>, description: "", version: 1, updated: "" }`; a directory with no
 * SKILL.md doesn't count as a Skill; returns [] if skills/ doesn't exist. Results are sorted by
 * name (a stable order for both Prompt injection and API responses).
 * Docs: /docs/skills § "Installation and storage".
 */
export async function listInstalledSkills(
  root: string,
  projectId: string,
  agentId: string,
): Promise<InstalledSkill[]> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  const dir = skillsDir(root, projectId, agentId);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const skills: InstalledSkill[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    // A Skill name never starts with a dot (assertValidId), so a dot-prefixed directory is
    // this Agent's staging directory, mid-install or left behind by an interrupted one.
    if (entry.name.startsWith(".")) continue;
    let raw: string;
    try {
      raw = await fs.readFile(path.join(dir, entry.name, "SKILL.md"), "utf8");
    } catch {
      continue;
    }
    const icon = await readInstalledIcon(path.join(dir, entry.name));
    // The directory name is the Skill's identity (install / uninstall / Prompt read guidance all
    // address by directory name): frontmatter only supplies display fields like description; when
    // its `name` doesn't match the directory name (a hand-written or network-sourced Skill), the
    // directory name always wins — otherwise the model would read a nonexistent path using the
    // injected name, and the API couldn't uninstall it either.
    const parsed = parseSkillFrontmatter(raw);
    skills.push({
      ...(parsed ?? { description: "", version: "" }),
      name: entry.name,
      ...(icon !== undefined ? { icon } : {}),
    });
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Installs one library plugin: every skill it ships through `installSkill`, its hook package
 * (when it has one) through `installHook` — the same writers the library routes use, so a
 * plugin picked at Agent creation and one installed from the library land identically — and its
 * MCP servers into the Agent's `tools.mcpServers`. The plugin's icon lands with the skills and
 * the hook package: stamped onto each skill by the loader, and written beside the hook package's
 * manifest here.
 *
 * The servers are checked before anything is written: a name the Agent already has from someone
 * else — the user or another plugin — refuses the whole install (McpServerNameTakenError), since
 * renaming the plugin's server would rename its tools away from what its skills say. They are
 * then merged into system_config.yaml in place (comments and the user's entries kept): every
 * entry this plugin installed before is replaced, so an update drops a server the new version no
 * longer ships and overwrites one the user edited, as it does a skill.
 */
export async function installPlugin(
  root: string,
  projectId: string,
  agentId: string,
  plugin: LibraryPlugin,
): Promise<void> {
  await assertPluginMcpServersInstallable(root, projectId, agentId, [plugin]);
  await assertPluginWorkbenchesInstallable(root, projectId, agentId, [plugin]);
  await installPluginFiles(root, projectId, agentId, plugin);
  if (plugin.mcpServers.length > 0) {
    await writePluginMcpServers(root, projectId, agentId, plugin);
  }
}

/** A plugin's files on the Agent: its skills and its hook package (see installPlugin). */
async function installPluginFiles(
  root: string,
  projectId: string,
  agentId: string,
  plugin: LibraryPlugin,
): Promise<void> {
  await installPluginWorkbenches(root, projectId, agentId, plugin);
  for (const skill of plugin.skills) await installSkill(root, projectId, agentId, skill);
  if (plugin.hooks) {
    await installHook(
      root,
      projectId,
      agentId,
      plugin.hooks.manifest,
      plugin.hooks.files,
      plugin.icon,
    );
  }
}

/**
 * An MCP server name a plugin would install that the Agent already has from someone else. The
 * install is refused whole, before anything is written: `ownedBy` is the plugin the existing
 * entry belongs to, or null for an entry the user added.
 */
export class McpServerNameTakenError extends Error {
  constructor(
    readonly server: string,
    readonly agentId: string,
    readonly ownedBy: string | null,
  ) {
    super(
      `MCP server '${server}' already exists on agent '${agentId}' ` +
        (ownedBy !== null ? `and belongs to plugin '${ownedBy}'` : "and was added by hand") +
        "; rename or remove it first. Nothing was installed.",
    );
    this.name = "McpServerNameTakenError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The `tools.mcpServers` entries installing `plugin` writes: its servers in manifest order, each
 * carrying the plugin's name as provenance (and its npm version, for display) and with
 * `${PLUGIN_ROOT}` replaced by the package's directory on this machine — the one reference
 * resolved at install time; the `${KEY}` vault references stay as written.
 */
export function pluginMcpServerEntries(plugin: LibraryPlugin): MCPServerConfig[] {
  const rooted = plugin.mcpServers.some((server) =>
    JSON.stringify(withoutMcpPublicMetadata(server.config)).includes(PLUGIN_ROOT_REF),
  );
  const dir = rooted ? libraryPluginPackage(plugin.name)?.dir : undefined;
  if (rooted && dir === undefined) {
    throw new Error(
      `Plugin ${plugin.name}: an MCP server refers to ${PLUGIN_ROOT_REF}, but the plugin's package is not in the library on this machine.`,
    );
  }
  return plugin.mcpServers.map((server) => {
    let config = server.config;
    if (dir !== undefined) {
      const replaced = mapConfigStrings(withoutMcpPublicMetadata(server.config), (text) =>
        text.split(PLUGIN_ROOT_REF).join(dir),
      ) as Record<string, unknown>;
      for (const key of ["description", "exposure"] as const) {
        if (Object.hasOwn(server.config, key)) {
          replaced[key] = server.config[key];
        }
      }
      config = replaced;
    }
    return {
      name: server.name,
      plugin: plugin.name,
      ...(plugin.version !== "" ? { pluginVersion: plugin.version } : {}),
      config,
    };
  });
}

/**
 * `entries` (an Agent's `tools.mcpServers` as stored) with `plugin`'s servers in place: every
 * entry it installed before removed, its servers appended. Throws McpServerNameTakenError for a
 * server name another owner holds.
 */
function withPluginMcpServers(
  entries: readonly unknown[],
  plugin: LibraryPlugin,
  agentId: string,
): unknown[] {
  if (plugin.mcpServers.length === 0) return [...entries];
  const own = pluginMcpServerEntries(plugin);
  const kept = entries.filter((entry) => !(isRecord(entry) && entry.plugin === plugin.name));
  for (const server of own) {
    const taken = kept.find((entry) => isRecord(entry) && entry.name === server.name);
    if (taken !== undefined) {
      const owner = (taken as Record<string, unknown>).plugin;
      throw new McpServerNameTakenError(
        server.name,
        agentId,
        typeof owner === "string" ? owner : null,
      );
    }
  }
  return [...kept, ...own];
}

/** An Agent's `tools.mcpServers` as stored; anything but a list reads as none. */
async function storedMcpServers(root: string, projectId: string, agentId: string) {
  const parsed = parseYaml(
    await fs.readFile(systemConfigPath(root, projectId, agentId), "utf8"),
  ) as unknown;
  const list = isRecord(parsed) && isRecord(parsed.tools) ? parsed.tools.mcpServers : undefined;
  return Array.isArray(list) ? (list as unknown[]) : [];
}

/**
 * Checks that installing `plugins`, in order, could write their MCP servers on the Agent — each
 * server name free, or already the same plugin's, on the Agent and among the plugins before it
 * — without writing anything. Throws what installPlugin would: McpServerNameTakenError, or the
 * error of a `${PLUGIN_ROOT}` with no package to resolve to. A request installing several
 * plugins runs it first, so a refusal leaves nothing half-installed.
 */
export async function assertPluginMcpServersInstallable(
  root: string,
  projectId: string,
  agentId: string,
  plugins: readonly LibraryPlugin[],
): Promise<void> {
  if (!plugins.some((plugin) => plugin.mcpServers.length > 0)) return;
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  plugins.reduce<unknown[]>(
    (entries, plugin) => withPluginMcpServers(entries, plugin, agentId),
    await storedMcpServers(root, projectId, agentId),
  );
}

/** Merges a plugin's MCP servers into system_config.yaml in place (see installPlugin), checked again on the file as it is now. */
async function writePluginMcpServers(
  root: string,
  projectId: string,
  agentId: string,
  plugin: LibraryPlugin,
): Promise<void> {
  const file = systemConfigPath(root, projectId, agentId);
  const doc = parseDocument(await fs.readFile(file, "utf8"));
  const js = doc.toJS() as unknown;
  const stored = isRecord(js) && isRecord(js.tools) ? js.tools.mcpServers : undefined;
  withPluginMcpServers(Array.isArray(stored) ? stored : [], plugin, agentId);
  const current = doc.getIn(["tools", "mcpServers"]);
  const list = isSeq(current) ? current : (doc.createNode([]) as YAMLSeq);
  list.items = list.items.filter((item) => !(isMap(item) && item.get("plugin") === plugin.name));
  for (const entry of pluginMcpServerEntries(plugin)) list.items.push(doc.createNode(entry));
  // The default config writes an empty list in flow style (`[]`); entries read as a block.
  list.flow = false;
  if (list !== current) doc.setIn(["tools", "mcpServers"], list);
  await atomicWriteFile(file, doc.toString(), { followSymlinks: true });
}

/**
 * Removes the MCP server `name` from the Agent's `tools.mcpServers`, whoever added it; false
 * when the Agent has none by that name. The rest of the file, comments included, is kept.
 */
export async function uninstallMcpServer(
  root: string,
  projectId: string,
  agentId: string,
  name: string,
): Promise<boolean> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  const file = systemConfigPath(root, projectId, agentId);
  const doc = parseDocument(await fs.readFile(file, "utf8"));
  const list = doc.getIn(["tools", "mcpServers"]);
  if (!isSeq(list)) return false;
  const index = list.items.findIndex((item) => isMap(item) && item.get("name") === name);
  if (index < 0) return false;
  list.items.splice(index, 1);
  await atomicWriteFile(file, doc.toString(), { followSymlinks: true });
  return true;
}

/**
 * Removes every `tools.mcpServers` entry whose `plugin` is `plugin`, in one write, and answers
 * their names in file order; nothing is written when there are none. An entry without that
 * provenance stays, whatever its name: the user added it. The rest of the file, comments
 * included, is kept.
 */
export async function uninstallPluginMcpServers(
  root: string,
  projectId: string,
  agentId: string,
  plugin: string,
): Promise<string[]> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  const file = systemConfigPath(root, projectId, agentId);
  const doc = parseDocument(await fs.readFile(file, "utf8"));
  const list = doc.getIn(["tools", "mcpServers"]);
  if (!isSeq(list)) return [];
  const kept = list.items.filter((item) => !isMap(item) || item.get("plugin") !== plugin);
  if (kept.length === list.items.length) return [];
  const removed = list.items
    .filter((item) => !kept.includes(item))
    .map((item) => (isMap(item) ? item.get("name") : undefined))
    .filter((name): name is string => typeof name === "string");
  list.items = kept;
  await atomicWriteFile(file, doc.toString(), { followSymlinks: true });
  return removed;
}

/** One `tools.mcpServers` entry of an Agent, with what stands between it and a connection. */
export interface InstalledMcpServer {
  entry: MCPServerConfig;
  /** The `${KEY}` references of its config the Agent's vault does not hold (names only): the server is skipped until they are set. */
  missingKeys: string[];
  /** It needs an OAuth sign-in, which this version cannot do: the server is skipped. */
  signIn: boolean;
}

/**
 * The Agent's MCP servers as stored, in order, each with the vault keys it is missing and
 * whether it needs a sign-in — what decides at connect time whether it is contacted at all. The
 * vault is read for its key names only. An entry without a name or a config object is not
 * listed.
 */
export async function listInstalledMcpServers(
  root: string,
  projectId: string,
  agentId: string,
): Promise<InstalledMcpServer[]> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  const [stored, vault] = await Promise.all([
    storedMcpServers(root, projectId, agentId),
    loadAgentVault(root, projectId, agentId),
  ]);
  const servers: InstalledMcpServer[] = [];
  for (const raw of stored) {
    if (!isRecord(raw) || typeof raw.name !== "string" || !isRecord(raw.config)) continue;
    const entry: MCPServerConfig = {
      name: raw.name,
      config: raw.config,
      ...(typeof raw.plugin === "string" ? { plugin: raw.plugin } : {}),
      ...(typeof raw.plugin === "string" &&
      typeof raw.pluginVersion === "string" &&
      raw.pluginVersion !== ""
        ? { pluginVersion: raw.pluginVersion }
        : {}),
    };
    const refs = readsVaultReferences(entry) ? collectVaultRefs(entry.config) : [];
    servers.push({
      entry,
      missingKeys: refs.filter((key) => !Object.hasOwn(vault, key)),
      signIn: needsSignIn(entry.config),
    });
  }
  return servers;
}

/**
 * One hook point's command list as a manifest on disk spells it, read tolerantly: anything
 * but an array is no commands, and an entry is kept only when it names a script inside the
 * package directory `dir`. A `timeout` that is not a positive number and a `trigger` that is
 * not one of the two known values are dropped rather than failing the entry.
 */
function readHookCommands(dir: string, value: unknown): HookCommand[] {
  if (!Array.isArray(value)) return [];
  const commands: HookCommand[] = [];
  for (const entry of value as unknown[]) {
    if (entry === null || typeof entry !== "object") continue;
    const { command, timeout, trigger } = entry as Record<string, unknown>;
    if (typeof command !== "string" || command === "") continue;
    const relative = path.relative(dir, path.resolve(dir, command));
    if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) continue;
    commands.push({
      command,
      ...(typeof timeout === "number" && timeout > 0 ? { timeout } : {}),
      ...(trigger === "prompt" || trigger === "host" ? { trigger } : {}),
    });
  }
  return commands;
}

/**
 * The manifest of the hook package directory `dir`, or null when `hooks.json` is missing or
 * is not a JSON object (then it is not a hook package). Read tolerantly, because a package
 * is not only what an installer writes: an Agent or a person may have written the directory
 * by hand. A hook point the manifest does not list has no commands, display fields that are
 * not strings read as absent, and unknown keys are left behind — every reader downstream
 * finds the three lists as arrays.
 */
async function readHookManifest(dir: string): Promise<HookManifest | null> {
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(path.join(dir, "hooks.json"), "utf8"));
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const manifest = raw as Record<string, unknown>;
  return {
    name: typeof manifest.name === "string" ? manifest.name : "",
    description: typeof manifest.description === "string" ? manifest.description : "",
    ...(typeof manifest.description_zh === "string"
      ? { description_zh: manifest.description_zh }
      : {}),
    version: typeof manifest.version === "string" ? manifest.version : "",
    ...(typeof manifest.plugin_version === "string" && manifest.plugin_version !== ""
      ? { plugin_version: manifest.plugin_version }
      : {}),
    stop: readHookCommands(dir, manifest.stop),
    pre_tool_use: readHookCommands(dir, manifest.pre_tool_use),
    user_prompt: readHookCommands(dir, manifest.user_prompt),
  };
}

/** Serializes a manifest the way every writer of `hooks.json` does (pretty-printed, trailing newline). */
function hookManifestText(manifest: HookManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Installs a hook package as `hooks/<name>/`: the manifest as `hooks.json`, the plugin's icon
 * as `icon.<ext>` when it has one (the installed package shows its plugin's icon, the way an
 * installed skill does), plus the package's files (relative path → content, subdirectories
 * preserved; one named like an icon is left out, so the directory holds one icon at most),
 * replacing the whole directory like a skill install does. Each file path is checked to stay
 * within the directory.
 * Docs: /docs/skills § "Hook packages".
 */
export async function installHook(
  root: string,
  projectId: string,
  agentId: string,
  manifest: HookManifest,
  files: Record<string, string>,
  icon?: IconImage,
): Promise<void> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  assertValidId("skill_name", manifest.name);
  for (const rel of Object.keys(files)) assertSafeSkillFile(rel);
  const dir = path.join(hooksDir(root, projectId, agentId), manifest.name);
  await replaceSkillDirectory(dir, [
    ["hooks.json", hookManifestText(manifest)],
    ...iconEntries(icon),
    ...Object.entries(files).filter(([rel]) => !isIconFileName(rel)),
  ]);
}

/** Uninstalls a hook package: deletes the entire `hooks/<name>/` directory; idempotent. */
export async function removeHook(
  root: string,
  projectId: string,
  agentId: string,
  name: string,
): Promise<void> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  assertValidId("skill_name", name);
  await fs.rm(path.join(hooksDir(root, projectId, agentId), name), {
    recursive: true,
    force: true,
  });
}

/** An installed hook package: its manifest plus the directory its commands resolve against. */
export interface InstalledHook extends HookManifest {
  dir: string;
  /** `hooks/<name>/icon.<ext>` (the plugin's icon, written beside the manifest at install time; readInstalledIcon); omitted when there is none that reads clean. */
  icon?: IconImage;
}

/**
 * Lists the hook packages installed on the target Agent: scans `hooks/<name>/hooks.json` and
 * reads the icon beside it (readInstalledIcon). A package is whatever directory carries a manifest —
 * an installer's output or one written by hand — so the manifest is read tolerantly (see
 * readHookManifest); a directory without a readable hooks.json is not a hook package, and
 * the directory name is the identity (a manifest naming something else is corrected).
 * Sorted by name; [] when hooks/ doesn't exist.
 */
export async function listInstalledHooks(
  root: string,
  projectId: string,
  agentId: string,
): Promise<InstalledHook[]> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  const base = hooksDir(root, projectId, agentId);
  let entries;
  try {
    entries = await fs.readdir(base, { withFileTypes: true });
  } catch {
    return [];
  }
  const hooks: InstalledHook[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const dir = path.join(base, entry.name);
    const manifest = await readHookManifest(dir);
    if (manifest === null) continue;
    const icon = await readInstalledIcon(dir);
    hooks.push({ ...manifest, name: entry.name, dir, ...(icon !== undefined ? { icon } : {}) });
  }
  return hooks.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Skill metadata section: the replacement value for `{{SKILL_METADATA}}`, one line per Skill in
 * the form `- \`name\` — description` (just the name when description is empty); an empty array
 * returns an empty string. The full body is read by the model on demand via shell.
 */
export function skillMetadataSection(skills: SkillMetadata[]): string {
  return skills
    .map((s) => (s.description ? `- \`${s.name}\` — ${s.description}` : `- \`${s.name}\``))
    .join("\n");
}

/** The canonical name of the bundled CodeMode Skill (PRFC-0044 §4.1). */
export const CODEMODE_SKILL_NAME = "codemode";

const EMBEDDED_CODEMODE_SKILL_MD = `---
name: codemode
description: Read files and stage related file changes in one CodeMode script.
short_description: Read files or prepare one batch of file changes.
short_description_zh: 批量读取文件，或准备一批待审的文件改动。
version: 2026.12.03.2
---

# CodeMode

Use \`codemode({ description, code, input })\` when a script can read several files and return the fields needed for the task. \`input\` is a read-only JSON object. Check each read's \`kind\` and \`truncated\` fields before parsing its content. Use \`Promise.allSettled\` when a failed read should leave other results available.

Use \`tools.edit_file\` and \`tools.write_file\` to stage concrete UTF-8 file changes. Await every call. A write returns \`{ planned: true }\` when the host has staged it. The script can compose several edits to the same file. Reads still see the current filesystem. When the script returns, the host asks once for approval of the complete diff. The result reports \`files_applied\` after the host applies the changes.

A read that requires separate approval returns \`approval_unavailable\` during preparation. Read it directly before preparing the plan. For a single file whose full content the model needs, use \`read_file\` directly.

In an active Agent foreground command, use \`penguin codemode --file <script.js> --json\` to submit an existing script. Use \`penguin codemode - --json\` when piping in the script. Supply parameters with either \`--input-json\` or \`--input-file\`.
`;

/**
 * Returns the bundled `codemode` SKILL.md content (reading `codemode/skill/SKILL.md` from the
 * core source tree when available, and falling back to the embedded copy in single-file bundles).
 */
export function bundledCodemodeSkillContent(): string {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    for (const rel of ["../codemode/skill/SKILL.md", "../src/codemode/skill/SKILL.md"]) {
      const candidate = path.resolve(here, rel);
      if (fsSync.existsSync(candidate)) {
        return fsSync.readFileSync(candidate, "utf8");
      }
    }
  } catch {
    // Bundled or non-file URL environment: fall back to embedded constant.
  }
  return EMBEDDED_CODEMODE_SKILL_MD;
}

/**
 * Idempotently installs the bundled `codemode` Skill to `agent_state/skills/codemode/SKILL.md`
 * without overwriting an existing user-modified file. Returns `true` if the file was newly
 * written, `false` if it already existed on disk.
 */
export async function ensureCodemodeSkillInstalled(
  root: string,
  projectId: string = DEFAULT_PROJECT_ID,
  agentId: string = DEFAULT_AGENT_ID,
): Promise<boolean> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  const skillDir = path.join(skillsDir(root, projectId, agentId), CODEMODE_SKILL_NAME);
  const skillFile = path.join(skillDir, "SKILL.md");
  if (await fileExists(skillFile)) {
    return false;
  }
  await fs.mkdir(skillDir, { recursive: true });
  const content = bundledCodemodeSkillContent();
  await atomicWriteFile(skillFile, content.endsWith("\n") ? content : `${content}\n`, {
    followSymlinks: true,
  });
  return true;
}

/**
 * Filters installed Skills for prompt metadata injection (`{{SKILL_METADATA}}`, PRFC-0044 §4.1):
 * - Returns `[]` when `config.skills?.enabled === false`.
 * - Retains `name === "codemode"` only when `resolveCodemodeMode(config.codemode) === "on"`.
 */
export function visibleSkillsForPrompt(
  skills: readonly SkillMetadata[],
  config: SystemConfig,
): readonly SkillMetadata[] {
  if (config.skills?.enabled === false) return [];
  if (resolveCodemodeMode(config.codemode) === "on") return skills;
  return skills.filter((s) => s.name !== CODEMODE_SKILL_NAME);
}

/**
 * Task names of the Agent's schedule files: the `agent_state/schedule/*.toml` basenames minus
 * the extension, sorted by name (the stable order Prompt injection wants); [] when the
 * directory does not exist (schedules unconfigured). Names only, contents never read — the
 * `{{SCHEDULE_LIST}}` roster needs just the identities, and file validity is the scheduler's
 * concern (server-side).
 */
export async function listScheduleNames(
  root: string,
  projectId: string,
  agentId: string,
): Promise<string[]> {
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  try {
    return (await fs.readdir(scheduleDir(root, projectId, agentId), { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith(".toml"))
      .map((entry) => entry.name.slice(0, -".toml".length))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/**
 * Compatibility fallback for pre-`{{SHELL}}` system prompt templates.
 *
 * `system_config.yaml` is baked at Agent creation and never auto-upgraded, so an Agent created
 * before the `{{SHELL}}` placeholder existed never tells its model which shell `exec_command`
 * speaks. Such a template was written when bash was the only shell commands ever ran in, so the
 * model keeps emitting bash syntax into whatever the session actually resolved — PowerShell on
 * Windows, and zsh / dash / sh on a POSIX box that has no bash. When the resolved shell is not
 * bash and the template carries no `{{SHELL}}` placeholder, inject a `- Shell: <shell>` line
 * into the assembled prompt at render time: right after the Environment section heading when
 * one exists, else appended as a minimal final line. In-memory only — the stored template is
 * never rewritten, and a prompt that already carries a `- Shell:` line is left untouched
 * (idempotent).
 *
 * The gate is the resolved shell, not the platform: wherever bash resolved — the overwhelmingly
 * common case on every platform — the assembled prompt stays byte-identical, because bash is
 * precisely what these templates already imply.
 *
 * Retirement condition: remove this fallback once pre-`{{SHELL}}` Agent configs (created before
 * the placeholder shipped in PR #79) are no longer expected in the wild.
 */
function withShellLineFallback(
  assembled: string,
  template: string,
  sessionEnvironment?: SessionEnvironmentValues,
): string {
  if (!sessionEnvironment?.shell) return assembled;
  // Bash is what a pre-`{{SHELL}}` template already implies; only a different shell needs saying.
  if (sessionEnvironment.shell === "bash") return assembled;
  if (template.includes(SHELL_PLACEHOLDER)) return assembled; // The template already renders the line itself.
  // Any existing `- Shell:` line means the model is already told a shell — including a custom
  // template hardcoding a different value on purpose; never add a second, contradicting line.
  if (/^- Shell: /m.test(assembled)) return assembled;
  const line = `- Shell: ${sessionEnvironment.shell}`;
  // The default templates head the section with `# Environment`; accept any heading level.
  const heading = /^#+ Environment[ \t]*$/m.exec(assembled);
  if (heading) {
    const insertAt = heading.index + heading[0].length;
    return `${assembled.slice(0, insertAt)}\n${line}${assembled.slice(insertAt)}`;
  }
  return `${assembled}\n${line}`;
}

const ON_DEMAND_MCP_MAX_SERVERS = 32;
const ON_DEMAND_MCP_MAX_CHARS = 2_000;

/**
 * Appends the shard-frozen `# Environment` summary block for `exposure: "on-demand"` MCP servers
 * literally after placeholder expansion (PRFC-0047). Never rescans placeholders.
 */
function withOnDemandMcpSummary(
  assembled: string,
  state: AgentState,
  sessionEnvironment?: SessionEnvironmentValues,
): string {
  const rawServers = state.systemConfig.tools?.mcpServers;
  if (!Array.isArray(rawServers) || rawServers.length === 0) return assembled;

  const seen = new Set<string>();
  const onDemand: Array<{ name: string; description?: string }> = [];
  for (const entry of rawServers) {
    try {
      const resolved = resolveMCPServer(entry);
      if (seen.has(resolved.name)) continue;
      seen.add(resolved.name);
      if (resolved.exposure === "on-demand") {
        onDemand.push({
          name: resolved.name,
          ...(resolved.description !== undefined ? { description: resolved.description } : {}),
        });
      }
    } catch {
      // Invalid entries are skipped during Environment resolution.
    }
  }
  if (onDemand.length === 0) return assembled;

  const builtin = state.systemConfig.tools?.builtin ?? defaultSystemConfig().tools?.builtin ?? [];
  const hasExecCommand = builtin.some((t) => t.name === "exec_command");
  const cliReachable =
    sessionEnvironment?.mcpCliReachable !== undefined
      ? sessionEnvironment.mcpCliReachable && hasExecCommand
      : hasExecCommand;
  const codemodeReachable = resolveCodemodeMode(state.systemConfig.codemode) === "on";
  if (!cliReachable && !codemodeReachable) return assembled;

  const headerLine = "- MCP Servers (on-demand):";
  const guidanceLine =
    cliReachable && codemodeReachable
      ? "  Discovery & execution: run `penguin mcp search <query>`, `penguin mcp schema <server> <tool>`, `penguin mcp call <server> <tool> '<json>'`, `penguin mcp resources`, or `penguin mcp read-resource <server> <uri>`, or use `searchTools`, `describeTool`, and `tools[\"mcp__<server>__<tool>\"]` in codemode."
      : cliReachable
        ? "  Discovery & execution: run `penguin mcp search <query>`, `penguin mcp schema <server> <tool>`, `penguin mcp call <server> <tool> '<json>'`, `penguin mcp resources`, or `penguin mcp read-resource <server> <uri>`."
        : '  Discovery & execution: use `searchTools`, `describeTool`, and `tools["mcp__<server>__<tool>"]` in codemode.';
  const overflowFor = (omitted: number): string =>
    cliReachable
      ? `  (+${omitted} more configured; run penguin mcp servers)`
      : `  (+${omitted} more configured; inspect ALL_TOOLS or searchTools("") in codemode for available tools)`;

  const keptLines: string[] = [];
  for (let i = 0; i < onDemand.length && keptLines.length < ON_DEMAND_MCP_MAX_SERVERS; i++) {
    const srv = onDemand[i]!;
    const itemLine = srv.description ? `  - ${srv.name}: ${srv.description}` : `  - ${srv.name}`;
    const remainingAfter = onDemand.length - (keptLines.length + 1);
    const candidateLines = [
      headerLine,
      ...keptLines,
      itemLine,
      ...(remainingAfter > 0 ? [overflowFor(remainingAfter)] : []),
      guidanceLine,
    ];
    if (candidateLines.join("\n").length > ON_DEMAND_MCP_MAX_CHARS && keptLines.length > 0) {
      break;
    }
    keptLines.push(itemLine);
  }

  const omitted = onDemand.length - keptLines.length;
  const blockLines = [
    headerLine,
    ...keptLines,
    ...(omitted > 0 ? [overflowFor(omitted)] : []),
    guidanceLine,
  ];
  const block = blockLines.join("\n");

  const heading = /^#+ Environment[ \t]*$/m.exec(assembled);
  if (heading) {
    const afterHeading = heading.index + heading[0].length;
    const rest = assembled.slice(afterHeading);
    const nextHeading = /\n#+ [^\n]+/.exec(rest);
    if (nextHeading) {
      const insertAt = afterHeading + nextHeading.index;
      const before = assembled.slice(0, insertAt).replace(/\s+$/, "");
      return `${before}\n${block}${assembled.slice(insertAt)}`;
    }
  }
  return `${assembled}\n${block}`;
}

/** The four section placeholders, expanded together in one final pass (see assembleSystemPrompt). */
const SECTION_PLACEHOLDER_PATTERN = /\{\{(?:MEMORY|VAULT|SKILLS|SCHEDULES)\}\}/g;

/**
 * Renders the complete runtime system Prompt: substitutes `AGENTS.md`, the per-feature section
 * blocks, and the concrete Session runtime environment placeholders into the system Prompt
 * template. The assembly layer only does placeholder substitution and adds no extra text —
 * wrapper text such as `[developer_instructions]` is written directly into the system Prompt
 * template, and the # Vault / # Skills / # Memory / # Scheduled Tasks statements live in the
 * editable `vault.prompt` / `skills.prompt` / `memory.prompt` / `schedules.prompt` config (the
 * Prompt is fully transparent and editable via `system_config.yaml`). Other files in Agent
 * State / Workspace are never auto-injected. Sole exception: a template without `{{SHELL}}`
 * gets a `- Shell:` line injected at render time when the resolved shell is not bash (see
 * `withShellLineFallback`).
 *
 * `{{VAULT}}` expands to the rendered `vault.prompt` (its `{{VAULT_KEYS}}` carrying the
 * key-name list — names only, values never enter the context), `{{SKILLS}}` to `skills.prompt`
 * (its `{{SKILL_METADATA}}` carrying metadata lines; bodies are read on demand), `{{MEMORY}}`
 * to the rendered `memory.prompt` block (plus `memory.workspace_prompt` in a persistent
 * Workspace; only its own `{{USER_MEMORY_INDEX}}` / `{{WORKSPACE_MEMORY_INDEX}}` carry Memory
 * content, indexes capped, and `{{WORKSPACE_MEMORY_DIR}}` renders the Workspace Memory
 * directory), and `{{SCHEDULES}}` to `schedules.prompt` (its `{{SCHEDULE_LIST}}` carrying the
 * task-name roster). Each expands to an empty string when its feature toggle is off. A custom
 * template that removes a placeholder gets no corresponding content injected — the Web App's
 * feature tabs offer inserting the placeholders explicitly.
 *
 * The four section placeholders expand LAST and in a **single pass** (one replace over the
 * otherwise-assembled template): every replacement product — index lines the model wrote,
 * task names, editable section prompts — lands after all other placeholders were consumed and
 * is itself never rescanned, so no section's content can smuggle a `{{VAULT_KEYS}}`-style
 * token into a second expansion, and no section can trigger another section's expansion
 * either.
 *
 * `{{PROJECT_DIR}}` resolves to the Project directory — the app data root the default prompt
 * labels "App Data Dir".
 * Docs: /docs/configuration § "System prompt placeholders".
 */
export function assembleSystemPrompt(
  state: AgentState,
  sessionEnvironment?: SessionEnvironmentValues,
  vaultKeys?: string[],
  skillMetadata?: SkillMetadata[],
  memory?: SessionMemory | null,
  scheduleNames?: string[],
): string {
  const template = state.systemConfig.system_prompt;
  // Legacy template-level inline substitution (compatibility): system_config.yaml is baked at
  // Agent creation and never auto-upgraded, so templates from before the {{VAULT}}/{{SKILLS}}
  // section placeholders carry {{VAULT_KEYS}}/{{SKILL_METADATA}} directly in the template body
  // (inside their hardcoded # Vault / # Skills sections). Those keep substituting here — but
  // honor the new toggles: a disabled feature renders them as empty strings, so the switches
  // work on old templates too. In a current template these tokens only appear inside
  // vault.prompt / skills.prompt and are handled by the section renderers instead.
  // Retirement condition: remove this template-level substitution (leaving the tokens to the
  // section renderers alone) once pre-{{VAULT}}/{{SKILLS}} templates are no longer expected in
  // the wild — same horizon as LEGACY_VAULT_SECTION / LEGACY_SKILLS_SECTION.
  const inlineVaultKeys =
    state.systemConfig.vault?.enabled === false ? "" : vaultKeysList(vaultKeys ?? []);
  const visibleSkills =
    skillMetadata === undefined
      ? undefined
      : [...visibleSkillsForPrompt(skillMetadata, state.systemConfig)];
  const inlineSkillMetadata =
    state.systemConfig.skills?.enabled === false ? "" : skillMetadataSection(visibleSkills ?? []);
  // The single-pass replacement values for the four section placeholders (see the doc comment
  // above for why they expand last and are never rescanned).
  const sections: Record<string, string> = {
    [MEMORY_PLACEHOLDER]: memorySection(state.systemConfig.memory, memory),
    [VAULT_PLACEHOLDER]: vaultSection(state.systemConfig.vault, vaultKeys),
    [SKILLS_PLACEHOLDER]: skillsSection(state.systemConfig.skills, visibleSkills),
    [SCHEDULES_PLACEHOLDER]: schedulesSection(state.systemConfig.schedules, scheduleNames),
  };
  const assembled = template
    .split(AGENTS_MD_PLACEHOLDER)
    .join(state.agentsMd.trim())
    .split(VAULT_KEYS_PLACEHOLDER)
    .join(inlineVaultKeys)
    .split(SKILL_METADATA_PLACEHOLDER)
    .join(inlineSkillMetadata)
    .split(AGENT_ID_PLACEHOLDER)
    .join(sessionEnvironment?.agentId ?? state.agentId)
    .split(PROJECT_DIR_PLACEHOLDER)
    .join(sessionEnvironment?.projectDir ?? "")
    .split(SESSION_ID_PLACEHOLDER)
    .join(sessionEnvironment?.sessionId ?? "")
    .split(CWD_PLACEHOLDER)
    .join(sessionEnvironment?.cwd ?? "")
    .split(PROVIDER_PLACEHOLDER)
    .join(sessionEnvironment?.provider ?? "")
    .split(MODEL_ID_PLACEHOLDER)
    .join(sessionEnvironment?.modelId ?? "")
    .split(PLATFORM_PLACEHOLDER)
    .join(sessionEnvironment?.platform ?? "")
    .split(OS_VERSION_PLACEHOLDER)
    .join(sessionEnvironment?.osVersion ?? "")
    .split(SHELL_PLACEHOLDER)
    .join(sessionEnvironment?.shell ?? "")
    .split(DATE_PLACEHOLDER)
    .join(sessionEnvironment?.date ?? "")
    // The section placeholders expand last, all four in this one replace: a replacer
    // function's return value is spliced in verbatim (no `$`-pattern handling) and the scan
    // continues after it, so nothing a section carries is ever expanded again.
    .replace(SECTION_PLACEHOLDER_PATTERN, (token) => sections[token] ?? token)
    .trim();
  return withOnDemandMcpSummary(
    withShellLineFallback(assembled, template, sessionEnvironment),
    state,
    sessionEnvironment,
  );
}

/**
 * Builds the `ToolConfig` needed by Environment from Agent State.
 *
 * Both builtin tools and MCP Server config are taken from `system_config.yaml`; falls back to the
 * default config when builtin tools are missing.
 */
/**
 * Filters builtin tool entries by the session model's type: entries with `forModel: "vision"` are
 * only used for models that support images (vision models), `forModel: "text-only"` is only for
 * text-only models; unlabeled entries are available to all models. The built-in defaults label
 * no entry (read_file serves both classes), so the filter only acts on configs that declare
 * their own per-class entries.
 *
 * A vision model is also handed read_file without its `prompt` argument: the argument is the
 * question put to the Project's vision model, which reads images only for a text-only model, so
 * a model that views images itself would only ever fill it in vain. Like the call_description
 * toggle this trims an in-memory clone; an entry declaring no `prompt` passes through unchanged.
 * Docs: /docs/tools § "Configuration fields".
 */
export function selectBuiltinToolsForModel(
  tools: ToolDefinitionConfig[],
  modelVision: boolean,
): ToolDefinitionConfig[] {
  const kind = modelVision ? "vision" : "text-only";
  const selected = tools.filter((t) => t.forModel === undefined || t.forModel === kind);
  if (!modelVision) return selected;
  return selected.map((t) => (t.name === "read_file" ? withoutArgument(t, "prompt") : t));
}

/**
 * The entry with one property dropped from its parameter schema, `required` along with it — on
 * a clone, the stored config is never rewritten. Entries without a parameter schema, or whose
 * properties do not declare `name`, come back as they are.
 */
function withoutArgument(def: ToolDefinitionConfig, name: string): ToolDefinitionConfig {
  const params = def.parameters;
  if (params === undefined) return def;
  const properties = params["properties"];
  if (properties === null || typeof properties !== "object") return def;
  if (!(name in (properties as Record<string, unknown>))) return def;
  const { [name]: _dropped, ...rest } = properties as Record<string, unknown>;
  const required = params["required"];
  const trimmed = Array.isArray(required)
    ? { required: required.filter((entry) => entry !== name) }
    : {};
  return { ...def, parameters: { ...params, properties: rest, ...trimmed } };
}

/**
 * Applies a tool entry's per-tool `call_description` toggle: the `description` call argument
 * is declared as a normal property in the entry's `parameters` (editable config is the
 * single source of truth) and is **required** there, so a tool that offers it always gets
 * one — the frontends can then pick a call's display form up front instead of guessing while
 * the arguments stream. When the entry sets `call_description: false`, the property is
 * filtered out of the schema handed to the LLM, `required` along with it — on an in-memory
 * clone only, the stored YAML is never rewritten. Missing/true, entries without a parameter
 * schema, and entries whose properties declare no `description` all pass through unchanged
 * (old configs predating the field are a no-op).
 */
function applyCallDescriptionToggle(def: ToolDefinitionConfig): ToolDefinitionConfig {
  return def.call_description === false ? withoutArgument(def, "description") : def;
}

export function buildToolConfig(state: AgentState): ToolConfig {
  const systemTools = state.systemConfig.tools;
  const builtin = systemTools?.builtin ?? defaultSystemConfig().tools?.builtin ?? [];
  return {
    customTools: builtin.map(applyCallDescriptionToggle),
    mcpServers: systemTools?.mcpServers ?? [],
  };
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
