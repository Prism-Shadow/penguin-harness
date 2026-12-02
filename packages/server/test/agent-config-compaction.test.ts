/**
 * The compaction's tool rounds, reminder and hand-off note through the Agent config route
 * (GET / PUT …/agents/:agentId/config, POST …/config/reset).
 *
 * - A file written before the three keys existed reports the values its Sessions run with: the
 *   built-in defaults. A save writes each one into the file and reads back as stored.
 * - A blank text is kept blank, as the prompt's is: it means "no line" for the reminder and the
 *   quoted data alone for the note, so it never reads back as the default.
 * - Tool rounds are an integer of 0 or more; anything else is refused with nothing written.
 * - Restoring the defaults brings the built-in values back.
 */
import fs from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import {
  DEFAULT_COMPACTION_HANDOFF_NOTE,
  DEFAULT_COMPACTION_MAX_ROUNDS,
  DEFAULT_COMPACTION_PROMPT,
  DEFAULT_COMPACTION_REMINDER,
  loadProjectConfig,
  saveProjectConfig,
  systemConfigPath,
} from "@prismshadow/penguin-core";
import type {
  AgentConfigResponse,
  ModelsResponse,
  ProjectCreateResponse,
  SessionContextResponse,
  SessionCreateResponse,
} from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("the compaction's rounds and texts on the Agent config route", () => {
  let t: TestApp;
  let alice: ReturnType<typeof apiClient>;
  let projectId: string;
  const configUrl = () => `/api/projects/${projectId}/agents/default_agent/config`;
  const configFile = () => systemConfigPath(t.root, projectId, "default_agent");
  const storedCompaction = async (): Promise<Record<string, unknown>> =>
    (parseYaml(await fs.readFile(configFile(), "utf8")) as { compaction: Record<string, unknown> })
      .compaction;
  const read = async (): Promise<AgentConfigResponse> =>
    (await (await alice.get(configUrl())).json()) as AgentConfigResponse;

  beforeAll(async () => {
    t = await createTestApp();
    const a = await provisionUser(t.app, "alice");
    alice = apiClient(t.app, a.cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });

  // Every case works in a Project of its own.
  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    const created = (await (
      await alice.post("/api/projects", {
        projectId: `alice-compaction_${projects}`,
        name: "Compaction project",
      })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
  });

  /** Rewrites the Agent's file into the shape written before the three keys existed. */
  async function dropTheKeys(): Promise<void> {
    const config = parseYaml(await fs.readFile(configFile(), "utf8")) as {
      compaction: Record<string, unknown>;
    };
    delete config.compaction.max_rounds;
    delete config.compaction.reminder;
    delete config.compaction.handoff_note;
    await fs.writeFile(configFile(), stringifyYaml(config), "utf8");
  }

  it("reports the built-in values for a file without the keys, and the stored ones once saved", async () => {
    await dropTheKeys();
    const before = await read();
    expect(before.config.compaction).toMatchObject({
      maxRounds: DEFAULT_COMPACTION_MAX_ROUNDS,
      reminder: DEFAULT_COMPACTION_REMINDER,
      handoffNote: DEFAULT_COMPACTION_HANDOFF_NOTE,
    });

    const put = await alice.put(configUrl(), {
      config: {
        compaction: {
          maxRounds: 3,
          reminder: "Round {{ROUNDS_USED}} of 3 done.",
          handoffNote: "No summary.\n{{LAST_TURN}}",
        },
      },
    });
    expect(put.status, await put.clone().text()).toBe(200);
    const saved = (await put.json()) as AgentConfigResponse;
    const want = {
      maxRounds: 3,
      reminder: "Round {{ROUNDS_USED}} of 3 done.",
      handoffNote: "No summary.\n{{LAST_TURN}}",
      // A save of the three leaves the rest of the section as it was.
      prompt: DEFAULT_COMPACTION_PROMPT,
      mode: "summarize",
    };
    expect(saved.config.compaction).toMatchObject(want);
    expect((await read()).config.compaction).toMatchObject(want);
    expect(await storedCompaction()).toMatchObject({
      max_rounds: 3,
      reminder: "Round {{ROUNDS_USED}} of 3 done.",
      handoff_note: "No summary.\n{{LAST_TURN}}",
    });
  });

  it("keeps a blank text blank, as the prompt does, and takes 0 tool rounds", async () => {
    const put = await alice.put(configUrl(), {
      config: { compaction: { maxRounds: 0, reminder: "", handoffNote: "", prompt: "" } },
    });
    expect(put.status, await put.clone().text()).toBe(200);
    const got = await read();
    expect(got.config.compaction).toMatchObject({
      maxRounds: 0,
      reminder: "",
      handoffNote: "",
      prompt: "",
    });
    expect(await storedCompaction()).toMatchObject({
      max_rounds: 0,
      reminder: "",
      handoff_note: "",
      prompt: "",
    });
  });

  it("refuses tool rounds that are not an integer of 0 or more, writing nothing", async () => {
    const before = await fs.readFile(configFile(), "utf8");
    for (const maxRounds of [-1, 1.5, "3"]) {
      const put = await alice.put(configUrl(), {
        config: { compaction: { maxRounds, reminder: "Changed." } },
      });
      expect(put.status, `maxRounds ${JSON.stringify(maxRounds)}`).toBe(400);
    }
    expect(await fs.readFile(configFile(), "utf8")).toBe(before);
  });

  it("brings the built-in values back on restore defaults", async () => {
    const put = await alice.put(configUrl(), {
      config: { compaction: { maxRounds: 2, reminder: "", handoffNote: "Mine." } },
    });
    expect(put.status).toBe(200);

    const reset = await alice.post(`${configUrl()}/reset`);
    expect(reset.status).toBe(200);
    const body = (await reset.json()) as AgentConfigResponse;
    expect(body.config.compaction).toMatchObject({
      maxRounds: DEFAULT_COMPACTION_MAX_ROUNDS,
      reminder: DEFAULT_COMPACTION_REMINDER,
      handoffNote: DEFAULT_COMPACTION_HANDOFF_NOTE,
    });
    expect(await storedCompaction()).toMatchObject({
      max_rounds: DEFAULT_COMPACTION_MAX_ROUNDS,
      reminder: DEFAULT_COMPACTION_REMINDER,
      handoff_note: DEFAULT_COMPACTION_HANDOFF_NOTE,
    });
  });

  it("Given a newly created Agent, When maxContextLength is set, omitted, cleared with null, or disabled, Then system_config.yaml and GET /api/sessions/:id/context reflect automatic, manual, and disabled modes", async () => {
    const initial = await read();
    expect(initial.config.compaction?.maxContextLength).toBeUndefined();
    expect(await storedCompaction()).not.toHaveProperty("max_context_length");

    // Seed a tiered 4-bucket model and a legacy 3-bucket model on disk.
    const proj = await loadProjectConfig(t.root, projectId);
    proj.models = [
      {
        provider: "custom",
        model_id: "gemini-tiered",
        base_url: "https://example.com/v1",
        api_key: "sk-test",
        context_window: 1_048_576,
        pricing: {
          unit: "usd_per_mtok",
          input: 2,
          cache_read: 0.2,
          cache_write: 2,
          output: 12,
          tiers: [{ above_prompt_tokens: 200_000, input: 4, cache_read: 0.4, output: 18 }],
        },
      },
      {
        provider: "custom",
        model_id: "legacy-1m",
        client_type: "openai-chat",
        base_url: "https://example.com/v1",
        api_key: "sk-test",
        context_window: 1_000_000,
        pricing: {
          unit: "usd_per_mtok",
          cache_read: 0.3,
          cache_write: 3.75,
          output: 15,
        },
      },
    ];
    proj.default_model = { provider: "custom", model_id: "gemini-tiered" };
    await saveProjectConfig(t.root, projectId, proj);

    // Unrelated PUT /models preserves raw 4-bucket tiers and keeps legacy 3-bucket without input.
    const modelsRes = (await (
      await alice.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    const putModels = await alice.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "custom", modelId: "gemini-tiered" },
      models: modelsRes.models.map((m) => ({
        provider: m.provider,
        modelId: m.modelId,
        displayName: m.modelId === "legacy-1m" ? "Legacy 1M" : "Gemini Tiered",
        ...(m.clientType !== undefined ? { clientType: m.clientType } : {}),
        baseUrl: "https://example.com/v1",
        apiKey: "sk-test",
        contextWindow: m.contextWindow,
        pricing: m.pricing,
      })),
    });
    expect(putModels.status, await putModels.clone().text()).toBe(200);
    const savedProj = await loadProjectConfig(t.root, projectId);
    const legacySaved = savedProj.models.find((m) => m.model_id === "legacy-1m")!;
    const tieredSaved = savedProj.models.find((m) => m.model_id === "gemini-tiered")!;
    expect(legacySaved.pricing).not.toHaveProperty("input");
    expect(tieredSaved.pricing).toMatchObject({
      input: 2,
      tiers: [{ above_prompt_tokens: 200_000, input: 4, cache_read: 0.4, output: 18 }],
    });

    // Create two Sessions: one on tiered 4-bucket (auto 175,000), one on legacy 3-bucket (auto 256,000).
    const sTieredRes = await alice.post(
      `/api/projects/${projectId}/agents/default_agent/sessions`,
      {
        provider: "custom",
        modelId: "gemini-tiered",
      },
    );
    expect(sTieredRes.status, await sTieredRes.clone().text()).toBe(201);
    const sTiered = ((await sTieredRes.json()) as SessionCreateResponse).session.sessionId;
    const sLegacyRes = await alice.post(
      `/api/projects/${projectId}/agents/default_agent/sessions`,
      {
        provider: "custom",
        modelId: "legacy-1m",
      },
    );
    expect(sLegacyRes.status, await sLegacyRes.clone().text()).toBe(201);
    const sLegacy = ((await sLegacyRes.json()) as SessionCreateResponse).session.sessionId;

    const readCtx = async (sid: string): Promise<SessionContextResponse> =>
      (await (await alice.get(`/api/sessions/${sid}/context`)).json()) as SessionContextResponse;

    expect(await readCtx(sTiered)).toMatchObject({
      compactionThreshold: 175_000,
      compactionThresholdMode: "automatic",
    });
    expect(await readCtx(sLegacy)).toMatchObject({
      compactionThreshold: 256_000,
      compactionThresholdMode: "automatic",
    });

    // Add a YAML comment, set manual 600,000, verify partial PUT omitting maxContextLength keeps it.
    const rawBefore = await fs.readFile(configFile(), "utf8");
    await fs.writeFile(configFile(), `# keep this comment\n${rawBefore}`, "utf8");
    expect(
      (await alice.put(configUrl(), { config: { compaction: { maxContextLength: 600_000 } } }))
        .status,
    ).toBe(200);
    expect(
      (await alice.put(configUrl(), { config: { compaction: { mode: "discard" } } })).status,
    ).toBe(200);
    expect((await read()).config.compaction?.maxContextLength).toBe(600_000);
    expect(await readCtx(sTiered)).toMatchObject({
      compactionThreshold: 600_000,
      compactionThresholdMode: "manual",
    });

    // Invalid maxContextLength values fail with 400 and leave disk untouched.
    const snapshot = await fs.readFile(configFile(), "utf8");
    for (const bad of [0, -2, 1.5, 1e21, "auto"]) {
      const badRes = await alice.put(configUrl(), {
        config: { compaction: { maxContextLength: bad } },
      });
      expect(badRes.status, `maxContextLength=${String(bad)}`).toBe(400);
    }
    expect(await fs.readFile(configFile(), "utf8")).toBe(snapshot);

    // Clearing via maxContextLength: null deletes max_context_length, keeps comments, returns to automatic.
    const cleared = await alice.put(configUrl(), {
      config: { compaction: { maxContextLength: null } },
    });
    expect(cleared.status, await cleared.clone().text()).toBe(200);
    expect((await read()).config.compaction?.maxContextLength).toBeUndefined();
    const yamlAfterClear = await fs.readFile(configFile(), "utf8");
    expect(yamlAfterClear).toContain("# keep this comment");
    expect(await storedCompaction()).not.toHaveProperty("max_context_length");
    expect(await readCtx(sTiered)).toMatchObject({
      compactionThreshold: 175_000,
      compactionThresholdMode: "automatic",
    });

    // Setting -1 disables context-size compaction (even if .project_config.toml is malformed).
    expect(
      (await alice.put(configUrl(), { config: { compaction: { maxContextLength: -1 } } })).status,
    ).toBe(200);
    expect(await readCtx(sTiered)).toMatchObject({
      compactionThreshold: null,
      compactionThresholdMode: "disabled",
    });

    // Output-only and inherited-cache_write four-bucket rows accept omitted buckets on PUT /models
    // and round-trip through GET /models -> PUT /models without materializing omitted keys.
    const seedSpecial = await alice.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "custom", modelId: "gemini-tiered" },
      models: [
        ...modelsRes.models.map((m) => ({
          provider: m.provider,
          modelId: m.modelId,
          ...(m.clientType !== undefined ? { clientType: m.clientType } : {}),
          baseUrl: "https://example.com/v1",
          apiKey: "sk-test",
          contextWindow: m.contextWindow,
          pricing: m.pricing,
        })),
        {
          provider: "custom",
          modelId: "inherited-cw",
          clientType: "openai-chat",
          baseUrl: "https://example.com/v1",
          apiKey: "sk-test",
          contextWindow: 1_000_000,
          pricing: { input: 2, cacheRead: 0.2, output: 12 },
        },
        {
          provider: "custom",
          modelId: "output-only",
          clientType: "openai-chat",
          baseUrl: "https://example.com/v1",
          apiKey: "sk-test",
          contextWindow: 1_000_000,
          pricing: { output: 15 },
        },
      ],
    });
    expect(seedSpecial.status, await seedSpecial.clone().text()).toBe(200);

    const fetched = (await (
      await alice.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    const savedAgain = await alice.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "custom", modelId: "gemini-tiered" },
      models: fetched.models.map((m) => ({
        provider: m.provider,
        modelId: m.modelId,
        ...(m.clientType !== undefined ? { clientType: m.clientType } : {}),
        baseUrl: "https://example.com/v1",
        apiKey: "sk-test",
        contextWindow: m.contextWindow,
        pricing: m.pricing,
      })),
    });
    expect(savedAgain.status).toBe(200);
    const rawAfterRoundTrip = await t.deps.projectConfigService.readRaw(projectId);
    const rawModels = rawAfterRoundTrip.models as Array<Record<string, unknown>>;
    const rawInherited = rawModels.find((m) => m.model_id === "inherited-cw")!.pricing as Record<
      string,
      unknown
    >;
    const rawOutputOnly = rawModels.find((m) => m.model_id === "output-only")!.pricing as Record<
      string,
      unknown
    >;
    expect(rawInherited).toEqual({ unit: "usd_per_mtok", input: 2, cache_read: 0.2, output: 12 });
    expect(rawOutputOnly).toEqual({ unit: "usd_per_mtok", output: 15 });

    // An older three-bucket PUT /models client saving a displayName change preserves 4-bucket input & tiers.
    const legacyPutOnTiered = await alice.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "custom", modelId: "gemini-tiered" },
      models: fetched.models.map((m) => ({
        provider: m.provider,
        modelId: m.modelId,
        displayName: m.modelId === "gemini-tiered" ? "Gemini Renamed" : m.displayName,
        ...(m.clientType !== undefined ? { clientType: m.clientType } : {}),
        baseUrl: "https://example.com/v1",
        apiKey: "sk-test",
        contextWindow: m.contextWindow,
        pricing: m.pricing
          ? {
              cacheRead: m.pricing.cacheRead,
              cacheWrite: m.pricing.cacheWrite,
              output: m.pricing.output,
            }
          : undefined,
      })),
    });
    expect(legacyPutOnTiered.status).toBe(200);
    const rawAfterLegacyPut = await t.deps.projectConfigService.readRaw(projectId);
    const rawTieredAfterLegacyPut = (
      rawAfterLegacyPut.models as Array<Record<string, unknown>>
    ).find((m) => m.model_id === "gemini-tiered")!.pricing as Record<string, unknown>;
    expect(rawTieredAfterLegacyPut).toMatchObject({
      input: 2,
      tiers: [{ above_prompt_tokens: 200_000, input: 4, cache_read: 0.4, output: 18 }],
    });
  });
});
