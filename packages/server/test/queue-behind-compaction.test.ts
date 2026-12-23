/**
 * Messages sent while a Session's context is being compacted: they wait in the follow-up queue
 * and start by themselves, in the order they were sent, however the compaction ends.
 *
 * - Given `/compact` under way, when it completes, fails or is stopped by the person, then the
 *   first message starts as an ordinary Task and the next one after it.
 * - Given an in-session model switch under way, when it ends, then the message goes to the model
 *   the Session is on by then: the new one, or the old one where the switch did not happen.
 * - A message still waiting can be taken back, and then never starts.
 * - A message that reaches the server just as the compaction ends waits behind the ones sent
 *   before it, also when the Agent's settings changed during the compaction and the next idle
 *   access would build a new runtime.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  sessionUpdate,
} from "@prismshadow/penguin-core";
import type { AmspRecord, StopReason } from "@prismshadow/penguin-core";
import type { RuntimeSession } from "@prismshadow/penguin-library-platform/session-manager";
import type { TaskCreateResponse } from "../src/api/types.js";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, provisionUser, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "compactqueuer-default_project";
const OLD = { provider: "custom", modelId: "m-old" };
const NEW = { provider: "custom", modelId: "m-new" };

describe("messages sent while the context is being compacted", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let SID: string;
  /** What each Task was given, and the model it ran on. */
  let runs: Array<{ texts: string[]; model: string }>;
  /** Ends the compaction under way; an abort ends it too, as `aborted`. */
  let endCompaction: ((status: StopReason) => void) | null;
  /** What a message's hook waits for before it answers. */
  let hookGate: Promise<void>;
  let hookAsked: boolean;

  beforeAll(async () => {
    t = await createTestApp();
    api = apiClient(t.app, (await provisionUser(t.app, "compactqueuer")).cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });

  beforeEach(() => {
    SID = uniqueSessionId();
    runs = [];
    endCompaction = null;
    hookGate = Promise.resolve();
    hookAsked = false;
    async function* compaction(signal: AbortSignal): AsyncGenerator<AmspRecord, StopReason> {
      const ended = new Promise<StopReason>((resolve) => {
        endCompaction = resolve;
        signal.addEventListener("abort", () => resolve("aborted"), { once: true });
      });
      yield compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 });
      const status = await ended;
      yield compactionEnd({ reason: "manual", mode: "summarize", status });
      return status;
    }
    const session: RuntimeSession & { provider: string; modelId: string } = {
      ...fakeSession(SID, {
        async *run(input: AmspRecord[]) {
          runs.push({
            texts: input.map((m) => (m.payload as { text?: string }).text ?? ""),
            model: session.modelId,
          });
          yield assistantText("done");
        },
        async *compact(opts: { signal: AbortSignal }) {
          yield* compaction(opts.signal);
        },
        async *switchModel(opts) {
          const status = await (yield* compaction(opts.signal));
          if (status !== "completed") return status;
          session.provider = opts.provider;
          session.modelId = opts.modelId;
          yield sessionUpdate({ provider: opts.provider, model_id: opts.modelId });
          return status;
        },
        runUserPromptHook: async (name: string) => {
          hookAsked = true;
          await hookGate;
          return { context: `${name} is on` };
        },
      }),
      ...OLD,
    };
    adoptSession(t.deps, session, { projectId: PROJECT, ...OLD });
  });

  const send = (text: string, extra: Record<string, unknown> = {}) =>
    api.post(`/api/sessions/${SID}/tasks`, {
      input: [{ type: "text", text }],
      queueIfBusy: true,
      ...extra,
    });
  const queued = async (res: Response) => ((await res.json()) as TaskCreateResponse).queued;
  const compacting = () =>
    waitFor(() => t.deps.manager.statusOf(SID) === "compacting" && endCompaction !== null);
  const waiting = () => t.deps.manager.pendingFollowUpsOf(SID).map((m) => m.text);
  const sentFirst = () => runs.map((run) => run.texts[0]);
  /** Every run is over and nothing waits any more. */
  const settled = (count: number) =>
    waitFor(() => runs.length === count && t.deps.manager.statusOf(SID) === "idle");

  it.each([
    ["completes", () => endCompaction?.("completed")],
    ["fails", () => endCompaction?.("fatal")],
    ["is stopped by the person", () => void api.post(`/api/sessions/${SID}/abort`, {})],
  ])("start in the order they were sent once /compact %s", async (_how, end) => {
    expect((await api.post(`/api/sessions/${SID}/compact`, {})).status).toBe(202);
    await compacting();

    expect(await queued(await send("first"))).toBe(true);
    expect(await queued(await send("second"))).toBe(true);
    expect(waiting()).toEqual(["first", "second"]);
    expect(runs).toEqual([]);

    end();
    await settled(2);
    expect(sentFirst()).toEqual(["first", "second"]);
    expect(waiting()).toEqual([]);
  });

  it.each([
    ["the new model once the switch is made", "completed", NEW.modelId],
    ["the old model when the switch fails", "fatal", OLD.modelId],
    ["the old model when the switch is stopped", "aborted", OLD.modelId],
  ] as const)("go to %s", async (_where, status, model) => {
    expect((await api.post(`/api/sessions/${SID}/switch-model`, NEW)).status).toBe(202);
    await compacting();
    expect(await queued(await send("carry on"))).toBe(true);

    endCompaction?.(status);
    await settled(1);
    expect(runs).toEqual([{ texts: ["carry on"], model }]);
  });

  it("can be taken back, and then never start", async () => {
    await api.post(`/api/sessions/${SID}/compact`, {});
    await compacting();
    await send("on second thought");
    await send("this one stays");

    const [first] = t.deps.manager.pendingFollowUpsOf(SID);
    const recalled = await api.delete(`/api/sessions/${SID}/follow-ups/${first!.id}`);
    expect(await recalled.json()).toMatchObject({ text: "on second thought" });

    endCompaction?.("completed");
    await settled(1);
    expect(sentFirst()).toEqual(["this one stays"]);
  });

  it.each([
    ["", () => {}],
    [
      ", and the Agent's settings changed meanwhile",
      () => t.deps.manager.invalidateAgentRuntimes(PROJECT, "default_agent"),
    ],
  ])(
    "keep their order when one arrives as the compaction ends%s",
    async (_and, duringCompaction) => {
      await api.post(`/api/sessions/${SID}/compact`, {});
      await compacting();
      await send("first");

      // The second message's hook is still at work when the compaction ends; the third, sent
      // from another tab, is already behind it.
      let answer = () => {};
      hookGate = new Promise((resolve) => (answer = resolve));
      const second = send("second", { promptHooks: ["plan"] });
      await waitFor(() => hookAsked);
      const third = send("third");
      duringCompaction();
      endCompaction?.("completed");
      await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
      answer();

      expect([(await second).status, (await third).status]).toEqual([202, 202]);
      await settled(3);
      expect(sentFirst()).toEqual(["first", "second", "third"]);
    },
  );
});
