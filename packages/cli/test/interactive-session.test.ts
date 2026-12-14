/**
 * UI-neutral interactive session lifecycle, bootstrap, approval gate, and abort coordination
 * (`src/interactive/bootstrap.ts`, `src/interactive/session.ts`, `src/interactive/approval.ts`).
 *
 * - Given a fresh bootstrap, no write request is made on the server and banner metadata names
 *   the default model and any readiness issue.
 * - Given `--resume` with no sessions for the agent, bootstrap returns `{ ok: false, reason: "no_session" }`.
 * - Given `--resume` without an id, bootstrap picks the agent's latest session and applies
 *   `--approve` and `--thinking` PATCHes.
 * - Given a first message whose Session creation succeeds but thinking-level pinning fails,
 *   the message is kept and retrying re-attempts ONLY the pin without creating a second Session.
 * - Given a first message refused with a 4xx by the server, the newly created Session is deleted
 *   and the message is kept; given a 5xx failure, the Session is kept and not deleted.
 * - Given a live Session, `postMessage` sends `steerIfBusy: true` by default and `queueIfBusy: true`
 *   when requested, updating expected-input state appropriately on steer, queue, and failure.
 * - Given an active run, `abortActiveTurn` sends `POST /abort` at most once per turn and returns
 *   false when idle or already aborted.
 * - Given `/compact` returning 409 or 202, `compact` distinguishes nothing-to-compact from a
 *   completed compaction and invokes `onCompactEnd` either way.
 * - Given `/thinking <level>` on a live Session whose PATCH fails, `applyThinkingCommand`
 *   returns `{ kind: "error" }` and keeps the Session's previous thinking level.
 * - Given `/clear` on a live Session, the old Session stays on the server, composer modes clear,
 *   `onReset` runs, and the resume hint respects custom command prefixes and raw project/agent flags.
 * - Given a pending tool-call approval in `ApprovalGate`, resolving or denying settles the
 *   promise once with synchronous before/after hooks, and subsequent calls are ignored.
 * - Given a `task_in_progress` API error vs any other error, `describeInteractiveError` flags
 *   only the former as an older server.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toolCall } from "@prismshadow/penguin-core";
import {
  ApiError,
  getMessages,
  resolveConnection,
  ServerClient,
} from "@prismshadow/penguin-server/cli";
import { StreamRenderer } from "../src/render.js";
import {
  abortSessionTurn,
  ApprovalGate,
  submitApprovalDecision,
} from "../src/interactive/approval.js";
import { bootstrapInteractiveSession, formatResumeCommand } from "../src/interactive/bootstrap.js";
import { describeInteractiveError, InteractiveSession } from "../src/interactive/session.js";
import type { InteractiveLaunchOptions } from "../src/interactive/types.js";
import { FakeServer } from "./fake-server.js";

const t = getMessages("en");

const baseOptions = (
  overrides: Partial<InteractiveLaunchOptions> = {},
): InteractiveLaunchOptions => ({
  approvalMode: "write-and-exec",
  verbose: false,
  ...overrides,
});

function createSink(): NodeJS.WritableStream & { text: () => string } {
  const chunks: string[] = [];
  return {
    write(chunk: string | Uint8Array): boolean {
      chunks.push(String(chunk));
      return true;
    },
    text: () => chunks.join(""),
  } as unknown as NodeJS.WritableStream & { text: () => string };
}

async function createSession(
  opts: Partial<InteractiveLaunchOptions> = {},
  callbacks: {
    onBusy?: () => void;
    onExpectInput?: (text: string | null) => void;
    onCompactEnd?: (elapsedMs: number) => void;
    onReset?: () => void;
  } = {},
): Promise<{ session: InteractiveSession; sink: ReturnType<typeof createSink> }> {
  const boot = await bootstrapInteractiveSession(baseOptions(opts), t);
  if (!boot.ok) throw new Error("expected bootstrap to succeed");
  const sink = createSink();
  let renderer = new StreamRenderer(sink, t);
  const session = new InteractiveSession(boot.bootstrap, t, {
    renderer: () => renderer,
    approvalPrompt: async () => "allow",
    out: sink,
    onBusy: callbacks.onBusy ?? (() => {}),
    ...(callbacks.onExpectInput ? { onExpectInput: callbacks.onExpectInput } : {}),
    ...(callbacks.onCompactEnd ? { onCompactEnd: callbacks.onCompactEnd } : {}),
    onReset: () => {
      renderer = new StreamRenderer(sink, t);
      callbacks.onReset?.();
    },
  });
  return { session, sink };
}

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});
afterEach(() => {
  vi.unstubAllGlobals();
  uninstall();
  vi.restoreAllMocks();
});

describe("bootstrapInteractiveSession", () => {
  it("prepares a fresh lazy session without writing to the server and surfaces readiness notices", async () => {
    server.defaultModel = null;
    const boot = await bootstrapInteractiveSession(baseOptions({ workspace: "/srv/ws" }), t);
    expect(boot.ok).toBe(true);
    if (!boot.ok) return;

    expect(boot.bootstrap.session).toBeNull();
    expect(boot.bootstrap.pending?.workspace).toContain("ws");
    expect(boot.bootstrap.banner.isNewConversation).toBe(true);
    expect(boot.bootstrap.banner.modelDisplay).toBe(t.chatNoDefaultModel());
    expect(boot.bootstrap.readinessNotice).toContain("penguin config model default");
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });

  it("returns no_session when --resume finds no existing sessions for the agent", async () => {
    const boot = await bootstrapInteractiveSession(baseOptions({ resume: true }), t);
    expect(boot).toEqual({ ok: false, reason: "no_session" });
  });

  it("resumes the latest agent session and applies --approve and --thinking overrides", async () => {
    const latest = server.addSession({ approvalMode: "allow-all", thinkingLevel: "low" });
    const boot = await bootstrapInteractiveSession(
      baseOptions({
        resume: true,
        approve: "read-only",
        approvalMode: "read-only",
        thinking: "high",
      }),
      t,
    );
    expect(boot.ok).toBe(true);
    if (!boot.ok) return;

    expect(boot.bootstrap.session?.sessionId).toBe(latest.sessionId);
    expect(boot.bootstrap.session?.approvalMode).toBe("read-only");
    expect(boot.bootstrap.session?.thinkingLevel).toBe("high");
    expect(latest.patches).toEqual([{ approvalMode: "read-only" }, { thinkingLevel: "high" }]);
  });
});

describe("InteractiveSession lifecycle and first-message retry", () => {
  it("keeps the created Session and retries ONLY the thinking pin when pinning fails on the first message", async () => {
    const realFetch = globalThis.fetch;
    let failNextPatch = true;
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
      if (failNextPatch && init?.method === "PATCH") {
        failNextPatch = false;
        return Promise.resolve(
          new Response(
            JSON.stringify({ error: { code: "temporary_error", message: "try again" } }),
            {
              status: 500,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      return realFetch(input, init);
    });

    const { session } = await createSession({ thinking: "high" });
    const neverClose = new Promise<void>(() => {});

    const first = await session.executeMessageTurn("first attempt", neverClose);
    expect(first.status).toBe("session_create_failed");
    expect(session.keptMessage).toBe("first attempt");
    expect(session.session).not.toBeNull();
    expect(server.sessions.size).toBe(1);

    const retryText = session.consumeKeptMessage();
    expect(retryText).toBe("first attempt");
    const second = await session.executeMessageTurn(retryText!, neverClose);
    expect(second).toEqual({ status: "completed" });

    // Exactly one Session was created; the retry pinned it and sent the message there.
    expect(server.sessions.size).toBe(1);
    const [only] = [...server.sessions.values()];
    expect(only!.patches).toEqual([{ thinkingLevel: "high" }]);
    expect(only!.tasks).toHaveLength(1);
    session.detach();
  });

  it("deletes an unstarted Session on 4xx refusal and keeps it on 5xx failure", async () => {
    const neverClose = new Promise<void>(() => {});
    server.refuseTasks = ["model_credential_missing"];
    const { session: refusedSession } = await createSession({ thinking: "medium" });

    const refused = await refusedSession.executeMessageTurn("hello", neverClose);
    expect(refused.status).toBe("failed");
    if (refused.status === "failed") expect(refused.messageKept).toBe(true);
    expect(refusedSession.session).toBeNull();
    expect(refusedSession.keptMessage).toBe("hello");
    expect(refusedSession.pending?.thinkingLevel).toBe("medium");
    expect(server.sessions.size).toBe(0);

    // A 5xx failure must NOT delete the created Session because the request may have reached it.
    const realFetch = globalThis.fetch;
    let failTaskPost = true;
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (failTaskPost && init?.method === "POST" && url.endsWith("/tasks")) {
        failTaskPost = false;
        return Promise.resolve(
          new Response(JSON.stringify({ error: { code: "internal", message: "boom" } }), {
            status: 503,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return realFetch(input, init);
    });

    const { session: serverErrSession } = await createSession();
    const errored = await serverErrSession.executeMessageTurn("retryable", neverClose);
    expect(errored.status).toBe("failed");
    if (errored.status === "failed") expect(errored.messageKept).toBe(false);
    expect(serverErrSession.session).not.toBeNull();
    expect(serverErrSession.keptMessage).toBeNull();
    expect(server.sessions.size).toBe(1);
    serverErrSession.detach();
  });
});

describe("InteractiveSession messaging (steerIfBusy / queueIfBusy), abort, compact, and clear", () => {
  it("sends steerIfBusy or queueIfBusy and updates expected-input callbacks across outcomes", async () => {
    const expected: Array<string | null> = [];
    const existing = server.addSession();
    const { session } = await createSession(
      { resume: existing.sessionId },
      { onExpectInput: (text) => expected.push(text) },
    );

    // Default busy mode sends steerIfBusy: true.
    await session.postMessage("steer-default");
    expect(existing.tasks[0]).toMatchObject({
      input: [{ type: "text", text: "steer-default" }],
      steerIfBusy: true,
    });
    expect("queueIfBusy" in existing.tasks[0]!).toBe(false);

    // Explicit queue busy mode sends queueIfBusy: true (without steerIfBusy).
    await session.postMessage("queue-next", { busyMode: "queue", promptHooks: ["plan"] });
    expect(existing.tasks[1]).toMatchObject({
      input: [{ type: "text", text: "queue-next" }],
      queueIfBusy: true,
      promptHooks: ["plan"],
    });
    expect("steerIfBusy" in existing.tasks[1]!).toBe(false);

    // When a running session answers `steered: true`, expected input is cleared.
    existing.status = "running";
    expected.length = 0;
    const steered = await session.postMessage("mid-run steer", { busyMode: "steer" });
    expect(steered.steered).toBe(true);
    expect(expected).toEqual(["mid-run steer", null]);

    // When a POST fails, expected input is cleared and the error propagates.
    expected.length = 0;
    server.refuseTasks = ["task_in_progress"];
    await expect(session.postMessage("blocked", { busyMode: "queue" })).rejects.toThrow();
    expect(expected).toEqual(["blocked", null]);

    // When a busy session answers `queued: true` for `queueIfBusy`, expected input stays set.
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith("/tasks")) {
        const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
        expect(parsed.queueIfBusy).toBe(true);
        return Promise.resolve(
          new Response(JSON.stringify({ sessionId: existing.sessionId, queued: true }), {
            status: 202,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return realFetch(input, init);
    });
    expected.length = 0;
    const queued = await session.postMessage("follow-up", { busyMode: "queue" });
    expect(queued).toEqual({ sessionId: existing.sessionId, queued: true });
    expect(expected).toEqual(["follow-up"]);
    session.detach();
  });

  it("dispatches POST /abort at most once per active turn and does nothing when idle", async () => {
    server.hangTasks = true;
    const { session } = await createSession();
    const neverClose = new Promise<void>(() => {});

    expect(session.abortActiveTurn()).toBe(false);

    const turn = session.executeMessageTurn("long task", neverClose);
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [only] = [...server.sessions.values()];
    await vi.waitFor(() => expect(only!.status).toBe("running"));

    expect(session.abortActiveTurn()).toBe(true);
    // Second abort in the same turn is a no-op.
    expect(session.abortActiveTurn()).toBe(false);
    await vi.waitFor(() => expect(only!.aborts).toBe(1));

    only!.status = "idle";
    server.emitServerEvent(only!.sessionId, { type: "task_state", state: "idle" });
    expect(await turn).toEqual({ status: "completed" });
    expect(session.abortActiveTurn()).toBe(false);
    session.detach();
  });

  it("handles /compact 409 vs success and always settles onCompactEnd", async () => {
    const compactDurations: number[] = [];
    const existing = server.addSession();
    const { session } = await createSession(
      { resume: existing.sessionId },
      { onCompactEnd: (ms) => compactDurations.push(ms) },
    );
    const neverClose = new Promise<void>(() => {});

    server.compact = "reject";
    expect(await session.compact(neverClose)).toEqual({ kind: "nothing" });
    expect(compactDurations).toHaveLength(1);

    server.compact = () => [];
    expect(await session.compact(neverClose)).toEqual({ kind: "compacted" });
    expect(compactDurations).toHaveLength(2);
    session.detach();
  });

  it("reports an error outcome without changing Session state when /thinking PATCH fails", async () => {
    const existing = server.addSession({ thinkingLevel: "low" });
    const { session } = await createSession({ resume: existing.sessionId });
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        return Promise.resolve(
          new Response(
            JSON.stringify({ error: { code: "unavailable", message: "patch denied" } }),
            {
              status: 500,
              headers: { "content-type": "application/json" },
            },
          ),
        );
      }
      return realFetch(input, init);
    });

    const result = await session.applyThinkingCommand({ ok: true, level: "high" });
    expect(result.kind).toBe("error");
    if (result.kind === "error") expect(result.message).toContain("patch denied");
    expect(session.session?.thinkingLevel).toBe("low");
  });

  it("clears the conversation in place, calls onReset, and formats custom resume commands", async () => {
    let resets = 0;
    const existing = server.addSession({
      projectId: "proj-x",
      agentId: "agent-y",
      workspace: "/srv/ws",
      provider: "openrouter",
      modelId: "m-custom",
      approvalMode: "read-only",
      thinkingLevel: "xhigh",
    });
    const { session } = await createSession(
      { resume: existing.sessionId, projectId: "proj-x", agentId: "agent-y" },
      { onReset: () => void (resets += 1) },
    );

    const cleared = session.clearConversation("penguin tui");
    expect(cleared).toEqual({
      kind: "cleared",
      previousSessionId: existing.sessionId,
      resumeCommand: `penguin tui --resume ${existing.sessionId} --project-id proj-x --agent-id agent-y`,
    });
    expect(resets).toBe(1);
    expect(session.session).toBeNull();
    expect(session.resumable).toBe(false);
    expect(session.pending).toEqual({
      workspace: "/srv/ws",
      modelId: "m-custom",
      provider: "openrouter",
      approvalMode: "read-only",
      thinkingLevel: "xhigh",
    });
    expect(session.resumeHintCommand()).toBeNull();
    expect(formatResumeCommand("sess-1")).toBe("penguin chat --resume sess-1");
  });
});

describe("ApprovalGate and approval/abort helpers", () => {
  it("resolves or denies a pending approval exactly once with synchronous before/after hooks", async () => {
    const gate = new ApprovalGate();
    const call = toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "tc1" });
    const events: string[] = [];

    expect(gate.isPending).toBe(false);
    expect(gate.currentToolCall).toBeNull();
    expect(gate.resolve("allow")).toBe(false);
    expect(gate.deny()).toBe(false);

    const pending = gate.request(call, {
      onBeforeResolve: (d) => events.push(`before:${d}`),
      onAfterResolve: (d) => events.push(`after:${d}`),
    });
    expect(gate.isPending).toBe(true);
    expect(gate.currentToolCall).toBe(call);

    // Empty line defaults to allow for tool approvals; a second call does nothing.
    expect(gate.resolveAnswer("")).toBe(true);
    expect(gate.isPending).toBe(false);
    expect(gate.deny()).toBe(false);
    expect(events).toEqual(["before:allow", "after:allow"]);
    expect(await pending).toBe("allow");

    // Ctrl-C / cancel denies the active approval.
    const denied = gate.request(call);
    expect(gate.deny()).toBe(true);
    expect(await denied).toBe("deny");
  });

  it("posts approval decisions and swallows best-effort abort transport errors", async () => {
    const existing = server.addSession();
    const client = new ServerClient(await resolveConnection({}, t), t);

    await submitApprovalDecision(client, existing.sessionId, "call-42", "allow");
    const post = server.requests.find(
      (r) => r.method === "POST" && r.path.endsWith("/approvals/call-42"),
    );
    expect(post?.body).toEqual({ decision: "allow" });

    await abortSessionTurn(client, existing.sessionId);
    expect(existing.aborts).toBe(1);

    vi.stubGlobal("fetch", () => Promise.reject(new Error("network down")));
    await expect(abortSessionTurn(client, existing.sessionId)).resolves.toBeUndefined();
  });

  it("flags task_in_progress ApiError as serverTooOld and leaves other errors unflagged", () => {
    expect(
      describeInteractiveError(new ApiError(409, "task_in_progress", "already running")),
    ).toEqual({
      message: "already running",
      serverTooOld: true,
    });
    expect(describeInteractiveError(new Error("boom"))).toEqual({
      message: "boom",
      serverTooOld: false,
    });
    expect(describeInteractiveError("raw failure")).toEqual({
      message: "raw failure",
      serverTooOld: false,
    });
  });
});
