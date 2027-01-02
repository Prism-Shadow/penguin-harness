/**
 * The one-time migration that writes out every thinking level a Project left unset (owner
 * decision of 2026-12-14, option A). Before it, an unset level fell through to a built-in
 * `medium` at request time; now every stored thinking setting holds an explicit level, and the
 * request path has no built-in level (core's `configuredThinkingLevel`). What each unset place is
 * written with is what it ran at, so nothing a user sees or sends changes:
 *
 * 1. **Agents** (employees included — an employee is an Agent): `model.thinking_level` absent from
 *    `system_config.yaml` becomes the Project's `default_chat.thinking_level`, else `medium` — the
 *    chain's answer. An Agent runs on any model, so the level is written as the chain named it
 *    (each request applies it per model, as before). The system Agent runs no Sessions and is left.
 * 2. **The Project's new-chat default**: an absent `default_chat.thinking_level` becomes `medium`
 *    as it applies on the default model (the level `medium` runs as where that model does not list
 *    it, MMSP's `appliesAs`), `medium` when no default model resolves. Written after
 *    the Agents, which read the old value. A `default_chat` that is not a table is left alone.
 * 3. **Sessions** (desk Sessions included): an index row without a level gets its Agent's level as
 *    it applies on the row's model, the level its requests already went out at.
 * 4. **Agent API settings**: a row without a level gets its Agent's level as it applies on the
 *    API's model (its own, else the Project default).
 *
 * A value already stored is never touched. Schedules and tasks name no level of their own: their
 * Sessions are created from the (now explicit) Agent level.
 *
 * Once per Project, recorded in the `project_data_migrations` ledger under
 * {@link THINKING_LEVEL_MIGRATION}: begun before the first write, finished after the last, never
 * run again once finished — a level the user changes afterwards stays as they set it. The Project
 * config is read afresh when it runs, after the other one-time migrations of
 * ProjectConfigService.migrateStoredConfigs have written theirs. A Project this build creates is
 * recorded finished at its creation (ProjectServiceProvider): everything it stores carries a level.
 * Each step writes only what is still unset, so a run cut short is resumed by the next start.
 *
 * BACKWARD COMPATIBILITY. Kept until 0.3. Whoever prepares 0.3 removes this file,
 * ThinkingLevelMigrationInitializer in platform.ts, the THINKING_LEVEL_MIGRATION line in
 * ProjectServiceProvider, test/thinking-level-migration.test.ts, and the thinking-level case in
 * test/startup-boot.test.ts; see changelog/0.2.23/2026-12-14-backward-compatibility.md.
 */
import fs from "node:fs/promises";
import { parseDocument } from "yaml";
import {
  SEED_THINKING_LEVEL,
  THINKING_LEVEL_NAMES,
  agentsDir,
  atomicWriteFile,
  entryThinkingLevel,
  getModel,
  isSystemAgentConfig,
  listProjectDirs,
  systemConfigPath,
} from "@prismshadow/penguin-core";
import type { ModelRef, ProjectConfig, ThinkingLevelName } from "@prismshadow/penguin-core";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppInitializerFn } from "@prismshadow/penguin-library-platform/app-initializers";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import type { ProjectConfigStore } from "@prismshadow/penguin-library-project";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import type { Clock, Paths } from "../hmr/capabilities.js";

/** The ledger's name for this migration. */
export const THINKING_LEVEL_MIGRATION = "2026-12-14-thinking-levels";

type RawTable = Record<string, unknown>;

const isLevel = (value: unknown): value is ThinkingLevelName =>
  typeof value === "string" && (THINKING_LEVEL_NAMES as readonly string[]).includes(value);

const isTable = (value: unknown): value is RawTable =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export interface ThinkingLevelMigrationDeps {
  ledger: ProjectDataMigrations;
  root: string;
  projectId: string;
  projectConfig: Pick<ProjectConfigStore, "loadConfig" | "readRaw" | "writeRaw">;
  sessions: Pick<SessionIndex, "listByProject" | "updateThinkingLevel">;
  agentApi: Pick<AgentApi, "get" | "set">;
  now: () => string;
}

/** `level` as it applies on the configured row `ref` names; itself where no row resolves. */
function onModel(
  config: ProjectConfig,
  ref: ModelRef | undefined,
  level: ThinkingLevelName,
): ThinkingLevelName {
  const entry = ref !== undefined ? getModel(config, ref) : undefined;
  return entry !== undefined ? entryThinkingLevel(config, entry, level) : level;
}

/**
 * Writes the level into each Agent of the Project whose config names none; returns every
 * Agent's level as it stands afterwards (a value that is not a level reads as `inherited`).
 */
async function migrateAgents(
  root: string,
  projectId: string,
  inherited: ThinkingLevelName,
): Promise<Map<string, ThinkingLevelName>> {
  const levels = new Map<string, ThinkingLevelName>();
  const entries = await fs
    .readdir(agentsDir(root, projectId), { withFileTypes: true })
    .catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const agentId = entry.name;
    const file = systemConfigPath(root, projectId, agentId);
    let text: string;
    try {
      text = await fs.readFile(file, "utf8");
    } catch {
      continue;
    }
    const doc = parseDocument(text);
    if (isSystemAgentConfig(agentId, doc.toJS())) continue;
    const stored: unknown = doc.getIn(["model", "thinking_level"]);
    if (stored === undefined || stored === null) {
      doc.setIn(["model", "thinking_level"], inherited);
      await atomicWriteFile(file, doc.toString(), { followSymlinks: true });
      levels.set(agentId, inherited);
    } else {
      levels.set(agentId, isLevel(stored) ? stored : inherited);
    }
  }
  return levels;
}

/**
 * Migrates one Project unless the ledger records it finished. A failed write leaves it begun and
 * unfinished, for the next start to resume; the error reaches the caller.
 */
export async function migrateThinkingLevelsOnce(deps: ThinkingLevelMigrationDeps): Promise<void> {
  const { ledger, root, projectId, now } = deps;
  const progress = ledger.get(THINKING_LEVEL_MIGRATION, projectId);
  if (progress !== null && progress.finishedAt !== null) return;
  ledger.begin(THINKING_LEVEL_MIGRATION, projectId, now());

  // Read now, after the other one-time migrations wrote theirs.
  const config = await deps.projectConfig.loadConfig(projectId);
  const projectLevel = config.default_chat?.thinking_level;
  // What an Agent without a level ran at: the Project's new-chat level, else the built-in one.
  const inherited: ThinkingLevelName = projectLevel ?? SEED_THINKING_LEVEL;

  const agentLevels = await migrateAgents(root, projectId, inherited);
  const agentLevel = (agentId: string) => agentLevels.get(agentId) ?? inherited;

  if (projectLevel === undefined) {
    const raw = await deps.projectConfig.readRaw(projectId);
    const block = raw.default_chat ?? {};
    // Not a table: nobody can tell what it was meant to say, the approval mode for one, so it is
    // left for a person to mend rather than written over.
    if (isTable(block) && block.thinking_level === undefined) {
      const level = onModel(config, config.default_model, SEED_THINKING_LEVEL);
      await deps.projectConfig.writeRaw(projectId, {
        ...raw,
        default_chat: { ...block, thinking_level: level },
      });
    }
  }

  for (const row of deps.sessions.listByProject(projectId)) {
    if (row.thinkingLevel) continue;
    const ref = { provider: row.provider, model_id: row.modelId };
    deps.sessions.updateThinkingLevel(row.sessionId, onModel(config, ref, agentLevel(row.agentId)));
  }

  for (const agentId of agentLevels.keys()) {
    const api = deps.agentApi.get(projectId, agentId);
    if (api === null || api.thinkingLevel !== null) continue;
    const ref =
      api.model !== null
        ? { provider: api.model.provider, model_id: api.model.modelId }
        : config.default_model;
    deps.agentApi.set(
      projectId,
      agentId,
      { thinkingLevel: onModel(config, ref, agentLevel(agentId)) },
      now(),
    );
  }

  ledger.finish(THINKING_LEVEL_MIGRATION, projectId, now());
}

/**
 * Runs the one-time thinking-level migration for every existing Project during boot.
 *
 * Requiring `ProjectConfigStore` orders this initializer after `projects.config-migration`
 * (`ProjectConfigServiceProvider`) and before any `ready` hooks. A failure while listing or
 * migrating a Project is recorded on the error dashboard without blocking boot or other Projects;
 * unfinished Projects remain eligible for retry on the next start.
 */
@Component({
  contributes: {
    "AppInitializersModule.init": [{ id: "projects.thinking-level-migration" }],
  },
})
export class ThinkingLevelMigrationInitializer {
  @Use() private readonly paths!: Paths;
  @Use() private readonly clock!: Clock;
  @Use() private readonly dataMigrations!: ProjectDataMigrations;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly agentApi!: AgentApi;
  @Use() private readonly errors!: Errors;
  @Bind("projects.thinking-level-migration") migrateThinkingLevels!: AppInitializerFn;

  setup(): void {
    this.migrateThinkingLevels = async () => {
      const { root } = this.paths;
      const record = (err: unknown) =>
        this.errors.record({ source: "process", err, code: "thinking_level_migration_failed" });
      const dirs = await listProjectDirs(root).catch((err: unknown) => {
        record(err);
        return null;
      });
      if (dirs === null) return;
      for (const { id } of dirs) {
        await migrateThinkingLevelsOnce({
          ledger: this.dataMigrations,
          root,
          projectId: id,
          projectConfig: this.projectConfig,
          sessions: this.sessions,
          agentApi: this.agentApi,
          now: () => this.clock.now().toISOString(),
        }).catch(record);
      }
    };
  }
}
