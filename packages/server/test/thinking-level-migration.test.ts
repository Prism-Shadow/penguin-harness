/**
 * The one-time thinking-level migration (thinking-level-migration.ts; kept until 1.0).
 *
 * - Given an Agent without `model.thinking_level`, it is written `medium` (the Project's
 *   new-chat level where one is stored); an Agent with a level keeps its file as it was.
 * - Given Session rows and Agent API rows without a level, each gets its Agent's level as it
 *   applies on its model; a model MMSP cannot resolve keeps the level as named, and a stored
 *   value is never touched.
 * - Given a Project without a new-chat level, it is written `medium` as it applies on the default
 *   model: a model that does not list `medium` gets the level `medium` runs as there.
 * - Given a `default_chat` that is not a table, it stays as it is written: it may be a permission
 *   setting somebody misspelled, and a block written over it would drop it. Everything else is
 *   migrated, and the Project is finished.
 * - Given a finished ledger row, nothing runs again: a level removed afterwards stays removed.
 * - Given a data root whose Project was never migrated, a server that starts on it migrates it
 *   before it serves.
 * - Given such a Project without its `default_agent`, which the RSI workbench migration makes
 *   anew at the same start, the Agent and the conversations it had get the level they ran at,
 *   not the default model's own: this migration comes first.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parse } from "smol-toml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentDir, projectConfigPath, systemConfigPath } from "@prismshadow/penguin-core";
import type { ModelEntry, ProjectConfig, ThinkingLevelName } from "@prismshadow/penguin-core";
import type { ProjectDataMigrationRow } from "@prismshadow/penguin-library-setting";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { AgentApiRow } from "@prismshadow/penguin-library-agent-api";
import {
  THINKING_LEVEL_MIGRATION,
  migrateThinkingLevelsOnce,
} from "../src/services/thinking-level-migration.js";
import { createTestApp, restartTestApp } from "./helpers.js";

const PROJECT = "levels_project";
/** A model nothing routes: MMSP cannot say what a level applies as on it. */
const LOCAL: ModelEntry = { provider: "custom", model_id: "local-model" };
/** DeepSeek V4 Pro lists none / low / high / max: medium runs as high. */
const V4_PRO: ModelEntry = { provider: "deepseek", model_id: "deepseek-v4-pro" };

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-thinking-migration-"));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function writeAgent(agentId: string, yaml: string): Promise<string> {
  const file = systemConfigPath(root, PROJECT, agentId);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, yaml);
  return file;
}

/** The server's stores as the migration reaches them, in memory. */
function stores(config: ProjectConfig, sessions: SessionRow[], api: AgentApiRow[]) {
  const ledger = new Map<string, ProjectDataMigrationRow>();
  let raw: Record<string, unknown> = {
    ...(config.default_chat ? { default_chat: { ...config.default_chat } } : {}),
  };
  return {
    raw: () => raw,
    ledger,
    deps: {
      ledger: {
        get: (name: string, projectId: string) => ledger.get(`${name}/${projectId}`) ?? null,
        begin: (name: string, projectId: string, at: string) => {
          const key = `${name}/${projectId}`;
          if (!ledger.has(key)) ledger.set(key, { begunAt: at, finishedAt: null });
        },
        finish: (name: string, projectId: string, at: string) => {
          const key = `${name}/${projectId}`;
          ledger.set(key, { begunAt: ledger.get(key)?.begunAt ?? at, finishedAt: at });
        },
      },
      root,
      projectId: PROJECT,
      projectConfig: {
        loadConfig: async () => config,
        readRaw: async () => raw,
        writeRaw: async (_projectId: string, next: Record<string, unknown>) => {
          raw = next;
        },
      },
      sessions: {
        listByProject: () => sessions,
        updateThinkingLevel: (sessionId: string, level: ThinkingLevelName) => {
          sessions.find((s) => s.sessionId === sessionId)!.thinkingLevel = level;
        },
      },
      agentApi: {
        get: (projectId: string, agentId: string) =>
          api.find((r) => r.projectId === projectId && r.agentId === agentId) ?? null,
        set: (
          projectId: string,
          agentId: string,
          patch: { thinkingLevel?: ThinkingLevelName | null },
        ) => {
          const row = api.find((r) => r.projectId === projectId && r.agentId === agentId)!;
          Object.assign(row, patch);
          return row;
        },
      },
      now: () => "2026-12-14T00:00:00.000Z",
    },
  };
}

const session = (
  sessionId: string,
  agentId: string,
  model: ModelEntry,
  thinkingLevel?: ThinkingLevelName,
): SessionRow =>
  ({
    sessionId,
    projectId: PROJECT,
    agentId,
    provider: model.provider,
    modelId: model.model_id,
    ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
  }) as SessionRow;

const apiRow = (agentId: string, model: ModelEntry | null): AgentApiRow =>
  ({
    projectId: PROJECT,
    agentId,
    enabled: true,
    open: false,
    approvalMode: "allow-all",
    model: model === null ? null : { provider: model.provider, modelId: model.model_id },
    thinkingLevel: null,
    workspace: null,
    maxConcurrentRuns: 4,
  }) as AgentApiRow;

describe("thinking-level migration", () => {
  it("writes medium where nothing is stored, leaves stored values, and runs once", async () => {
    const unset = await writeAgent(
      "helper",
      "# my helper\nname: Helper\nmodel:\n  max_tokens: 8000\n",
    );
    const explicitYaml = "name: Fixed\nmodel:\n  thinking_level: low\n";
    const explicit = await writeAgent("fixed", explicitYaml);
    const config: ProjectConfig = { models: [LOCAL], default_model: LOCAL };
    const sessions = [
      session("s-unset", "helper", LOCAL),
      session("s-fixed-agent", "fixed", LOCAL),
      session("s-pinned", "helper", LOCAL, "max"),
    ];
    const api = [apiRow("helper", null)];
    const s = stores(config, sessions, api);

    await migrateThinkingLevelsOnce(s.deps);

    const written = await fs.readFile(unset, "utf8");
    expect(written).toContain("# my helper");
    expect(written).toMatch(/thinking_level: medium/);
    expect(await fs.readFile(explicit, "utf8")).toBe(explicitYaml);
    expect(sessions.map((r) => r.thinkingLevel)).toEqual(["medium", "low", "max"]);
    expect(api[0]!.thinkingLevel).toBe("medium");
    expect(s.raw()).toEqual({ default_chat: { thinking_level: "medium" } });
    expect(s.ledger.get(`${THINKING_LEVEL_MIGRATION}/${PROJECT}`)?.finishedAt).not.toBeNull();

    // Finished: a level the user removes afterwards stays removed.
    await fs.writeFile(unset, "name: Helper\n");
    await migrateThinkingLevelsOnce(s.deps);
    expect(await fs.readFile(unset, "utf8")).toBe("name: Helper\n");
  });

  it("gives an Agent without a level the Project's new-chat level, and keeps that level", async () => {
    const unset = await writeAgent("helper", "name: Helper\n");
    const config: ProjectConfig = {
      models: [LOCAL],
      default_model: LOCAL,
      default_chat: { thinking_level: "xhigh" },
    };
    const sessions = [session("s", "helper", LOCAL)];
    const s = stores(config, sessions, []);

    await migrateThinkingLevelsOnce(s.deps);

    expect(await fs.readFile(unset, "utf8")).toMatch(/thinking_level: xhigh/);
    expect(sessions[0]!.thinkingLevel).toBe("xhigh");
    expect(s.raw()).toEqual({ default_chat: { thinking_level: "xhigh" } });
  });

  it.each([
    ["a string", "always-ask"],
    ["a list of tables", [{ approval_mode: "always-ask" }]],
    ["a date", parse("written = 2026-12-22").written],
  ])("leaves a default_chat that is %s as it is written", async (_, written) => {
    const unset = await writeAgent("helper", "name: Helper\n");
    const s = stores({ models: [LOCAL], default_model: LOCAL }, [], []);
    const file = { name: "Mine", default_chat: written };
    await s.deps.projectConfig.writeRaw(PROJECT, file);

    await migrateThinkingLevelsOnce(s.deps);

    expect(s.raw()).toEqual(file);
    expect(await fs.readFile(unset, "utf8")).toMatch(/thinking_level: medium/);
    expect(s.ledger.get(`${THINKING_LEVEL_MIGRATION}/${PROJECT}`)?.finishedAt).not.toBeNull();
  });

  it("a model that does not list medium gets the level medium runs as there", async () => {
    const unset = await writeAgent("helper", "name: Helper\n");
    const config: ProjectConfig = { models: [V4_PRO, LOCAL], default_model: V4_PRO };
    const sessions = [session("on-v4", "helper", V4_PRO), session("on-local", "helper", LOCAL)];
    const api = [apiRow("helper", null)];
    const s = stores(config, sessions, api);

    await migrateThinkingLevelsOnce(s.deps);

    // The Agent runs on any model: written as named, applied per model as before.
    expect(await fs.readFile(unset, "utf8")).toMatch(/thinking_level: medium/);
    expect(sessions.map((r) => r.thinkingLevel)).toEqual(["high", "medium"]);
    expect(api[0]!.thinkingLevel).toBe("high");
    expect(s.raw()).toEqual({ default_chat: { thinking_level: "high" } });
  });

  it("runs while the server starts, for a Project no server migrated yet", async () => {
    let t = await createTestApp({ durableDatabase: true });
    try {
      const file = systemConfigPath(t.root, "default_project", "old_helper");
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, "name: Old helper\n");
      const removed = t.deps.db
        .prepare("DELETE FROM project_data_migrations WHERE name = ? AND project_id = ?")
        .run(THINKING_LEVEL_MIGRATION, "default_project");
      expect(removed.changes).toBe(1);

      t = await restartTestApp(t);

      expect(await fs.readFile(file, "utf8")).toMatch(/thinking_level: medium/);
    } finally {
      await t.cleanup();
    }
  });

  it("comes before the RSI workbench migration makes a missing default_agent", async () => {
    let t = await createTestApp({ durableDatabase: true });
    try {
      // Its own default level is not medium, and a new Agent takes it where the Project names none.
      const model = { provider: "custom", model_id: "claude-4-8" };
      await fs.writeFile(
        projectConfigPath(t.root, "default_project"),
        `default_model = { provider = "${model.provider}", model_id = "${model.model_id}" }\n` +
          `[[models]]\nprovider = "${model.provider}"\nmodel_id = "${model.model_id}"\n`,
      );
      const file = systemConfigPath(t.root, "default_project", "default_agent");
      await fs.rm(agentDir(t.root, "default_project", "default_agent"), { recursive: true });
      t.deps.sessionsRepo.insert({
        ...session("old", "default_agent", model),
        projectId: "default_project",
        workspace: t.root,
        approvalMode: "allow-all",
        title: null,
        client: "web",
        createdAt: "2026-12-01T00:00:00.000Z",
        lastActiveAt: "2026-12-01T00:00:00.000Z",
      });
      t.deps.db.prepare("DELETE FROM project_data_migrations").run();

      t = await restartTestApp(t);

      expect(await fs.readFile(file, "utf8")).toMatch(/thinking_level: medium/);
      expect(t.deps.sessionsRepo.findById("old")?.thinkingLevel).toBe("medium");
    } finally {
      await t.cleanup();
    }
  });
});
