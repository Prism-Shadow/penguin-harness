/**
 * The one-time PRFC-0040 `thinking_levels` backfill, through the server's real config store.
 *
 * - Given a Project file from before `thinking_levels`, when the server reads it, then each row
 *   keeps the thinking it had: a catalog preset gets the catalog's levels, a custom row on a
 *   client that used to send a thinking level gets that back, and a row that never sent one
 *   (openai-chat, a non-thinking preset) or already stores a list is left as written.
 * - Given a migrated file, when a row without `thinking_levels` is added later (through the
 *   server or core's typed writer) and the file is read again, then that row keeps the opt-in
 *   default and the file is not rewritten.
 * - Given a file this server wrote (a Project created on this release), when a relay row is added
 *   to it, then the backfill never touches it.
 */
import fs from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  loadProjectConfig,
  projectConfigPath,
  renderProjectConfigToml,
  saveProjectConfig,
} from "@prismshadow/penguin-core";
import { createTestApp, provisionUser, apiClient } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const FIVE = ["low", "medium", "high", "xhigh", "max"];

/** A `.project_config.toml` as a release before PRFC-0040 wrote it: no row stores thinking_levels. */
function legacyConfig(): Record<string, unknown> {
  return {
    name: "legacy",
    providers: {
      openrouter: { base_url: "https://openrouter.ai/api/v1", client_type: "openai-responses" },
      "penguin-go": { base_url: "https://go.penguin.ooo/api/v1", client_type: "mmsp" },
    },
    models: [
      { provider: "openrouter", model_id: "anthropic/claude-fable-5.1" },
      { provider: "penguin-go", model_id: "gemini-omni-1.2-flash" },
      {
        provider: "relay",
        model_id: "claude-fable-5.1",
        client_type: "ant-messages",
        base_url: "https://relay.example.com",
      },
      {
        provider: "relay",
        model_id: "qwen-plus",
        client_type: "openai-chat",
        base_url: "https://relay.example.com/v1",
      },
      {
        provider: "proxy",
        model_id: "claude-fable-5.1",
        client_type: "anthropic-official",
        base_url: "https://proxy.example.com",
      },
      {
        provider: "relay",
        model_id: "plain-model",
        client_type: "openai-responses",
        base_url: "https://relay.example.com/v1",
        thinking_levels: [],
      },
    ],
  };
}

type Row = { provider: string; model_id: string; thinking_levels?: string[] };
const row = (rows: unknown, provider: string, modelId: string) =>
  (rows as Row[]).find((m) => m.provider === provider && m.model_id === modelId);

describe("thinking_levels backfill", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let sequence = 0;
  beforeAll(async () => {
    t = await createTestApp();
    const user = await provisionUser(t.app, "thinking_owner");
    owner = apiClient(t.app, user.cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });
  /** Puts a pre-PRFC-0040 file on disk the way an older release left it: not through writeRaw. */
  async function writeLegacy(id: string) {
    await fs.writeFile(projectConfigPath(t.root, id), renderProjectConfigToml(legacyConfig()));
  }
  async function project() {
    const projectId = `thinking_owner-project_${++sequence}`;
    expect((await owner.post("/api/projects", { projectId })).status).toBe(201);
    return projectId;
  }

  it("a file from before thinking_levels keeps every row's thinking on the server's read", async () => {
    const id = await project();
    await writeLegacy(id);
    const raw = await t.deps.projectConfigService.readRaw(id);
    expect(raw.thinking_levels_backfilled).toBe(true);
    expect(row(raw.models, "openrouter", "anthropic/claude-fable-5.1")?.thinking_levels).toEqual(
      FIVE,
    );
    expect(row(raw.models, "relay", "claude-fable-5.1")?.thinking_levels).toEqual(FIVE);
    expect(row(raw.models, "proxy", "claude-fable-5.1")?.thinking_levels).toEqual(FIVE);
    // Never sent a thinking level before, or the owner already said what it takes.
    expect(row(raw.models, "penguin-go", "gemini-omni-1.2-flash")).not.toHaveProperty(
      "thinking_levels",
    );
    expect(row(raw.models, "relay", "qwen-plus")).not.toHaveProperty("thinking_levels");
    expect(row(raw.models, "relay", "plain-model")?.thinking_levels).toEqual([]);
  });

  it("a row added after the backfill keeps the opt-in default, and a second read rewrites nothing", async () => {
    const id = await project();
    await writeLegacy(id);
    await t.deps.projectConfigService.readRaw(id);
    // Core's typed writer (the CLI's path) round-trips the stamp.
    const cfg = await loadProjectConfig(t.root, id);
    cfg.models.push({
      provider: "relay",
      model_id: "new-relay-model",
      client_type: "ant-messages",
      base_url: "https://relay.example.com",
    });
    await saveProjectConfig(t.root, id, cfg);
    const file = projectConfigPath(t.root, id);
    const written = await fs.readFile(file, "utf8");
    const raw = await t.deps.projectConfigService.readRaw(id);
    expect(row(raw.models, "relay", "new-relay-model")).not.toHaveProperty("thinking_levels");
    expect(await fs.readFile(file, "utf8")).toBe(written);
  });

  it("a Project created on this release is never backfilled", async () => {
    const id = await project();
    const raw = await t.deps.projectConfigService.readRaw(id);
    expect(raw.thinking_levels_backfilled).toBe(true);
    await t.deps.projectConfigService.writeRaw(id, {
      ...raw,
      models: [
        ...(raw.models as Row[]),
        {
          provider: "relay",
          model_id: "fresh-relay-model",
          client_type: "openai-responses",
          base_url: "https://relay.example.com/v1",
        },
      ],
    });
    const after = await t.deps.projectConfigService.readRaw(id);
    expect(row(after.models, "relay", "fresh-relay-model")).not.toHaveProperty("thinking_levels");
  });
});
