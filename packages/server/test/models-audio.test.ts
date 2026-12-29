/**
 * Given models with no stored audio capability, the models API recognizes chat audio
 * on registered routes and excludes transcription tools and unknown endpoints.
 * Given an explicit declaration on creation, it survives ordinary saves but not route changes.
 * Given a registered model, the API also says what goes in and comes out and its longest output,
 * and stores neither.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ModelsResponse, ProjectCreateResponse } from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("automatic chat audio input", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let projectId: string;

  beforeAll(async () => {
    t = await createTestApp();
    owner = apiClient(t.app, (await provisionUser(t.app, "owner_a")).cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });

  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    const created = (await (
      await owner.post("/api/projects", {
        projectId: `owner_a-audio_${projects}`,
        name: "audio project",
      })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
  });

  it("reports audio for registered chat models without writing a project setting", async () => {
    const path = `/api/projects/${projectId}/models`;
    const { models } = (await (await owner.get(path)).json()) as ModelsResponse;
    const hasAudio = (provider: string, modelId: string) => {
      const row = models.find((m) => m.provider === provider && m.modelId === modelId);
      expect(row, `${provider} ${modelId}`).toBeDefined();
      return row!.audio === true;
    };
    expect(hasAudio("penguin-go", "gemini-4-argon")).toBe(true);
    expect(hasAudio("opencode-go", "gemini-4-argon")).toBe(true);
    expect(hasAudio("google", "gemini-4-argon")).toBe(true);
    expect(hasAudio("openai", "gpt-6.3-astra")).toBe(true);
    expect(hasAudio("openrouter", "openai/gpt-6.3-astra")).toBe(true);
    expect(hasAudio("openrouter", "google/gemini-4-argon")).toBe(false);
    expect(hasAudio("penguin-go", "deepseek-asr")).toBe(false);
    const raw = await t.deps.projectConfigService.readRaw(projectId);
    expect((raw.models as object[]).some((row) => "audio" in row)).toBe(false);
  });

  it("says what a registered model takes in and gives back, and its longest output", async () => {
    const path = `/api/projects/${projectId}/models`;
    const { models } = (await (await owner.get(path)).json()) as ModelsResponse;
    const find = (modelId: string) =>
      models.find((m) => m.provider === "google" && m.modelId === modelId);
    expect(find("gemini-3.8-flash")).toMatchObject({
      modalities: { input: ["Text", "Image", "Video", "Audio"], output: ["Text"] },
      maxOutputTokens: expect.any(Number),
    });
    expect(find("gemini-nano-banana-3")!.modalities!.output).toEqual(["Image"]);
    const put = await owner.put(path, { models: [{ provider: "custom", modelId: "unknown-1" }] });
    expect(((await put.json()) as ModelsResponse).models[0]).not.toHaveProperty("modalities");
    const raw = await t.deps.projectConfigService.readRaw(projectId);
    expect((raw.models as object[]).some((row) => "modalities" in row)).toBe(false);
  });

  it("accepts a custom audio declaration on creation only and drops it on a route change", async () => {
    const path = `/api/projects/${projectId}/models`;
    const model = { provider: "custom", modelId: "voice-example", clientType: "openai-chat" };
    const save = async (patch: Record<string, unknown>, url = "https://one.invalid") => {
      const result = await owner.put(path, {
        models: [{ ...model, ...patch }],
        providers: { custom: { baseUrl: url } },
      });
      expect(result.status).toBe(200);
      return ((await result.json()) as ModelsResponse).models[0]!;
    };
    const invalid = await owner.put(path, { models: [{ ...model, audioInput: "true" }] });
    expect(invalid.status).toBe(400);
    expect(await save({ audioInput: true, vision: false })).toMatchObject({
      audio: true,
      vision: false,
    });
    expect(await save({ displayName: "Test model" })).toMatchObject({ audio: true });
    expect(await save({ audioInput: false })).toMatchObject({ audio: true });
    expect(await save({}, "https://two.invalid")).not.toHaveProperty("audio");
    expect(await save({ audioInput: true })).not.toHaveProperty("audio");
  });

  it("follows the effective connection and ignores attempted overrides", async () => {
    const path = `/api/projects/${projectId}/models`;
    const argon = { provider: "google", modelId: "gemini-4-argon" };
    const save = async (fields: Record<string, unknown>) => {
      const put = await owner.put(path, { models: [{ ...argon, ...fields }] });
      expect(put.status).toBe(200);
      return ((await put.json()) as ModelsResponse).models[0]!;
    };
    expect(await save({ audio: false })).toMatchObject({ ...argon, audio: true });
    expect(await save({ audio: true, baseUrl: "https://custom.invalid" })).not.toHaveProperty(
      "audio",
    );
    const raw = await t.deps.projectConfigService.readRaw(projectId);
    expect((raw.models as object[])[0]).not.toHaveProperty("audio");
    expect(await save({ baseUrl: null, clientType: "openai-chat" })).not.toHaveProperty("audio");
    expect(await save({})).toMatchObject({ ...argon, audio: true });
  });
});
