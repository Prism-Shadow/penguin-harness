/**
 * Audio clips sent as steering, over a real Session and a model that hears no audio.
 *
 * - Given a clip with text, it is saved to the scratchpad and named in the message, as in an
 *   ordinary one: neither the model nor the conversation gets its bytes.
 * - Given a clip alone, it reaches the run, and none is left waiting.
 * - Given a clip and then a text in the same run, both reach it, in order and once, and neither
 *   comes back to the composer.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { scratchpadDir } from "@prismshadow/penguin-core";
import type { MessagesResponse, SessionCreateResponse } from "../src/api/types.js";
import { apiClient, createTestApp, loginAdmin, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM, userTexts } from "./live-session.js";
import type { MockLLM } from "./live-session.js";

const PROJECT = "default_project";
const BYTES = Buffer.from("RIFF-WAVE-BYTES");
const CLIP = `data:audio/wav;base64,${BYTES.toString("base64")}`;
const SAVED = /\[attached file: \S*(upload-[0-9a-f]{8}\.wav)\]/;

describe("audio clips sent as steering", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let mock: MockLLM;
  let sid: string;
  let userId: string;
  /** Lets the model's first answer end. */
  let goOn: () => void;

  beforeEach(async () => {
    const held = new Promise<void>((resolve) => (goOn = resolve));
    mock = await startMockLLM(
      (n) => `reply ${n}`,
      (n) => (n === 1 ? held : undefined),
    );
    t = await createTestApp({ titles: { maybeGenerate: () => {} } });
    const admin = await loginAdmin(t.app);
    userId = admin.user.userId;
    api = apiClient(t.app, admin.cookie);
    const model = { provider: "custom", modelId: MOCK_MODEL_ID };
    const models = await api.put(`/api/projects/${PROJECT}/models`, {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: mock.url, contextWindow: 200_000 }],
    });
    expect(models.status, await models.text()).toBe(200);
    const created = await api.post(`/api/projects/${PROJECT}/agents/default_agent/sessions`, {});
    sid = ((await created.json()) as SessionCreateResponse).session.sessionId;
    const input = [{ type: "text", text: "the first question" }];
    expect((await api.post(`/api/sessions/${sid}/tasks`, { input })).status).toBe(202);
    await waitFor(() => mock.requests.length === 1, 15_000);
  });
  afterEach(async () => {
    goOn();
    await t.deps.manager.shutdown();
    await t.cleanup();
    await mock.close();
  });

  const steer = async (body: { text?: string; audio?: string[] }) => {
    const res = await api.post(`/api/sessions/${sid}/steer`, body);
    expect(res.status, await res.clone().text()).toBe(202);
  };
  /** Ends the run, and has the user messages of the conversation behind the first question. */
  const steered = async () => {
    goOn();
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle", 15_000);
    const res = await api.get(`/api/sessions/${sid}/messages`);
    const { messages } = (await res.json()) as MessagesResponse;
    expect(JSON.stringify(messages)).not.toContain(BYTES.toString("base64"));
    expect(JSON.stringify(mock.requests)).not.toContain(BYTES.toString("base64"));
    return userTexts(messages)
      .slice(1)
      .map(({ text }) => text);
  };
  const expectSaved = async (text: string) => {
    const file = path.join(scratchpadDir(t.root, PROJECT, "default_agent"), sid);
    expect(await readFile(path.join(file, SAVED.exec(text)![1]!))).toEqual(BYTES);
  };
  const waiting = () => [
    ...t.deps.manager.pendingSteeringOf(sid),
    ...t.deps.manager.returnedSteeringOf(sid, userId),
  ];

  it("a clip with text is saved and named, as in an ordinary message", async () => {
    await steer({ text: "listen to this", audio: [CLIP] });
    const [text, ...more] = await steered();
    expect(text).toMatch(/^\[user_steering\]\nlisten to this\n\n\[attached file: /);
    expect(more).toEqual([]);
    await expectSaved(text!);
    expect(JSON.stringify(mock.requests[1])).toMatch(SAVED);
    expect(waiting()).toEqual([]);
  });

  it("a clip alone reaches the run", async () => {
    await steer({ audio: [CLIP] });
    const [text, ...more] = await steered();
    expect(text).toMatch(/^\[user_steering\]\n\[attached file: \S+\]\n\[\/user_steering\]$/);
    expect(more).toEqual([]);
    await expectSaved(text!);
    expect(mock.requests).toHaveLength(2);
    expect(waiting()).toEqual([]);
  });

  it("a clip and then a text both reach the run, once and in order", async () => {
    await steer({ audio: [CLIP] });
    await steer({ text: "and then this" });
    const texts = await steered();
    // What comes back is offered to the composer, to be sent again.
    expect(waiting()).toEqual([]);
    expect(texts).toEqual([
      expect.stringMatching(SAVED),
      "[user_steering]\nand then this\n[/user_steering]",
    ]);
  });
});
