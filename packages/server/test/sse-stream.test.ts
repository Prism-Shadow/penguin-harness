/**
 * The Session SSE endpoint (FD-1 / FD-2) and the user event stream.
 *
 * - A new subscription's first frame is always the task_state snapshot: idle when idle (a
 *   Session owing no background report is quiescent); when
 *   running, `running` followed by the replay of pending approvals, each with the reason it
 *   was asked for when a command-policy rule asked.
 * - The opening frames end with the heartbeat: a `ping` event with `data: {}` and no id.
 * - A Last-Event-ID from another epoch gets resync_required first, then the snapshot; one that
 *   hits the replay buffer gets the later events, then the snapshot, and so does the same id
 *   passed as the `lastEventId` query parameter.
 * - An admin resetting a user's password ends that user's open event streams at once, and the
 *   old session cannot reopen one.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { approvalDecision, assistantText, toolCall, userText } from "@prismshadow/penguin-core";
import type { ApproveFn, AmspRecord } from "@prismshadow/penguin-core";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type {
  RunOpts,
  RuntimeSession,
} from "@prismshadow/penguin-library-platform/session-manager";
import { fakeSession, sessionRow, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

interface SseFrame {
  event?: string;
  id?: string;
  data: string;
}

/** Reads the first `count` frames of an SSE response (skipping heartbeat comment lines), then cancels the stream. */
async function readSseFrames(res: Response, count: number, timeoutMs = 3000): Promise<SseFrame[]> {
  expect(res.status).toBe(200);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const frames: SseFrame[] = [];
  let buf = "";
  const deadline = Date.now() + timeoutMs;
  try {
    while (frames.length < count) {
      if (Date.now() > deadline)
        throw new Error(`SSE read timed out (${frames.length} frames so far)`);
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) !== -1) {
        const raw = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        if (raw.startsWith(":") || raw.trim() === "") continue; // heartbeat/empty frame
        const frame: SseFrame = { data: "" };
        for (const line of raw.split("\n")) {
          if (line.startsWith("event:")) frame.event = line.slice(6).trim();
          else if (line.startsWith("id:")) frame.id = line.slice(3).trim();
          else if (line.startsWith("data:")) frame.data += line.slice(5).trim();
        }
        frames.push(frame);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return frames;
}

/** Fake Session that requests one approval (for the running state and approval-replay scenarios). */
function approvalFakeSession(sessionId: string): RuntimeSession {
  return fakeSession(sessionId, {
    async *run(_input: AmspRecord[], opts: { approve: ApproveFn; signal: AbortSignal }) {
      const tc = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "tc-sse" });
      yield tc;
      yield approvalDecision(await opts.approve(tc), "tc-sse");
      yield assistantText("done");
    },
  });
}

describe("sse-stream", () => {
  let t: TestApp;
  let cookie: string;
  let SID: string;
  let row: SessionRow;

  beforeAll(async () => {
    t = await createTestApp();
    ({ cookie } = await provisionUser(t.app, "streamer"));
  });
  afterAll(async () => {
    await t.cleanup();
  });
  beforeEach(() => {
    SID = uniqueSessionId();
    // streamer's own initial Project (default_project belongs to admin; others get 404 via
    // the index lookup).
    row = sessionRow(SID, { projectId: "streamer-default_project", approvalMode: "always-ask" });
    t.deps.sessionsRepo.insert(row);
  });

  const getStream = (headers: Record<string, string> = {}, query = "") =>
    t.app.request(`/api/sessions/${SID}/stream${query}`, { headers: { cookie, ...headers } });

  it("FD-1: a new subscription's first frame is always the task_state snapshot (idle)", async () => {
    const frames = await readSseFrames(await getStream(), 1);
    expect(frames[0]!.event).toBe("server_event");
    expect(JSON.parse(frames[0]!.data)).toEqual({
      type: "task_state",
      state: "idle",
      quiescent: true,
      queued: 0,
    });
    expect(frames[0]!.id).toMatch(/^[0-9a-f]{8}-\d+$/); // FD-2: opaque string id
  });

  it("the opening frames end with an id-less ping event", async () => {
    const frames = await readSseFrames(await getStream(), 2);
    expect(frames[1]).toEqual({ event: "ping", data: "{}" });
  });

  it("FD-1: subscribing while running receives task_state: running, then pending approvals are replayed", async () => {
    t.deps.manager.adopt(row, approvalFakeSession(SID));
    await t.deps.manager.startTask(SID, [userText("go")]);
    await waitFor(() => t.deps.manager.pendingApprovalCount(SID) === 1);

    const frames = await readSseFrames(await getStream(), 2);
    expect(JSON.parse(frames[0]!.data)).toEqual({
      type: "task_state",
      state: "running",
      queued: 0,
    });
    const approval = JSON.parse(frames[1]!.data) as {
      type: string;
      toolCall: { payload: { tool_call_id: string } };
    };
    expect(approval.type).toBe("approval_request");
    expect(approval.toolCall.payload.tool_call_id).toBe("tc-sse");

    t.deps.manager.abortTask(SID);
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
  });

  it("FD-1: a pending approval a command-policy rule asked for is replayed with its reason", async () => {
    t.deps.manager.adopt(
      row,
      fakeSession(SID, {
        async *run(_input: AmspRecord[], opts: RunOpts) {
          const tc = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "tc-ask" });
          yield tc;
          const reason = { kind: "policy", rule: "package-publish" } as const;
          yield approvalDecision(await opts.approve(tc, { reason }), "tc-ask");
        },
      }),
    );
    await t.deps.manager.startTask(SID, [userText("go")]);
    await waitFor(() => t.deps.manager.pendingApprovalCount(SID) === 1);

    const frames = await readSseFrames(await getStream(), 2);
    expect(JSON.parse(frames[1]!.data)).toMatchObject({
      type: "approval_request",
      reason: { kind: "policy", rule: "package-publish" },
    });

    t.deps.manager.abortTask(SID);
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
  });

  it("FD-2: mismatched Last-Event-ID epoch → resync_required first, then the task_state snapshot", async () => {
    t.deps.manager.publishSessionEvent(SID, userText("old event"));
    const frames = await readSseFrames(
      await getStream({ "Last-Event-ID": "deadbeef-1" }), // guaranteed to differ from the current channel epoch
      2,
    );
    expect(JSON.parse(frames[0]!.data)).toEqual({ type: "resync_required" });
    expect(JSON.parse(frames[1]!.data)).toEqual({
      type: "task_state",
      state: "idle",
      quiescent: true,
      queued: 0,
    });
  });

  it("an admin resetting the password ends the streams that user had open", async () => {
    // Its own user: the reset retires the session it is about.
    const { cookie: own } = await provisionUser(t.app, "reset_streamer");
    const res = await t.app.request("/api/events", { headers: { cookie: own } });
    expect(res.status).toBe(200);
    const reader = res.body!.getReader();
    // The hello frame proves the subscription is live — and therefore registered — before
    // the reset lands; the ping that follows it is the last of the opening frames.
    let opening = "";
    while (!opening.includes("event: ping")) {
      opening += new TextDecoder().decode((await reader.read()).value);
    }
    expect(opening).toContain("hello");

    const admin = await loginAdmin(t.app);
    const reset = await apiClient(t.app, admin.cookie).post(
      "/api/admin/users/reset_streamer/password",
      { password: "password-456" },
    );
    expect(reset.status).toBe(204);

    // Ended by the reset itself, within the same request: no heartbeat has passed, and the
    // reader has made no request of its own that could have noticed.
    expect((await reader.read()).done).toBe(true);
    expect((await t.app.request("/api/events", { headers: { cookie: own } })).status).toBe(401);
  });

  it.each([
    { carrier: "Last-Event-ID", open: (id: string) => getStream({ "Last-Event-ID": id }) },
    { carrier: "?lastEventId=", open: (id: string) => getStream({}, `?lastEventId=${id}`) },
  ])("FD-2: a buffered $carrier → later events, then the snapshot", async ({ open }) => {
    const first = t.deps.manager.publishSessionEvent(SID, userText("m1"));
    t.deps.manager.publishSessionEvent(SID, userText("m2"));
    const frames = await readSseFrames(await open(first.id), 2);
    expect(frames[0]!.event).toBeUndefined(); // replayed AmspRecord
    expect((JSON.parse(frames[0]!.data) as { payload: { text: string } }).payload.text).toBe("m2");
    expect(JSON.parse(frames[1]!.data)).toEqual({
      type: "task_state",
      state: "idle",
      quiescent: true,
      queued: 0,
    });
  });

  it("ordinary Session SSE disconnects keep a replayable session cursor across task_state snapshots without replaying twice", async () => {
    // Initial open while idle: task_state carries the session's own `<epoch>-0` cursor, so
    // an ordinary disconnect before any live record resumes cleanly without resync_required.
    const [initialSnap] = await readSseFrames(await getStream(), 1);
    expect(JSON.parse(initialSnap!.data)).toMatchObject({ type: "task_state", state: "idle" });
    expect(initialSnap!.id).toMatch(/^[0-9a-f]{8}-0$/);
    const [idleReconnect] = await readSseFrames(
      await getStream({ "Last-Event-ID": initialSnap!.id! }),
      1,
    );
    expect(JSON.parse(idleReconnect!.data)).toMatchObject({ type: "task_state", state: "idle" });

    // Simulate a real client tracking lastEventId = frame.id ?? lastEventId (api/socket.ts).
    const m1 = t.deps.manager.publishSessionEvent(SID, userText("m1"));
    let lastEventId = m1.id;

    // Disconnect #1 while m2 lands: resume replays m2, then task_state stamps the same session cursor.
    const m2 = t.deps.manager.publishSessionEvent(SID, userText("m2"));
    const firstReconnect = await readSseFrames(
      await getStream({ "Last-Event-ID": lastEventId }),
      2,
    );
    expect(firstReconnect[0]!.event).toBeUndefined();
    expect(
      (JSON.parse(firstReconnect[0]!.data) as { payload: { text: string } }).payload.text,
    ).toBe("m2");
    expect(firstReconnect[0]!.id).toBe(m2.id);
    expect(JSON.parse(firstReconnect[1]!.data)).toMatchObject({
      type: "task_state",
      state: "idle",
    });
    expect(firstReconnect[1]!.id).toBe(m2.id);
    for (const frame of firstReconnect) {
      if (frame.id !== undefined) lastEventId = frame.id;
    }

    // Disconnect #2 while m3 lands: lastEventId stayed at m2's cursor (not a synthetic epoch),
    // so only m3 replays — no resync_required and no duplicate m2.
    t.deps.manager.publishSessionEvent(SID, userText("m3"));
    const secondReconnect = await readSseFrames(
      await getStream({ "Last-Event-ID": lastEventId }),
      2,
    );
    expect(secondReconnect[0]!.event).toBeUndefined();
    expect(
      (JSON.parse(secondReconnect[0]!.data) as { payload: { text: string } }).payload.text,
    ).toBe("m3");
    expect(JSON.parse(secondReconnect[1]!.data)).toMatchObject({
      type: "task_state",
      state: "idle",
    });
    expect(secondReconnect.some((f) => JSON.parse(f.data).type === "resync_required")).toBe(false);
  });

  it("GET /api/events assigns an id on hello and emits resync_required on reconnect even with no intervening events", async () => {
    const initialRes = await t.app.request("/api/events", { headers: { cookie } });
    expect(initialRes.status).toBe(200);
    const [hello] = await readSseFrames(initialRes, 1);
    expect(hello?.event).toBe("server_event");
    expect(JSON.parse(hello!.data)).toEqual({ type: "hello" });
    expect(hello?.id).toMatch(/^[0-9a-f]{8}-1$/);

    // No business events were published between open and disconnect; reconnecting with
    // hello's id still emits resync_required before hello via header or query.
    const reconnectCases: Array<[string, Record<string, string>]> = [
      ["/api/events", { cookie, "Last-Event-ID": hello!.id! }],
      ["/api/events?lastEventId=" + encodeURIComponent(hello!.id!), { cookie }],
    ];
    for (const [path, headers] of reconnectCases) {
      const reconnectRes = await t.app.request(path, { headers });
      expect(reconnectRes.status).toBe(200);
      const frames = await readSseFrames(reconnectRes, 2);
      expect(frames.map((f) => JSON.parse(f.data))).toEqual([
        { type: "resync_required" },
        { type: "hello" },
      ]);
      expect(frames[0]!.id).not.toBe(hello!.id);
    }

    // Blank Last-Event-ID is treated as a fresh connection, not a reconnect.
    const blankRes = await t.app.request("/api/events", {
      headers: { cookie, "Last-Event-ID": "   " },
    });
    const [blankHello] = await readSseFrames(blankRes, 1);
    expect(JSON.parse(blankHello!.data)).toEqual({ type: "hello" });
  });
});
