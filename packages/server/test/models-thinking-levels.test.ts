/**
 * A model row's thinking levels through PUT/GET.
 *
 * - The row's own `thinkingLevels` override is stored in ladder order and read back; omitting it,
 *   or naming fewer than two levels, stores nothing (absent = the derived levels).
 * - A value that is not a list of level names is a 400.
 * - Every row MMSP routes carries `thinking`: the derived levels, the levels the pickers list (the
 *   override kept to the derived ones) and what each generic level applies as.
 * - A custom Chat Completions row starts not sent (`withheld`, nothing listed); an override of two
 *   levels opts it in.
 */
import * as mmsp from "@prismshadow/mmsp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ModelsResponse, ProjectCreateResponse } from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("models thinking levels", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let projectId: string;

  beforeAll(async () => {
    t = await createTestApp();
    const a = await provisionUser(t.app, "owner_tl");
    owner = apiClient(t.app, a.cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });

  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    const created = (await (
      await owner.post("/api/projects", {
        projectId: `owner_tl-levels_${projects}`,
        name: "thinking project",
      })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
  });

  const putModels = async (models: unknown[]) =>
    owner.put(`/api/projects/${projectId}/models`, { models });
  const getRow = async (provider: string, modelId: string) => {
    const body = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    return body.models.find((m) => m.provider === provider && m.modelId === modelId)!;
  };

  it("stores an override in ladder order and reads it back; omitting it clears it", async () => {
    const put = await putModels([
      { provider: "deepseek", modelId: "deepseek-v4-pro", thinkingLevels: ["max", "none"] },
      // One level is no choice: nothing is stored.
      { provider: "custom", modelId: "one-level", thinkingLevels: ["high"] },
    ]);
    expect(put.status).toBe(200);
    expect((await getRow("deepseek", "deepseek-v4-pro")).thinkingLevels).toEqual(["none", "max"]);
    expect("thinkingLevels" in (await getRow("custom", "one-level"))).toBe(false);

    await putModels([{ provider: "deepseek", modelId: "deepseek-v4-pro" }]);
    expect("thinkingLevels" in (await getRow("deepseek", "deepseek-v4-pro"))).toBe(false);
  });

  it("rejects a value that is not a list of thinking levels with 400", async () => {
    expect(
      (await putModels([{ provider: "custom", modelId: "m", thinkingLevels: "high" }])).status,
    ).toBe(400);
    expect(
      (await putModels([{ provider: "custom", modelId: "m", thinkingLevels: ["high", "turbo"] }]))
        .status,
    ).toBe(400);
  });

  // Needs an MMSP with per-model levels. Drop the guard with the dependency bump that brings it.
  it.skipIf(!("thinkingInfo" in mmsp))(
    "reports what MMSP derives for a row, narrowed by its override",
    async () => {
      await putModels([
        { provider: "deepseek", modelId: "deepseek-v4-pro" },
        { provider: "deepseek", modelId: "deepseek-v4-flash", thinkingLevels: ["none", "max"] },
      ]);
      const plain = await getRow("deepseek", "deepseek-v4-pro");
      expect(plain.thinking?.levels).toEqual(plain.thinking?.derived);
      expect(plain.thinking?.derived.length).toBeGreaterThanOrEqual(2);
      // Every generic level applies as one the row lists.
      for (const applied of Object.values(plain.thinking!.appliesAs)) {
        expect(plain.thinking!.derived).toContain(applied);
      }
      const narrowed = await getRow("deepseek", "deepseek-v4-flash");
      expect(narrowed.thinking?.levels).toEqual(
        narrowed.thinking!.derived.filter((l) => l === "none" || l === "max"),
      );
    },
  );

  it.skipIf(!("thinkingInfo" in mmsp))(
    "lists DeepSeek's distinct levels and the level a collapsed one applies as",
    async () => {
      await putModels([{ provider: "deepseek", modelId: "deepseek-v4-pro" }]);
      const { thinking } = await getRow("deepseek", "deepseek-v4-pro");
      // DeepSeek sends the same effort for medium/high and for xhigh/high.
      expect(thinking?.derived).toEqual(["none", "low", "high", "max"]);
      expect(thinking?.appliesAs.medium).toBe("high");
      expect(thinking?.appliesAs.xhigh).toBe("high");
    },
  );

  it.skipIf(!("thinkingInfo" in mmsp))(
    "derives a custom model's levels from its id and protocol",
    async () => {
      await putModels([
        {
          provider: "custom",
          modelId: "my-model",
          clientType: "openai-responses",
          baseUrl: "https://llm.example.test/v1",
        },
        {
          provider: "custom",
          modelId: "my-chat-model",
          clientType: "openai-chat",
          baseUrl: "https://llm.example.test/v1",
        },
      ]);
      expect((await getRow("custom", "my-model")).thinking?.derived).toEqual([
        "none",
        "low",
        "medium",
        "high",
        "xhigh",
        "max",
      ]);
      // Chat Completions sends a level only once the row is opted in: a custom row starts not
      // sent, so its pickers list nothing.
      const chat = (await getRow("custom", "my-chat-model")).thinking;
      expect(chat?.levels).toEqual([]);
      expect(chat?.optIn).toBe("override");
      expect(chat?.withheld).toBe(true);
    },
  );

  // Needs an MMSP that can send a level on Chat Completions.
  const sendsOnChat =
    ((
      mmsp as unknown as {
        thinkingInfo?: (m: string, c: string) => { levels: string[] } | undefined;
      }
    ).thinkingInfo?.("my-chat-model", "openai-chat")?.levels.length ?? 0) >= 2;

  it.skipIf(!sendsOnChat)(
    "opts a custom Chat Completions row in when its override ticks two levels",
    async () => {
      const row = {
        provider: "custom",
        modelId: "my-chat-model",
        clientType: "openai-chat",
        baseUrl: "https://llm.example.test/v1",
      };
      await putModels([row]);
      const offered = (await getRow("custom", "my-chat-model")).thinking!.derived;
      await putModels([{ ...row, thinkingLevels: offered.slice(0, 2) }]);
      const chat = (await getRow("custom", "my-chat-model")).thinking;
      expect(chat?.withheld).toBeUndefined();
      expect(chat?.levels).toEqual(offered.slice(0, 2));
    },
  );
});
