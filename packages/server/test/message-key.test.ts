/**
 * A message is taken once, however often it comes. A connection can end after the server took a
 * message and before its answer is out, and the page then sends it again under the same key.
 *
 * - Given a message that was taken, when it comes again under its key, it starts nothing and gets
 *   the first one's answer: as a Task or as steering, to the same Session or to another, and with
 *   a file whose upload went with the first one.
 * - Given one that comes again while the first is still being taken in, both get one answer.
 * - Given a message that was refused, its key is free: the next one under it is taken.
 * - Given another person's message under the same key, or one under another key or none, it is a
 *   message of its own.
 * - Given a message to a subagent that comes again under its key, it goes to it once.
 * - Given a Session asked for again for the same first message, it is the one made the first time;
 *   for another message, on another model, or once that one is deleted, it is a new one.
 * - Given a page that asks after a message, it hears what the message was answered with, waiting
 *   for one that is still being taken in; for one that never came, only how far back the server
 *   knows.
 * - Given more messages than are kept, the oldest key goes, and the server says that it cannot
 *   speak for that time.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionManager } from "@prismshadow/penguin-library-platform/session-manager";
import { SentMessages } from "../src/services/sent-messages.js";
import { sessionRow, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const input = [{ type: "text", text: "alpha once" }];

describe("a message sent under a key", () => {
  let t: TestApp;
  let member: ReturnType<typeof apiClient>;
  let other: ReturnType<typeof apiClient>;
  let sessionId: string;
  /** The Session of each message that reached a run. */
  let took: string[];
  let start: { mockImplementationOnce: (fn: SessionManager["startTask"]) => unknown };

  beforeAll(async () => {
    t = await createTestApp();
    member = apiClient(t.app, (await provisionUser(t.app, "key_member")).cookie);
    other = apiClient(t.app, (await provisionUser(t.app, "key_other")).cookie);
    for (const [who, projectId] of [
      [member, "key_member-p"],
      [other, "key_other-p"],
    ] as const) {
      expect((await who.post("/api/projects", { projectId, name: "Keys" })).status).toBe(201);
    }
  });
  afterAll(async () => {
    await t.cleanup();
  });
  beforeEach(() => {
    took = [];
    start = vi.spyOn(t.deps.manager, "startTask").mockImplementation(async (id) => {
      took.push(id);
      return { sessionId: id, queued: false };
    });
    vi.spyOn(t.deps.manager, "steer").mockImplementation((id) => void took.push(id));
    sessionId = session("key_member-p");
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const session = (projectId: string) => {
    const id = uniqueSessionId();
    t.deps.sessionsRepo.insert(sessionRow(id, { projectId }));
    return id;
  };
  const task = async (messageKey?: string, id = sessionId, by = member, more: object = {}) => {
    const res = await by.post(`/api/sessions/${id}/tasks`, {
      input,
      ...(messageKey === undefined ? {} : { messageKey }),
      ...more,
    });
    return { status: res.status, body: (await res.json()) as { sessionId?: string } };
  };
  const steer = async (messageKey: string) =>
    (await member.post(`/api/sessions/${sessionId}/steer`, { text: "alpha once", messageKey }))
      .status;
  const askAfter = async (key: string) => {
    const res = await member.get(`/api/sessions/${sessionId}/sent/${key}`);
    expect(res.status).toBe(200);
    return (await res.json()) as { taken?: object; keptMs: number };
  };

  it("is taken once, as a Task or as steering and in whichever Session", async () => {
    const first = await task("k1");
    expect(first).toEqual({ status: 202, body: { sessionId, queued: false } });
    expect(await task("k1", sessionId, member, { queueIfBusy: true })).toEqual(first);
    expect(await task("k1", session("key_member-p"))).toEqual(first);
    expect(await steer("k1")).toBe(202);
    expect(took).toEqual([sessionId]);

    expect(await steer("k2")).toBe(202);
    expect((await task("k2")).body).toEqual({ sessionId, steered: true });
    expect(took).toEqual([sessionId, sessionId]);
  });

  it("is taken once with a file whose upload went with the first one", async () => {
    const q = new URLSearchParams({ kind: "file", name: "a.txt", type: "text/plain" });
    const staged = await member.upload(`/api/me/uploads?${q}`, Uint8Array.from([1, 2, 3]));
    const { uploadId } = (await staged.json()) as { uploadId: string };
    const file = { input: [...input, { type: "file", fileName: "a.txt", uploadId }] };
    const first = await task("k3", sessionId, member, file);
    expect(first.status).toBe(202);
    expect(await task("k3", sessionId, member, file)).toEqual(first);
    // Under another key it would ask for the upload again, which is gone.
    expect((await task("k3-new", sessionId, member, file)).status).toBe(400);
    expect(took).toEqual([sessionId]);
  });

  it("is taken once while the first is still being taken in, which a page waits for", async () => {
    let take = () => {};
    const held = new Promise<void>((resolve) => (take = resolve));
    start.mockImplementationOnce(async (id) => {
      took.push(id);
      await held;
      return { sessionId: id, queued: true };
    });
    const first = task("k4");
    await vi.waitFor(() => expect(took).toEqual([sessionId]));
    const again = task("k4");
    const asked = askAfter("k4");
    take();
    expect(await again).toEqual(await first);
    expect((await asked).taken).toEqual({ sessionId, queued: true });
    expect(took).toEqual([sessionId]);
  });

  it("can be sent again once it was refused, also by one that waited for the first", async () => {
    start.mockImplementationOnce(async () => {
      throw new Error("not now");
    });
    const answers = await Promise.all([task("k5"), task("k5")]);
    expect(answers.map(({ status }) => status).sort()).toEqual([202, 500]);
    expect(took).toEqual([sessionId]);
  });

  it("is its own beside another person's, another key's and one without", async () => {
    await task("k6");
    const theirs = session("key_other-p");
    expect((await task("k6", theirs, other)).body.sessionId).toBe(theirs);
    await task("k7");
    await task();
    await task();
    expect(took).toEqual([sessionId, theirs, sessionId, sessionId, sessionId]);
    for (const key of ["", "a b", "x".repeat(129), 7 as unknown as string]) {
      expect((await task(key)).status).toBe(400);
    }
  });

  it("goes to a subagent once", async () => {
    const reached = vi.spyOn(t.deps.manager, "sendToSubagent").mockResolvedValue("started");
    const path = `/api/sessions/${sessionId}/subagents/child-1/message`;
    for (const messageKey of ["k8", "k8", "k9"]) {
      const res = await member.post(path, { text: "alpha once", messageKey });
      expect(await res.json()).toEqual({ outcome: "started" });
    }
    expect(reached).toHaveBeenCalledTimes(2);
  });

  it("begins one Session, however often that is asked for", async () => {
    const defaultModel = { provider: "anthropic", modelId: "claude-sonnet-4-6" };
    const models = { defaultModel, models: [defaultModel] };
    expect((await member.put("/api/projects/key_member-p/models", models)).status).toBe(200);
    const make = async (messageKey?: string, more: object = {}) => {
      const body = { ...(messageKey === undefined ? {} : { messageKey }), ...more };
      const res = await member.post(
        "/api/projects/key_member-p/agents/default_agent/sessions",
        body,
      );
      expect(res.status).toBe(201);
      return ((await res.json()) as { session: { sessionId: string } }).session.sessionId;
    };
    const [first, again] = await Promise.all([make("k10"), make("k10")]);
    expect(again).toBe(first);
    const others = [
      await make("k11"),
      await make("k10", { approvalMode: "always-ask" }),
      await make(),
      await make(),
    ];
    expect(new Set([first, ...others]).size).toBe(5);
    expect((await member.delete(`/api/sessions/${first}`)).status).toBeLessThan(300);
    expect(await make("k10")).not.toBe(first);
  });

  it("is only answered for as far back as the server knows", async () => {
    const { taken, keptMs } = await askAfter("never");
    expect(taken).toBeUndefined();
    expect(keptMs).toBeGreaterThanOrEqual(0);
    expect((await other.get(`/api/sessions/${sessionId}/sent/never`)).status).toBe(404);
  });
});

it("forgets the oldest key first, and says since when it knows all", async () => {
  let now = 1_000;
  const sent = new SentMessages<{ sessionId: string }>(() => now, 2);
  const take = async () => ({ sessionId: `s-${now}` });
  for (now of [2_000, 3_000]) await sent.once("ada", `k-${now}`, take);
  expect(sent.keptMs()).toBe(2_000);
  now = 4_000;
  await sent.once("ada", "k-4000", take);
  expect(await sent.answerTo("ada", "k-2000")).toBeNull();
  expect(await sent.answerTo("ada", "k-3000")).toEqual({ sessionId: "s-3000" });
  expect(sent.keptMs()).toBe(2_000);
});
