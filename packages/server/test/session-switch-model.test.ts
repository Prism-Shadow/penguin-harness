/**
 * POST /api/sessions/:id/switch-model — the server half of an in-session model switch (core does
 * the compaction and the rotation; a fake Session stands in for it here, shaped like the real
 * one: an ordinary manual compaction pair, the getters moving once the new context is open, then
 * the switch's main-session `session_update` as the stream's last record — the handoff after
 * it when no summary could be had; the new context's file opens with the next message).
 *
 * What this file pins is the HTTP contract on `SessionSwitchModelRequest` — the 400 for half a
 * pair, each 409 code, 202 for a streamed switch and 200 for a Session that never ran — and the
 * bookkeeping the contract implies: the index row and the runtime entry move to the new model
 * (so `GET /` and the compaction threshold follow it, and a client re-reading the Session on the
 * switch's `session_update` already finds it) — by summary or, when the compaction gets no
 * summary, by Trace handoff — stay put when the switch is stopped or the target's context cannot
 * be opened, and usage is attributed to the model that served each request — the switch's own
 * compaction request to the previous model, the next Task to the new one. Until the next file
 * opens, the opener's records and the switch's Trace handoff are held for history reads.
 *
 * A Session that is not in memory is loaded the ordinary way first, through the real loader and
 * core: one whose model was removed from the Project config hands its history over by Trace path
 * (202); one that left no Trace answers a target it cannot use with the target's own 409 whether
 * its model is still configured or not, and is rebuilt on a good target (200); a load the switch
 * did not move is not kept — the next Task meets the ordinary load's refusal. While a runtime
 * loaded for the switch alone is still on the model it cannot reach, no Task is started or queued
 * on it.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  abortEvent,
  assistantText,
  compactionBegin,
  compactionEnd,
  ModelSwitchRefusedError,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionUpdate,
  tokenUsage,
  toolListReady,
  userText,
} from "@prismshadow/penguin-core";
import { buildModelSwitchMessage, parseModelSwitchMessage } from "@prismshadow/amsp/markers";
import type { AmspRecord, ErrorCode, StopReason, TokenCounts } from "@prismshadow/penguin-core";
import type {
  ModelRefDto,
  ServerEvent,
  SessionContextResponse,
  SessionResponse,
  TaskCreateResponse,
} from "../src/api/types.js";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { ORG_CONFIG_DEFAULTS } from "@prismshadow/penguin-library-organization/files";
import { OrgStore } from "@prismshadow/penguin-library-organization/store";
import type { RuntimeSession, SessionLoader } from "../src/runtime/session-manager.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { compactionThresholdFor } from "@prismshadow/penguin-library-trace/context-breakdown";
import { apiClient, createTestApp, provisionUser, waitFor, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const SID = "session-2026-09-16-10-00-00-aabb0007";
const PROJECT = "switcher-default_project";
const A: ModelRefDto = { provider: "custom", modelId: "m-alpha" };
const B: ModelRefDto = { provider: "custom", modelId: "m-beta" };
/** Not in the Project config: core refuses it, and the manager answers with the refusal's code. */
const UNKNOWN: ModelRefDto = { provider: "custom", modelId: "m-nowhere" };
/** Configured without a key on a base URL: its client cannot be built. */
const KEYLESS: ModelRefDto = { provider: "custom", modelId: "m-keyless" };
const WINDOW_A = 1_000_000;
const WINDOW_B = 200_000;

function counts(total: number): TokenCounts {
  return { cache_read: 0, cache_write: 0, output: 0, total };
}

/** How the fake's `switchModel` behaves once core would have validated the target. */
type SwitchBehaviour =
  /** Core threw before its first event: a typed refusal, or — a failure — anything else. */
  | { kind: "throw"; error: Error }
  /** A Session that never ran: re-assembled on the target, nothing streamed. */
  | { kind: "inline" }
  /**
   * A loaded Session with nothing to compact, still settling the bootstrap of the context it
   * leaves: no event until the signal fires, then the stopped bootstrap is shown.
   */
  | { kind: "held" }
  /**
   * The compaction pair streams; `status` is how it ends. `completed`: the next context opens on
   * the target — with the summary, or, when `degraded` gives the end its error pair (no summary
   * could be had), with the Trace handoff right after its meta. `aborted` (a stop) and `fatal`
   * (the target's context could not be opened; the end says why): no switch, the model kept.
   * `gate` parks the compaction until it settles (or the signal fires).
   */
  | {
      kind: "stream";
      status: StopReason;
      degraded?: { errorCode: ErrorCode; errorMessage: string };
      gate?: Promise<void>;
    };

/** What the fake's opener reports when the target's context cannot be opened. */
const OPEN_FAILURE = "Invalid Agent State config: system_config.yaml is empty";

interface SwitchFake extends RuntimeSession {
  provider: string;
  modelId: string;
  /** The signals `switchModel` was handed, so a test can see the abort reach it. */
  signals: AbortSignal[];
  /** Whether a `switchModel` call has run to its end. */
  ended: boolean;
}

function gatePromise() {
  let resolve = () => {};
  const promise = new Promise<void>((release) => {
    resolve = release;
  });
  return { promise, resolve };
}

/** Settles when `signal` fires. */
const aborted = (signal: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });

/**
 * A fake Session shaped like core's for a switch: the compaction request's token_usage rides
 * between a plain manual pair, and the getters move only once the new context is open — after
 * the completed `compaction_end` and before the switch's `session_update` is yielded, exactly
 * as core adopts the opened context before it records the switch — so the manager follows the
 * runtime in the real order. A context that could not be opened is never adopted:
 * the `fatal` end is the stream's last record, and the getters stay where they were.
 */
function switchFake(model: ModelRefDto, behaviour: SwitchBehaviour): SwitchFake {
  const fake: SwitchFake = {
    sessionId: SID,
    provider: model.provider,
    modelId: model.modelId,
    signals: [],
    ended: false,
    toolPermission: () => "rw",
    generateTitle: async () => ({ title: null, usage: null }),
    compactability: () => "ok" as const,
    steer: () => false,
    skipReconnectWait: () => false,
    async *run(): AsyncGenerator<AmspRecord> {
      yield requestBegin();
      yield assistantText("answered");
      yield requestEnd("completed");
      yield tokenUsage(counts(50), counts(50));
    },
    async *compact(): AsyncGenerator<AmspRecord> {},
    async *switchModel(opts): AsyncGenerator<AmspRecord, StopReason> {
      fake.signals.push(opts.signal);
      if (behaviour.kind === "throw") throw behaviour.error;
      if (behaviour.kind === "inline") {
        fake.provider = opts.provider;
        fake.modelId = opts.modelId;
        return "completed";
      }
      if (behaviour.kind === "held") {
        await aborted(opts.signal);
        yield abortEvent("user_abort");
        fake.ended = true;
        return "aborted";
      }
      yield compactionBegin({ reason: "manual", mode: "summarize", context: 4000, turns: 3 });
      // The compaction request itself, on the model being left.
      yield tokenUsage(counts(4000), counts(4000));
      if (behaviour.gate) await Promise.race([behaviour.gate, aborted(opts.signal)]);
      const status: StopReason = opts.signal.aborted ? "aborted" : behaviour.status;
      if (status === "completed") {
        yield compactionEnd({
          reason: "manual",
          mode: "summarize",
          status,
          ...(behaviour.degraded ? { attempt: 1, ...behaviour.degraded } : {}),
        });
        // The new context opens on the target, in memory: the getters follow it from here. Its
        // opener's toolset record comes first, then the switch's record — main-session, no
        // origin; its file, and its session_meta, wait for the next message.
        fake.provider = opts.provider;
        fake.modelId = opts.modelId;
        yield toolListReady([]);
        yield sessionUpdate({ provider: opts.provider, model_id: opts.modelId });
        // No summary: the handoff names this Session's file instead.
        if (behaviour.degraded) {
          yield userText(
            buildModelSwitchMessage({
              sessionId: SID,
              tracePath: "/tmp/traces/a.jsonl",
              ...prev(model),
            }),
          );
        }
        return "completed";
      }
      yield compactionEnd({
        reason: "manual",
        mode: "summarize",
        status,
        ...(status === "fatal" ? { attempt: 1, errorMessage: OPEN_FAILURE } : {}),
      });
      return status;
    },
  };
  return fake;
}

/** The handoff's previous-model fields for `model`. */
const prev = (model: ModelRefDto) => ({ prevProvider: model.provider, prevModelId: model.modelId });

describe("POST /switch-model", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;

  const row = (): SessionRow => t.deps.sessionsRepo.findById(SID)!;
  const url = `/api/sessions/${SID}/switch-model`;

  /** Inserts the Session's row on model A and adopts `fake` as its runtime. */
  const adopt = (fake: RuntimeSession): void => {
    const inserted: SessionRow = {
      sessionId: SID,
      projectId: PROJECT,
      agentId: "default_agent",
      provider: A.provider,
      modelId: A.modelId,
      workspace: "/tmp/w",
      approvalMode: "allow-all",
      title: null,
      createdAt: "2026-09-16T10:00:00.000Z",
      lastActiveAt: "2026-09-16T10:00:00.000Z",
    };
    t.deps.sessionsRepo.insert(inserted);
    t.deps.manager.adopt(inserted, fake);
  };

  /** The Session channel's traffic, split into messages and server events, as an SSE client sees it. */
  const listen = () => {
    const messages: AmspRecord[] = [];
    const events: ServerEvent[] = [];
    /** The row's model as it stood when each compaction_end was published. */
    const rowAtEnd: ModelRefDto[] = [];
    /** The row's model as it stood when each session_update was published. */
    const rowAtUpdate: ModelRefDto[] = [];
    /** How many bootstrap records the manager held for GET /messages as each message was published. */
    const heldAt: Array<[string | undefined, number]> = [];
    t.deps.channels.get(SID).subscribe((evt) => {
      if (evt.event === "server_event") {
        events.push(JSON.parse(evt.data) as ServerEvent);
        return;
      }
      const msg = JSON.parse(evt.data) as AmspRecord;
      messages.push(msg);
      heldAt.push([
        msg.type === "session_meta" ? "session_meta" : (msg.payload as { type?: string }).type,
        t.deps.manager.pendingBootstrap(SID).length,
      ]);
      const r = row();
      if ((msg.payload as { type?: string }).type === "session_update") {
        rowAtUpdate.push({ provider: r.provider, modelId: r.modelId });
      }
      if ((msg.payload as { type?: string }).type === "compaction_end") {
        rowAtEnd.push({ provider: r.provider, modelId: r.modelId });
      }
    });
    return {
      messages,
      events,
      rowAtEnd,
      rowAtUpdate,
      heldAt,
      /** Each message's kind: its payload type, or `session_meta`. */
      kinds: () =>
        messages.map((m) =>
          m.type === "session_meta" ? "session_meta" : (m.payload as { type?: string }).type,
        ),
      states: () => events.flatMap((e) => (e.type === "task_state" ? [e.state] : [])),
    };
  };

  const usageModels = (): string[] =>
    (
      t.deps.db.prepare("SELECT model_id FROM usage_records ORDER BY id").all() as {
        model_id: string;
      }[]
    ).map((r) => r.model_id);

  const errorCode = async (res: Response): Promise<string> =>
    ((await res.json()) as { error: { code: string } }).error.code;

  beforeEach(async () => {
    t = await createTestApp();
    const { cookie } = await provisionUser(t.app, "switcher");
    api = apiClient(t.app, cookie);
    // Two configured models with different windows (the compaction threshold must follow the
    // switch); the third one a test names is deliberately absent.
    const put = await api.put(`/api/projects/${PROJECT}/models`, {
      defaultModel: A,
      models: [
        {
          ...A,
          apiKey: "sk-alpha",
          baseUrl: "https://alpha.example/v1",
          clientType: "openai",
          contextWindow: WINDOW_A,
        },
        {
          ...B,
          apiKey: "sk-beta",
          baseUrl: "https://beta.example/v1",
          clientType: "openai",
          contextWindow: WINDOW_B,
        },
      ],
    });
    expect(put.status).toBe(200);
  });
  afterEach(async () => {
    await t.cleanup();
  });

  it("400 for half a pair or a non-string half — nothing is inferred", async () => {
    adopt(switchFake(A, { kind: "inline" }));
    for (const body of [
      { provider: "custom" },
      { modelId: "m-beta" },
      { provider: 1, modelId: "m-beta" },
      { provider: "", modelId: "m-beta" },
      { ...B, whenIdle: "yes" },
      { ...B, mode: "bogus" },
      { ...B, mode: 42 },
    ]) {
      const res = await api.post(url, body);
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("bad_request");
    }
    expect(row().modelId).toBe(A.modelId);
  });

  it("200 no-op: switching to the model the Session already runs on succeeds cleanly without calling core", async () => {
    const fake = switchFake(A, { kind: "inline" });
    adopt(fake);
    const res = await api.post(url, A);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ session: { sessionId: SID, ...A } });
    expect(fake.signals).toHaveLength(0); // core was never asked
  });

  it.each(["context_exceeds_target", "unsupported_preserve"] as const)(
    "409 %s: synchronous preserve refusal leaves the Session row untouched",
    async (reason) => {
      adopt(
        switchFake(A, {
          kind: "throw",
          error: new ModelSwitchRefusedError(reason, `refused with ${reason}`),
        }),
      );
      const res = await api.post(url, { ...B, mode: "preserve" });
      expect(res.status).toBe(409);
      expect(await errorCode(res)).toBe(reason);
      expect(t.deps.manager.statusOf(SID)).toBe("idle");
      expect(row()).toMatchObject(A);
    },
  );

  it("200 preserve: commits session_update inline, updates the row, and never enters compacting", async () => {
    const fake = switchFake(A, { kind: "inline" });
    fake.switchModel = async function* (opts) {
      fake.provider = opts.provider;
      fake.modelId = opts.modelId;
      yield sessionUpdate({ provider: opts.provider, model_id: opts.modelId });
      return "completed";
    };
    adopt(fake);
    const feed = listen();
    const res = await api.post(url, { ...B, mode: "preserve" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ session: { sessionId: SID, ...B } });
    expect(feed.states()).not.toContain("compacting");
    expect(feed.kinds()).toEqual(["session_update"]);
    expect(row()).toMatchObject(B);
  });

  it("whenIdle + mode preserve: deferred context_exceeds_target aborts without compacting, emits modelSwitchFailure on task_state, and keeps the active model", async () => {
    const gate = gatePromise();
    const fake = switchFake(A, {
      kind: "throw",
      error: new ModelSwitchRefusedError(
        "context_exceeds_target",
        "Current context exceeds target budget",
      ),
    });
    let receivedMode: string | undefined;
    const origSwitch = fake.switchModel!;
    fake.switchModel = async function* (opts) {
      receivedMode = opts.mode;
      return yield* origSwitch.call(fake, opts);
    };
    fake.run = async function* () {
      await gate.promise;
      yield assistantText("active run reply");
    };
    adopt(fake);

    const sseFailures: Array<unknown> = [];
    const unsub = t.deps.channels.get(SID).subscribe((evt) => {
      if (evt.event !== "server_event") return;
      const parsed = JSON.parse(evt.data) as {
        type?: string;
        modelSwitchFailure?: unknown;
      };
      if (parsed.type === "task_state" && parsed.modelSwitchFailure !== undefined) {
        sseFailures.push(parsed.modelSwitchFailure);
      }
    });

    try {
      await submit("active task");
      const queued = await api.post(url, { ...B, whenIdle: true, mode: "preserve" });
      expect(queued.status).toBe(202);
      expect(await queued.json()).toMatchObject({ sessionId: SID, queued: true });
      gate.resolve();
      await expect.poll(async () => (await getInfo()).modelSwitchFailure).toBeDefined();

      expect(receivedMode).toBe("preserve");
      expect(row()).toMatchObject(A);
      const failure = (await getInfo()).modelSwitchFailure;
      expect(failure).toEqual({
        ...B,
        id: expect.any(String),
        code: "context_exceeds_target",
      });
      expect(sseFailures).toContainEqual(failure);
    } finally {
      unsub();
    }
  });

  it("409 model_not_configured: core finds no such entry in the Project config on disk", async () => {
    adopt(
      switchFake(A, {
        kind: "throw",
        error: new ModelSwitchRefusedError(
          "model_not_configured",
          "Model is not in the Project config: custom/m-nowhere.",
        ),
      }),
    );
    const res = await api.post(url, UNKNOWN);
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("model_not_configured");
    expect(t.deps.manager.statusOf(SID)).toBe("idle");
    expect(row().modelId).toBe(A.modelId);
  });

  it("409 model_unavailable: core cannot construct the target (no credential), or the runtime has no switch at all", async () => {
    adopt(
      switchFake(A, {
        kind: "throw",
        error: new ModelSwitchRefusedError(
          "model_unavailable",
          "Missing credentials for provider custom (api_key).",
        ),
      }),
    );
    const res = await api.post(url, B);
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("model_unavailable");
    // The loader's wording is replaced by the remedy the Web App can act on.
    expect(body.error.message).toContain("no API key");
    expect(t.deps.manager.statusOf(SID)).toBe("idle");
    expect(row().modelId).toBe(A.modelId);

    // A runtime with no `switchModel` at all (core's "not available for this Session") reads
    // the same way: the target exists, it just cannot be switched to here.
    const noSwitch = switchFake(A, { kind: "inline" });
    delete (noSwitch as Partial<SwitchFake>).switchModel;
    t.deps.manager.adopt(row(), noSwitch);
    const bare = await api.post(url, B);
    expect(bare.status).toBe(409);
    expect(await errorCode(bare)).toBe("model_unavailable");
    expect(row().modelId).toBe(A.modelId);
  });

  it("anything else core throws before its first event is a failure, not a refusal: 500, and the row stays", async () => {
    // An Agent State that no longer parses, a bootstrap that broke — mapped to a 409 they would
    // tell the user to configure the model, which is not what happened.
    const errors: string[] = [];
    const original = console.error;
    console.error = (line: string) => void errors.push(String(line));
    try {
      adopt(
        switchFake(A, {
          kind: "throw",
          error: new Error("system_config.yaml: unexpected token at line 3"),
        }),
      );
      const res = await api.post(url, B);
      expect(res.status).toBe(500);
      expect(await errorCode(res)).toBe("internal");
    } finally {
      console.error = original;
    }
    expect(errors.some((l) => l.includes("system_config.yaml: unexpected token"))).toBe(true);
    expect(t.deps.manager.statusOf(SID)).toBe("idle");
    expect(row().modelId).toBe(A.modelId);
  });

  it("the idle gate: 409 task_in_progress while a Task runs, 409 compacting while a switch is in flight, and a Task is refused during the switch", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fake = switchFake(A, { kind: "stream", status: "completed", gate });
    // A run that parks too, on the same gate.
    fake.run = async function* (): AsyncGenerator<AmspRecord> {
      await gate;
      yield assistantText("done");
    };
    adopt(fake);

    await api.post(`/api/sessions/${SID}/tasks`, { input: [{ type: "text", text: "busy" }] });
    await waitFor(() => t.deps.manager.statusOf(SID) === "running");
    const whileRunning = await api.post(url, B);
    expect(whileRunning.status).toBe(409);
    expect(await errorCode(whileRunning)).toBe("task_in_progress");
    release();
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");

    let releaseSwitch = () => {};
    const switchGate = new Promise<void>((resolve) => {
      releaseSwitch = resolve;
    });
    const switching = switchFake(A, { kind: "stream", status: "completed", gate: switchGate });
    t.deps.manager.adopt(row(), switching);
    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => t.deps.manager.statusOf(SID) === "compacting");
    const whileSwitching = await api.post(url, B);
    expect(whileSwitching.status).toBe(409);
    expect(await errorCode(whileSwitching)).toBe("compacting");
    const task = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [{ type: "text", text: "wait" }],
    });
    expect(task.status).toBe(409);
    expect(await errorCode(task)).toBe("compacting");
    releaseSwitch();
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
    expect(row().modelId).toBe(B.modelId);
  });

  const optIn = (ref: ModelRefDto) => api.post(url, { ...ref, whenIdle: true });
  const getInfo = async () =>
    ((await (await api.get(`/api/sessions/${SID}`)).json()) as SessionResponse).session;
  const submit = (text: string) =>
    api.post(`/api/sessions/${SID}/tasks`, { input: [{ type: "text", text }], queueIfBusy: true });

  it("hands off at the choice's position among queued tasks and exposes the latest confirmed target", async () => {
    const gate = gatePromise();
    const handoff = gatePromise();
    const fake = switchFake(A, { kind: "stream", status: "completed", gate: handoff.promise });
    const models: string[] = [];
    fake.run = async function* (_input, opts) {
      models.push(fake.modelId);
      if (models.length === 1) await gate.promise;
      expect(opts.signal.aborted).toBe(false);
      yield assistantText("finished");
    };
    adopt(fake);
    await submit("current");
    await submit("before the selection");
    expect((await optIn(UNKNOWN)).status).toBe(202);
    await submit("after the selection");
    expect((await optIn(B)).status).toBe(202);
    expect(await getInfo()).toMatchObject({ sessionId: SID, modelId: A.modelId, pendingModel: B });
    expect(fake.signals).toHaveLength(0);
    gate.resolve();
    await waitFor(() => t.deps.manager.statusOf(SID) === "compacting");
    expect(models).toEqual([A.modelId, A.modelId]);
    expect((await getInfo()).pendingModel).toEqual(B);
    handoff.resolve();
    await waitFor(() => models.length === 3 && t.deps.manager.statusOf(SID) === "idle");
    expect(models).toEqual([A.modelId, A.modelId, B.modelId]);
    expect(fake.signals).toHaveLength(1);
    expect((await getInfo()).pendingModel).toBeUndefined();
    expect(row().modelId).toBe(B.modelId);
  });

  it("rejects an unavailable target without overwriting a valid choice, and lets a user cancel before the handoff", async () => {
    const gate = gatePromise();
    const fake = switchFake(A, { kind: "inline" });
    fake.run = async function* () {
      await gate.promise;
      yield assistantText("done");
    };
    fake.validateSwitchTarget = async (ref) => {
      if (ref.modelId === UNKNOWN.modelId)
        throw new ModelSwitchRefusedError("model_not_configured", "absent");
    };
    adopt(fake);
    await submit("current");
    await optIn(B);
    const refusal = await optIn(UNKNOWN);
    expect(refusal.status).toBe(409);
    expect((await getInfo()).pendingModel).toEqual(B);
    expect((await optIn(A)).status).toBe(200);
    expect((await getInfo()).pendingModel).toBeUndefined();
    gate.resolve();
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
    expect(fake.signals).toHaveLength(0);
  });

  it("applies a selection even if the task finishes during target validation", async () => {
    const gate = gatePromise();
    const validating = gatePromise();
    const valid = gatePromise();
    const fake = switchFake(A, { kind: "inline" });
    fake.run = async function* () {
      await gate.promise;
      yield assistantText("done");
    };
    fake.validateSwitchTarget = async () => {
      validating.resolve();
      await valid.promise;
    };
    adopt(fake);
    await submit("current");
    const answer = optIn(B);
    await validating.promise;
    gate.resolve();
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
    valid.resolve();
    expect((await answer).status).toBe(202);
    await waitFor(() => row().modelId === B.modelId);
    expect((await getInfo()).pendingModel).toBeUndefined();
  });

  it("does not interrupt an issued handoff when a new choice is made in the meantime", async () => {
    const gate = gatePromise();
    const fake = switchFake(A, { kind: "stream", status: "completed", gate: gate.promise });
    adopt(fake);
    await optIn(B);
    expect((await optIn(A)).status).toBe(202);
    expect((await getInfo()).pendingModel).toEqual(A);
    expect(fake.signals).toHaveLength(1);
    expect(fake.signals[0]?.aborted).toBe(false);
    gate.resolve();
    await waitFor(() => fake.signals.length === 2 && t.deps.manager.statusOf(SID) === "idle");
    expect(row().modelId).toBe(A.modelId);
    expect((await getInfo()).pendingModel).toBeUndefined();
  });

  it("202: streams a plain manual compaction and then the switch's session_update; the row and the entry move to the target as that record is published, and GET / plus the compaction threshold follow", async () => {
    const fake = switchFake(A, { kind: "stream", status: "completed" });
    adopt(fake);
    const agentMax = (await t.deps.agentConfigService.getConfig(PROJECT, "default_agent")).config
      .compaction?.maxContextLength;
    const thresholdBefore = (
      (await (await api.get(`/api/sessions/${SID}/context`)).json()) as SessionContextResponse
    ).compactionThreshold;
    expect(thresholdBefore).toBe(compactionThresholdFor(agentMax, WINDOW_A));
    const feed = listen();

    const res = await api.post(url, B);
    expect(res.status).toBe(202);
    expect((await res.json()) as TaskCreateResponse).toEqual({ sessionId: SID });
    await waitFor(() => feed.states().includes("idle"));

    expect(feed.states()).toEqual(["compacting", "idle"]);
    expect(feed.kinds()).toEqual([
      "compaction_begin",
      "token_usage",
      "compaction_end",
      "tool_list_ready",
      "session_update",
    ]);
    // The opener's record is held for history reads until the next message opens the file.
    expect(feed.heldAt.slice(-2)).toEqual([
      ["tool_list_ready", 1],
      ["session_update", 1],
    ]);
    // Nothing on the pair names a model.
    expect(feed.messages[2]!.payload).toEqual({
      type: "compaction_end",
      reason: "manual",
      mode: "summarize",
      status: "completed",
    });
    // The new model is on the switch's record, a main-session record (no origin).
    const update = feed.messages[4]!;
    expect(update.origin).toBeUndefined();
    expect(update.payload).toEqual({
      type: "session_update",
      provider: B.provider,
      model_id: B.modelId,
    });
    // A client refetching the Session on that very record reads the new model: the row had
    // already moved when the record was published (and not yet when the end was).
    expect(feed.rowAtEnd).toEqual([A]);
    expect(feed.rowAtUpdate).toEqual([B]);
    expect(row()).toMatchObject(B);
    const info = ((await (await api.get(`/api/sessions/${SID}`)).json()) as SessionResponse)
      .session;
    expect(info).toMatchObject(B);
    const thresholdAfter = (
      (await (await api.get(`/api/sessions/${SID}/context`)).json()) as SessionContextResponse
    ).compactionThreshold;
    expect(thresholdAfter).toBe(compactionThresholdFor(agentMax, WINDOW_B));
    expect(thresholdAfter).not.toBe(thresholdBefore);
  });

  it("usage: the switch's compaction request bills to the previous model, the next Task to the new one", async () => {
    adopt(switchFake(A, { kind: "stream", status: "completed" }));
    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
    expect(usageModels()).toEqual([A.modelId]);

    const task = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [{ type: "text", text: "on the new model" }],
    });
    expect(task.status).toBe(202);
    await waitFor(() => usageModels().length === 2);
    expect(usageModels()).toEqual([A.modelId, B.modelId]);
  });

  it("reports a deferred refusal once per attempt, without exposing provider details", async () => {
    const gate = gatePromise();
    const fake = switchFake(A, { kind: "throw", error: new Error("private provider diagnostic") });
    fake.run = async function* () {
      await gate.promise;
      yield assistantText("complete");
    };
    adopt(fake);
    await submit("active task");
    expect((await optIn(B)).status).toBe(202);
    expect((await getInfo()).modelSwitchFailure).toBeUndefined();
    gate.resolve();
    await expect.poll(async () => (await getInfo()).modelSwitchFailure).toBeDefined();
    const failure = (await getInfo()).modelSwitchFailure;
    expect(failure).toEqual({ ...B, id: expect.any(String) });
    expect((await getInfo()).modelSwitchFailure).toEqual(failure);
    expect(await getInfo()).toMatchObject(A);
    const outsider = await provisionUser(t.app, "outside_switch");
    const denied = await apiClient(t.app, outsider.cookie).get(`/api/sessions/${SID}`);
    expect(denied.status).toBe(404);
    expect(await denied.text()).not.toContain(failure!.id);
    expect((await optIn(A)).status).toBe(200);
    expect((await getInfo()).modelSwitchFailure).toBeUndefined();
  });

  it("a compaction that gets no summary still switches, by Trace handoff: its end is completed with the error pair, the handoff follows the record, the row moves, and the compaction request bills to the previous model", async () => {
    adopt(
      switchFake(A, {
        kind: "stream",
        status: "completed",
        degraded: { errorCode: "rejected", errorMessage: "prompt is too long" },
      }),
    );
    const feed = listen();
    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => feed.states().includes("idle"));
    expect(feed.messages[2]!.payload).toMatchObject({
      type: "compaction_end",
      status: "completed",
      error_code: "rejected",
      error_message: "prompt is too long",
    });
    expect(feed.kinds()).toEqual([
      "compaction_begin",
      "token_usage",
      "compaction_end",
      "tool_list_ready",
      "session_update",
      "text",
    ]);
    const handoff = parseModelSwitchMessage(
      (feed.messages.at(-1)!.payload as { text: string }).text,
    );
    expect(handoff).toMatchObject({ sessionId: SID, ...prev(A) });
    expect(feed.rowAtUpdate).toEqual([B]);
    expect(row()).toMatchObject(B);

    await api.post(`/api/sessions/${SID}/tasks`, { input: [{ type: "text", text: "on B" }] });
    await waitFor(() => usageModels().length === 2);
    expect(usageModels()).toEqual([A.modelId, B.modelId]);
  });

  it("a switch that hands over by Trace path tells the listeners once, and holds its handoff for history reads beside the opener's record until the next file opens", async () => {
    adopt(
      switchFake(A, {
        kind: "stream",
        status: "completed",
        degraded: { errorCode: "rejected", errorMessage: "prompt is too long" },
      }),
    );
    const heard: Array<{ model: ModelRefDto; row: ModelRefDto }> = [];
    t.deps.manager.onModelChanged((_sessionId, model) => {
      const r = row();
      heard.push({ model, row: { provider: r.provider, modelId: r.modelId } });
    });
    const feed = listen();

    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => feed.states().includes("idle"));

    expect(feed.kinds()).toEqual([
      "compaction_begin",
      "token_usage",
      "compaction_end",
      "tool_list_ready",
      "session_update",
      "text",
    ]);
    // A client refetching the Session on that record reads the new model.
    expect(feed.rowAtEnd).toEqual([A]);
    expect(feed.rowAtUpdate).toEqual([B]);
    expect(row()).toMatchObject(B);
    expect(heard).toEqual([{ model: B, row: B }]);
    // No file opened: the opener's record and the handoff stay held for history reads.
    expect(feed.heldAt.slice(-3)).toEqual([
      ["tool_list_ready", 1],
      ["session_update", 1],
      ["text", 2],
    ]);
    const held = t.deps.manager.pendingBootstrap(SID);
    expect(parseModelSwitchMessage((held.at(-1)!.payload as { text: string }).text)).toMatchObject({
      sessionId: SID,
      ...prev(A),
    });

    // The next Task bills to the target.
    await api.post(`/api/sessions/${SID}/tasks`, { input: [{ type: "text", text: "on B" }] });
    await waitFor(() => usageModels().length === 2);
    expect(usageModels()).toEqual([A.modelId, B.modelId]);
  });

  it("a switch whose target context cannot be opened ends `fatal`: its end says why, no meta follows, the row stays on the previous model, nobody is told, and the next Task bills to it", async () => {
    const fake = switchFake(A, { kind: "stream", status: "fatal" });
    adopt(fake);
    const heard: ModelRefDto[] = [];
    t.deps.manager.onModelChanged((_sessionId, model) => void heard.push(model));
    const feed = listen();
    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => feed.states().includes("idle"));

    expect(feed.states()).toEqual(["compacting", "idle"]);
    expect(feed.kinds()).toEqual(["compaction_begin", "token_usage", "compaction_end"]);
    expect(feed.messages[2]!.payload).toMatchObject({
      type: "compaction_end",
      status: "fatal",
      error_message: OPEN_FAILURE,
    });
    expect(feed.rowAtUpdate).toEqual([]);
    expect((await getInfo()).modelSwitchFailure).toEqual({ ...B, id: expect.any(String) });
    expect(row()).toMatchObject(A);
    expect(fake.modelId).toBe(A.modelId);
    expect(heard).toEqual([]);
    // The one record a person has to look at: the context could not be replaced.
    expect(t.deps.errorsRepo.recent(PROJECT).map((r) => [r.code, r.kind])).toEqual([
      ["compaction_failed", "unexpected"],
    ]);

    // Idle, and still the Session's: the next Task runs, and bills to the model it was on.
    const task = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [{ type: "text", text: "still on A" }],
    });
    expect(task.status).toBe(202);
    await waitFor(() => usageModels().length === 2);
    expect(usageModels()).toEqual([A.modelId, A.modelId]);
  });

  it("an aborted switch (POST /abort mid-compaction) ends `aborted` and leaves the row on the previous model", async () => {
    const fake = switchFake(A, {
      kind: "stream",
      status: "completed",
      gate: new Promise(() => {}),
    });
    adopt(fake);
    const feed = listen();
    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => t.deps.manager.statusOf(SID) === "compacting" && fake.signals.length === 1);

    expect((await api.post(`/api/sessions/${SID}/abort`, {})).status).toBe(202);
    await waitFor(() => feed.states().includes("idle"));
    expect((await getInfo()).modelSwitchFailure).toBeUndefined();
    expect(fake.signals[0]!.aborted).toBe(true);
    const last = feed.messages[feed.messages.length - 1]!;
    expect((last.payload as { status: string }).status).toBe("aborted");
    expect(feed.rowAtUpdate).toEqual([]);
    expect(row()).toMatchObject(A);
    expect(fake.modelId).toBe(A.modelId);
  });

  it("before its first event the switch is already the Session's run: POST /abort stops it, and nothing was announced until there was something to stream", async () => {
    const fake = switchFake(A, { kind: "held" });
    adopt(fake);
    const feed = listen();
    const pending = api.post(url, B);
    await waitFor(() => fake.signals.length === 1);
    // Core has not answered yet: the request is open, and no state has flipped.
    expect(t.deps.manager.statusOf(SID)).toBe("idle");
    expect(feed.events).toEqual([]);

    expect((await api.post(`/api/sessions/${SID}/abort`, {})).status).toBe(202);
    expect((await pending).status).toBe(202);
    await waitFor(() => feed.states().includes("idle"));
    expect(feed.states()).toEqual(["compacting", "idle"]);
    expect(feed.kinds()).toEqual(["abort"]);
    expect(row()).toMatchObject(A);
  });

  it("a deletion that lands before the switch's first event stops it and waits for it to end", async () => {
    const fake = switchFake(A, { kind: "held" });
    adopt(fake);
    const pending = api.post(url, B);
    await waitFor(() => fake.signals.length === 1);

    const deleted = await api.delete(`/api/sessions/${SID}`);
    expect(deleted.status).toBe(204);
    // The run was over before the Session's files went: nothing of it can write afterwards.
    expect(fake.signals[0]!.aborted).toBe(true);
    expect(fake.ended).toBe(true);
    await pending;
    expect(t.deps.sessionsRepo.findById(SID)).toBeNull();
  });

  it("the switch's session_update on the stream is the main session's own: it registers no child and records no error", async () => {
    adopt(switchFake(A, { kind: "stream", status: "completed" }));
    const feed = listen();
    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => feed.states().includes("idle"));

    // The record reached subscribers as the switch's last record, without an origin…
    const update = feed.messages.at(-1)!;
    expect((update.payload as { type?: string }).type).toBe("session_update");
    expect(update.origin).toBeUndefined();
    // …and the drive read it as the main session's own record: no child row, no
    // session_created event, nothing on record.
    expect(t.deps.sessionsRepo.listByProject(PROJECT).map((r) => r.sessionId)).toEqual([SID]);
    expect(feed.events.filter((e) => e.type === "session_created")).toEqual([]);
    expect(t.deps.errorsRepo.recent(PROJECT).map((r) => r.code)).toEqual([]);
  });

  it("200: a Session that never ran switches inside the request — no events, the fresh DTO carries the new model, the row too", async () => {
    adopt(switchFake(A, { kind: "inline" }));
    const feed = listen();
    const res = await api.post(url, B);
    expect(res.status).toBe(200);
    const { session } = (await res.json()) as SessionResponse;
    expect(session).toMatchObject({ sessionId: SID, ...B });
    expect(row()).toMatchObject(B);
    expect(t.deps.manager.statusOf(SID)).toBe("idle");
    // Nothing streamed: no compaction pair, no status flip.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(feed.messages).toEqual([]);
    expect(feed.events).toEqual([]);
    expect(usageModels()).toEqual([]);
  });

  it("tells its listeners when a Session's model moves — once per switch that completes, the row already on it — and a listener that throws stops nothing", async () => {
    adopt(switchFake(A, { kind: "stream", status: "completed" }));
    const heard: Array<{ sessionId: string; model: ModelRefDto; row: ModelRefDto }> = [];
    t.deps.manager.onModelChanged(() => {
      throw new Error("a listener of another module broke");
    });
    const off = t.deps.manager.onModelChanged((sessionId, model) => {
      const r = row();
      heard.push({ sessionId, model, row: { provider: r.provider, modelId: r.modelId } });
    });

    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
    expect(heard).toEqual([{ sessionId: SID, model: B, row: B }]);
    expect(row()).toMatchObject(B);
    expect(t.deps.errorsRepo.recent(PROJECT).map((r) => r.code)).toEqual([
      "session_model_listener_failed",
    ]);

    // Unsubscribed: the next switch is not heard.
    off();
    expect((await api.post(url, A)).status).toBe(202);
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
    expect(row()).toMatchObject(A);
    expect(heard).toHaveLength(1);
  });

  it("a switch completed inside the request is heard too", async () => {
    const heard: ModelRefDto[] = [];
    t.deps.manager.onModelChanged((_sessionId, model) => void heard.push(model));
    adopt(switchFake(A, { kind: "inline" }));
    expect((await api.post(url, B)).status).toBe(200);
    expect(heard).toEqual([B]);
  });

  it("company mode: a switch on an employee's current desk reaches its chart entry — through the app's own wiring, not a call made for it", async () => {
    // The organization as its files describe it: a CEO and one report, whose desk is this Session.
    const store = new OrgStore(t.deps.config.root);
    const dir = store.dir(PROJECT, "acme");
    await store.createLayout(dir);
    await store.writeConfig(dir, {
      ...ORG_CONFIG_DEFAULTS,
      name: "Acme",
      mission: "Ship the site",
      timezone: "UTC",
      createdBy: "switcher",
    });
    await store.writeChart(dir, {
      employees: [
        { agentId: "acme_ceo", title: "CEO", reportsTo: null, workspace: "." },
        { agentId: "default_agent", title: "Developer", reportsTo: "acme_ceo", workspace: "." },
      ],
    });
    await store.writeDesks(dir, {
      default_agent: {
        sessionId: SID,
        workspace: path.join(dir, "workspace"),
        openedAt: "2026-09-16T10:00:00.000Z",
        previous: [],
      },
    });
    t.deps.orgCacheRepo.syncDeskSessions(PROJECT, "acme", [
      { sessionId: SID, agentId: "default_agent", current: true },
    ]);
    const chartFile = path.join(dir, "org_chart.yaml");
    expect(fs.readFileSync(chartFile, "utf8")).not.toContain(B.modelId);
    adopt(switchFake(A, { kind: "stream", status: "completed" }));

    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
    // The chart write is the organization's own step, behind the switch.
    await waitFor(() => fs.readFileSync(chartFile, "utf8").includes(B.modelId));

    const employees = new Map(
      (await t.deps.orgService.chart(PROJECT, "acme")).employees.map((e) => [e.agentId, e]),
    );
    expect(employees.get("default_agent")!.model).toEqual(B);
    expect(employees.get("acme_ceo")).not.toHaveProperty("model");
    expect(t.deps.errorsRepo.recent(PROJECT).map((r) => r.code)).toEqual([]);
  });

  it("a stopped switch tells nobody", async () => {
    const heard: ModelRefDto[] = [];
    t.deps.manager.onModelChanged((_sessionId, model) => void heard.push(model));
    adopt(switchFake(A, { kind: "stream", status: "aborted" }));
    expect((await api.post(url, B)).status).toBe(202);
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
    expect(row()).toMatchObject(A);
    expect(heard).toEqual([]);
  });

  describe("a Session not in memory, loaded for the switch by the real loader", () => {
    /** Indexes the Session's row on A without a runtime, its Workspace an existing directory. */
    const index = (): void => {
      t.deps.sessionsRepo.insert({
        sessionId: SID,
        projectId: PROJECT,
        agentId: "default_agent",
        provider: A.provider,
        modelId: A.modelId,
        workspace: t.root,
        approvalMode: "allow-all",
        title: null,
        createdAt: "2026-09-16T10:00:00.000Z",
        lastActiveAt: "2026-09-16T10:00:00.000Z",
      });
    };
    /** A Trace on A with one completed turn, as a process before a restart left it. */
    const traceOnA = (): Promise<string> =>
      writeTraceFile(t.root, PROJECT, "default_agent", "2026-09-16", SID, 1, [
        sessionMeta({
          session_id: SID,
          provider: A.provider,
          model_id: A.modelId,
          model_context_window: WINDOW_A,
          system_prompt: "sp",
          agent_state: "/tmp/a",
          workspace: t.root,
          source: "user",
        }),
        userText("q1"),
        requestBegin(),
        assistantText("a1"),
        requestEnd("completed"),
        tokenUsage(counts(42), counts(42)),
      ]);
    /** Configures B, a keyless KEYLESS (its client cannot be built), and A only when `withA`. */
    const configure = async (withA: boolean): Promise<void> => {
      const row = (model: ModelRefDto, apiKey?: string) => ({
        ...model,
        ...(apiKey ? { apiKey } : {}),
        baseUrl: "https://models.example/v1",
        clientType: "openai",
        contextWindow: WINDOW_B,
      });
      const put = await api.put(`/api/projects/${PROJECT}/models`, {
        defaultModel: B,
        models: [...(withA ? [row(A, "sk-alpha")] : []), row(B, "sk-beta"), row(KEYLESS)],
      });
      expect(put.status).toBe(200);
    };
    /** Removes A from the Project config. */
    const removeA = (): Promise<void> => configure(false);

    it("a model removed from the config recovers losslessly under default mode (200) without compacting", async () => {
      await traceOnA();
      index();
      await removeA();
      const feed = listen();

      const res = await api.post(url, B);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ session: { sessionId: SID, ...B } });
      expect(feed.states()).not.toContain("compacting");
      expect(feed.kinds()).toContain("session_update");
      expect(row()).toMatchObject(B);
      expect(usageModels()).toEqual([]);
    });

    it("a model removed from the config hands over by Trace path under explicit mode compact (202)", async () => {
      const file = await traceOnA();
      index();
      await removeA();
      const feed = listen();

      expect((await api.post(url, { ...B, mode: "compact" })).status).toBe(202);
      await waitFor(() => feed.states().includes("idle"));

      expect(feed.kinds()).toContain("compaction_begin");
      expect(feed.kinds().slice(-2)).toEqual(["session_update", "text"]);
      const handoff = parseModelSwitchMessage(
        (feed.messages.at(-1)!.payload as { text: string }).text,
      );
      expect(handoff).toEqual({
        sessionId: SID,
        tracePath: file,
        workspace: t.root,
        ...prev(A),
      });
      expect(row()).toMatchObject(B);
      expect(usageModels()).toEqual([]);
    });

    it("a load the switch did not move is not kept: refused for its target, the next Task meets the ordinary load's 409", async () => {
      await traceOnA();
      index();
      await removeA();

      const refused = await api.post(url, UNKNOWN);
      expect(refused.status).toBe(409);
      expect(await errorCode(refused)).toBe("model_not_configured");
      // Same-model switch to the removed model A itself must ALSO refuse with 409 and never cache
      // the unmoved stand-in entry.
      const sameRemoved = await api.post(url, A);
      expect(sameRemoved.status).toBe(409);
      expect(await errorCode(sameRemoved)).toBe("model_not_configured");
      const task = await api.post(`/api/sessions/${SID}/tasks`, {
        input: [{ type: "text", text: "still on A?" }],
      });
      expect(task.status).toBe(409);
      expect(await errorCode(task)).toBe("session_unrecoverable");
      expect(row()).toMatchObject(A);
    });

    it.each([
      {
        model: "on a model still configured",
        withA: true,
        target: UNKNOWN,
        code: "model_not_configured",
      },
      {
        model: "on a model still configured",
        withA: true,
        target: KEYLESS,
        code: "model_unavailable",
      },
      { model: "on a model now gone", withA: false, target: UNKNOWN, code: "model_not_configured" },
      { model: "on a model now gone", withA: false, target: KEYLESS, code: "model_unavailable" },
    ])(
      "a Session that left no Trace, $model, answers a target it cannot use with 409 $code",
      async ({ withA, target, code }) => {
        index();
        await configure(withA);

        const res = await api.post(url, target);
        expect(res.status).toBe(409);
        expect(await errorCode(res)).toBe(code);
        expect(row()).toMatchObject(A);
      },
    );

    it.each([false, true])(
      "a Session that left no Trace retains its id on the target after its original model is removed (whenIdle=%s)",
      async (whenIdle) => {
        index();
        await removeA();

        const res = await api.post(url, { ...B, whenIdle });
        expect(res.status).toBe(200);
        const { session } = (await res.json()) as SessionResponse;
        expect(session).toMatchObject({ sessionId: SID, ...B });
        expect(row()).toMatchObject(B);
      },
    );
  });
});

describe("POST /switch-model on a Session the ordinary load refuses", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  /** What each load was asked for: `{}` the ordinary load, `{ switchTo }` the switch's own. */
  const loads: Array<{ switchTo?: ModelRefDto }> = [];
  let release: () => void = () => {};

  beforeEach(async () => {
    loads.length = 0;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The ordinary load refuses the Session (its model is gone); the switch's own load hands
    // back a runtime still on that model, whose switch waits and is then stopped.
    const loader: SessionLoader = {
      async load(_row, opts) {
        loads.push(opts ?? {});
        if (!opts?.switchTo) {
          throw new HttpError(409, "session_unrecoverable", "The Session's model is gone.");
        }
        return switchFake(A, { kind: "stream", status: "aborted", gate });
      },
    };
    t = await createTestApp({ loader });
    const { cookie } = await provisionUser(t.app, "stranded");
    api = apiClient(t.app, cookie);
    t.deps.sessionsRepo.insert({
      sessionId: SID,
      projectId: "stranded-default_project",
      agentId: "default_agent",
      provider: A.provider,
      modelId: A.modelId,
      workspace: "/tmp/w",
      approvalMode: "allow-all",
      title: null,
      createdAt: "2026-09-16T10:00:00.000Z",
      lastActiveAt: "2026-09-16T10:00:00.000Z",
    });
  });
  afterEach(async () => {
    release();
    await t.cleanup();
  });

  it("no Task runs on the runtime loaded for the switch: neither started nor queued while it switches, each answered with the ordinary load's 409, and nothing is kept once the switch stops", async () => {
    const errorCode = async (res: Response): Promise<string> =>
      ((await res.json()) as { error: { code: string } }).error.code;
    expect((await api.post(`/api/sessions/${SID}/switch-model`, B)).status).toBe(202);
    expect(loads).toEqual([{}, { switchTo: B }]);
    await waitFor(() => t.deps.manager.statusOf(SID) === "compacting");

    const queued = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [{ type: "text", text: "and then this" }],
      queueIfBusy: true,
    });
    expect(queued.status).toBe(409);
    expect(await errorCode(queued)).toBe("session_unrecoverable");

    release();
    await waitFor(() => t.deps.manager.statusOf(SID) !== "compacting");
    const after = await api.post(`/api/sessions/${SID}/tasks`, {
      input: [{ type: "text", text: "now" }],
    });
    expect(after.status).toBe(409);
    expect(await errorCode(after)).toBe("session_unrecoverable");
    // That answer came from a fresh ordinary load: the switch's runtime was not kept.
    expect(loads).toEqual([{}, { switchTo: B }, {}]);
  });
});
