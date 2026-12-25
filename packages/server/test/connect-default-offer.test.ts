/**
 * Connecting a provider through group settings.
 *
 * - A first DeepSeek bundle sets the chat model when unset, even with the tools plugin absent.
 * - A different current group needs confirmation, including when replacing a key by hand.
 * - Other groups still offer their first chat model. Missing rows, tool-only groups, the
 *   current group and edits without a key do not prompt.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  ModelRefDto,
  ModelsResponse,
  ProjectCreateResponse,
  ProviderConnectionResponse,
} from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const TOKENDANCE_FLASH: ModelRefDto = { provider: "tokendance", modelId: "deepseek-flash-latest" };
const TOKENDANCE_PRO: ModelRefDto = { provider: "tokendance", modelId: "deepseek-v4-pro-0813" };
const OPENROUTER_FIRST_CHAT: ModelRefDto = {
  provider: "openrouter",
  modelId: "anthropic/claude-fable-5.1",
};
/** A new Project's default model. */
const DEEPSEEK_FLASH: ModelRefDto = { provider: "deepseek", modelId: "deepseek-flash" };

describe("saving a group key offers its default model", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let projectId: string;
  let projects = 0;

  beforeAll(async () => {
    t = await createTestApp();
    owner = apiClient(t.app, (await provisionUser(t.app, "owner_o")).cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });
  // Every case runs against a new Project of its own, whose owner chose DeepSeek Flash Latest as
  // its default (a new Project starts with none).
  beforeEach(async () => {
    projects += 1;
    const res = await owner.post("/api/projects", { projectId: `owner_o-p${projects}` });
    projectId = ((await res.json()) as ProjectCreateResponse).project.projectId;
    expect(
      (await owner.put(`/api/projects/${projectId}/models/default`, DEEPSEEK_FLASH)).status,
    ).toBe(200);
  });

  const url = () => `/api/projects/${projectId}/models`;
  const models = async () => (await (await owner.get(url())).json()) as ModelsResponse;
  const saveKey = async (provider: string, apiKey = `sk-${provider}-0001`) => {
    const res = await owner.put(`${url()}/providers/${provider}`, { apiKey });
    expect(res.status).toBe(200);
    return (await res.json()) as ProviderConnectionResponse;
  };
  /** Rewrites the table without the rows `drop` names; the default goes if it was one of them. */
  const dropRows = async (drop: (m: ModelsResponse["models"][number]) => boolean) => {
    const kept = (await models()).models.filter((m) => !drop(m));
    const res = await owner.put(url(), {
      models: kept.map(({ provider, modelId }) => ({ provider, modelId })),
    });
    expect(res.status).toBe(200);
  };

  it("a TokenDance key saved by hand offers its DeepSeek Flash Latest, naming the current default, and moves nothing", async () => {
    expect((await models()).defaultModel).toEqual(DEEPSEEK_FLASH);

    const res = await saveKey("tokendance");

    expect(res.defaultOffer).toEqual({ model: TOKENDANCE_FLASH, current: DEEPSEEK_FLASH });
    expect(res.defaultModel).toEqual(DEEPSEEK_FLASH);
    expect((await models()).defaultModel).toEqual(DEEPSEEK_FLASH);
  });

  it("saving a new key by hand when the group already held a key still offers its model while the default is in another group", async () => {
    await saveKey("tokendance", "sk-first-0001");

    const res = await saveKey("tokendance", "sk-second-0002");

    expect(res.defaultOffer).toEqual({ model: TOKENDANCE_FLASH, current: DEEPSEEK_FLASH });
    expect((await models()).defaultModel).toEqual(DEEPSEEK_FLASH);
  });

  it("a group without connectDefault offers its first chat model in the table when a key is saved by hand", async () => {
    const res = await saveKey("openrouter");

    expect(res.defaultOffer).toEqual({ model: OPENROUTER_FIRST_CHAT, current: DEEPSEEK_FLASH });
    expect((await models()).defaultModel).toEqual(DEEPSEEK_FLASH);
  });

  it("a first key sets Flash without a tools plugin when the Project has no default", async () => {
    await dropRows((m) => m.provider === "deepseek");
    expect((await models()).defaultModel).toBeUndefined();

    const res = await saveKey("tokendance");

    expect(res.defaultOffer).toEqual({ model: TOKENDANCE_FLASH });
    expect(res.defaultModel).toEqual(TOKENDANCE_FLASH);
    const saved = await models();
    expect(saved.defaultModel).toEqual(TOKENDANCE_FLASH);
    expect(saved.toolModels ?? {}).toEqual({});
  });

  it("no offer when a group write does not set a key", async () => {
    await saveKey("tokendance", "sk-first-0001");

    const res = await owner.put(`${url()}/providers/tokendance`, {
      baseUrl: "https://proxy.example/v1",
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ProviderConnectionResponse;

    expect(body.defaultOffer).toBeUndefined();
  });

  it.each([
    {
      when: "the Project no longer holds the row",
      arrange: () =>
        dropRows((m) => m.provider === "tokendance" && m.modelId === TOKENDANCE_FLASH.modelId),
      provider: "tokendance",
    },
    {
      when: "the group holds only tool models",
      arrange: async () => {},
      provider: "jina",
    },
    {
      when: "the default already is a model of the group",
      arrange: () => owner.put(`${url()}/default`, TOKENDANCE_PRO),
      provider: "tokendance",
    },
  ])("no offer when $when", async ({ arrange, provider }) => {
    await arrange();
    const before = (await models()).defaultModel;

    const res = await saveKey(provider);

    expect(res.defaultOffer).toBeUndefined();
    expect((await models()).defaultModel).toEqual(before);
  });
});
