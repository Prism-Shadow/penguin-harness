/**
 * A model's audio input annotation (PRFC-0041) through PUT/GET.
 *
 * - Only `true` is persisted and read back; false or omission clears it (absent means no audio
 *   input, so existing configs keep the behaviour they had).
 * - A preset model takes it too: an older Project never had it seeded.
 * - A non-boolean value is a 400.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ModelsResponse, ProjectCreateResponse } from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("models audio input annotation", () => {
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

  it("audio=true persists and reads back; false or omitted = no audio input", async () => {
    const put = await owner.put(`/api/projects/${projectId}/models`, {
      models: [
        { provider: "custom", modelId: "hearing-model", audio: true },
        { provider: "custom", modelId: "deaf-model", audio: false },
        { provider: "custom", modelId: "plain-model" },
        { provider: "openai", modelId: "gpt-6.3-astra", audio: true },
      ],
    });
    expect(put.status).toBe(200);
    const body = (await put.json()) as ModelsResponse;
    const byId = (id: string) => body.models.find((m) => m.modelId === id)!;
    expect(byId("hearing-model").audio).toBe(true);
    expect(byId("gpt-6.3-astra").audio).toBe(true);
    expect("audio" in byId("deaf-model")).toBe(false);
    expect("audio" in byId("plain-model")).toBe(false);

    const get = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    expect(get.models.find((m) => m.modelId === "hearing-model")!.audio).toBe(true);

    // Whole-table replace without the field clears it.
    const put2 = await owner.put(`/api/projects/${projectId}/models`, {
      models: [{ provider: "custom", modelId: "hearing-model" }],
    });
    expect("audio" in ((await put2.json()) as ModelsResponse).models[0]!).toBe(false);
  });

  it("rejects a non-boolean audio with 400", async () => {
    const put = await owner.put(`/api/projects/${projectId}/models`, {
      models: [{ provider: "custom", modelId: "hearing-model", audio: "yes" }],
    });
    expect(put.status).toBe(400);
  });
});
