/**
 * The three states of a Session, at the server's boundary: attached (a conversation, or held by a
 * command that waits for it), detached (runs by itself), archived (never runs).
 *
 * An archived Session never runs:
 * - Given an archived conversation, every route that starts work — a message, a goal, a message to
 *   steer or queue, steering, a retry, a compaction, a model switch, the Agent API's Task and run
 *   — is a 409 `session_archived`, and its runtime is never asked to run.
 * - Given it is archived, reading it, renaming it and forking it still work.
 * - Given a background Session nobody archived, a message starts it.
 * - Given an archived conversation is unarchived, a message starts it again.
 * - Given a server that restarted after the archive, the refusal stands.
 * - Given an archived conversation with a subagent, a message to the subagent is refused, through
 *   the parent's route or the subagent's own; unarchived, the subagent takes it.
 *
 * Archiving stops what runs:
 * - Given a running conversation with a queued message, archiving it is a 409 `session_running`
 *   that says how many are at work and changes nothing; with `stop` the run is aborted, the queued
 *   message never runs, and the Session is archived and idle.
 * - Given a running conversation waiting for an approval, archiving it with `stop` denies the call.
 * - Given a batch with one Session at work, none is archived without `stop`, and all are with it.
 * - Given a background Session, the archive route files it under archived, and unarchive puts it in
 *   the sidebar.
 *
 * Attached and detached:
 * - Given a `penguin run` Session, it is detached; while a command holds its stream it is attached
 *   and names the conversation the command belongs to; once the stream closes it is detached again.
 *   Each change is announced to the Project's users.
 * - Given a stream that only watches, the Session stays detached.
 * - Given a holder the caller cannot open, the Session is attached and names nobody.
 * - Given a conversation, it is attached whether or not anybody watches it; archived, it is
 *   archived even while held.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assistantText,
  requestBegin,
  requestEnd,
  sessionMeta,
  subagentEvent,
  taskEnd,
  toolCall,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { userChannelKey } from "@prismshadow/penguin-library-http/user-channel";
import type {
  ArchivedSessionsBatchResponse,
  MessagesResponse,
  ServerEvent,
  SessionInfo,
  SessionResponse,
  SessionSource,
  SessionsResponse,
} from "../src/api/types.js";
import {
  apiClient,
  createTestApp,
  loginAdmin,
  provisionUser,
  restartTestApp,
  waitFor,
  writeTraceFile,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { fakeSession, sessionRow, uniqueSessionId } from "./fixtures/session.js";

const P = "default_project";
const A = "default_agent";
const DAY = "2026-09-01";

type Client = ReturnType<typeof apiClient>;

describe("session states", () => {
  let t: TestApp;
  let api: Client;

  beforeEach(async () => {
    t = await createTestApp({ durableDatabase: true });
    api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  });
  afterEach(async () => {
    await t.cleanup();
  });

  /** A Session with a Trace whose head records `source`, then the `extra` records. */
  async function seed(
    source: SessionSource = "user",
    extra: AmspRecord[] = [],
    fields: Parameters<typeof sessionRow>[1] = {},
  ): Promise<string> {
    const sessionId = uniqueSessionId();
    t.deps.sessionsRepo.insert(sessionRow(sessionId, { hasTrace: true, ...fields }));
    const meta = {
      session_id: sessionId,
      model_id: "m1",
      provider: "custom",
      model_context_window: 1000,
      system_prompt: "",
      agent_state: "/tmp/a",
      workspace: "/tmp/w",
      source,
    };
    await writeTraceFile(t.root, P, A, DAY, sessionId, 1, [
      sessionMeta(meta as Parameters<typeof sessionMeta>[0]),
      userText("work"),
      ...extra,
    ]);
    return sessionId;
  }

  /** Puts a stand-in runtime behind a seeded Session that records what each run was given. */
  function stage(sessionId: string, blocked = false) {
    const runs: string[] = [];
    const seen = { compacted: 0, switched: 0, aborted: 0 };
    t.deps.manager.adopt(
      t.deps.sessionsRepo.findById(sessionId)!,
      fakeSession(sessionId, {
        hasPendingInput: () => true,
        async *run(input, { signal }) {
          runs.push(input.map((m) => (m.payload as { text?: string }).text ?? "").join("\n"));
          yield requestBegin();
          if (!blocked) return;
          await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
          seen.aborted += 1;
        },
        // eslint-disable-next-line require-yield
        async *compact() {
          seen.compacted += 1;
        },
        // eslint-disable-next-line require-yield
        async *switchModel() {
          seen.switched += 1;
          return "completed" as never;
        },
      }),
    );
    return { runs, seen };
  }

  const info = async (sessionId: string): Promise<SessionInfo> =>
    ((await (await api.get(`/api/sessions/${sessionId}`)).json()) as SessionResponse).session;
  const archive = (sessionId: string, stop?: boolean) =>
    api.patch(`/api/sessions/${sessionId}`, { archived: true, ...(stop ? { stop } : {}) });
  const say = (sessionId: string, text: string, extra: object = {}) =>
    api.post(`/api/sessions/${sessionId}/tasks`, { input: [{ type: "text", text }], ...extra });
  const errorOf = async (res: Response) => ({
    status: res.status,
    ...((await res.json()) as { error: { code: string; details?: Record<string, string> } }).error,
  });
  const REFUSED = { status: 409, code: "session_archived" };

  describe("an archived Session never runs", () => {
    it("refuses every route that starts work, and asks the runtime for none", async () => {
      const id = await seed();
      const { runs, seen } = stage(id);
      expect((await archive(id)).status).toBe(200);
      // Archiving let the runtime go; a stand-in is put back so that a leak would be seen.
      const again = stage(id);

      const starts: Record<string, () => Response | Promise<Response>> = {
        message: () => say(id, "go on"),
        goal: () => say(id, "reach it", { goal: { budget: -1 } }),
        "steer or queue": () => say(id, "and this", { steerIfBusy: true }),
        steer: () => api.post(`/api/sessions/${id}/steer`, { text: "left" }),
        retry: () => api.post(`/api/sessions/${id}/retry`, {}),
        compact: () => api.post(`/api/sessions/${id}/compact`, {}),
        "switch the model": () =>
          api.post(`/api/sessions/${id}/switch-model`, { provider: "custom", modelId: "m2" }),
      };
      for (const [what, start] of Object.entries(starts)) {
        expect(await errorOf(await start()), what).toMatchObject(REFUSED);
      }
      expect([runs, again.runs]).toEqual([[], []]);
      expect([seen, again.seen]).toEqual(
        Array.from({ length: 2 }, () => ({ compacted: 0, switched: 0, aborted: 0 })),
      );
      expect(await info(id)).toMatchObject({ archived: true, status: "idle" });
    });

    it("refuses an Agent API key's Task and run, starting nothing", async () => {
      const id = uniqueSessionId();
      t.deps.sessionsRepo.insert(sessionRow(id, { client: "api" }));
      const base = `/api/projects/${P}/agents/${A}/api`;
      expect((await api.put(base, { enabled: true })).status).toBe(200);
      const { secret } = (await (await api.post(`${base}/keys`, { name: "suite" })).json()) as {
        secret: string;
      };
      await api.post("/api/me/archived-sessions/archive", { sessionIds: [id] });
      const { runs } = stage(id);
      const call = (path: string, body: object) =>
        t.app.request(`/api/amsp/v1${path}`, {
          method: "POST",
          headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      for (const res of [
        await call(`/sessions/${id}/tasks`, { input: "go on" }),
        await call(`/agents/${P}/${A}/runs`, { input: "go on", session_id: id }),
      ]) {
        expect(await errorOf(res)).toMatchObject(REFUSED);
      }
      expect(runs).toEqual([]);
    });

    it("can still be read, renamed and forked", async () => {
      const id = await seed("user", [
        requestBegin(),
        assistantText("done"),
        requestEnd("completed"),
        taskEnd(),
      ]);
      await archive(id);
      const read = await api.get(`/api/sessions/${id}/messages`);
      const { messages } = (await read.json()) as MessagesResponse;
      const position = messages.findLast((m) => "text" in m.payload)!.tracePosition;
      expect((await api.patch(`/api/sessions/${id}`, { title: "Put away" })).status).toBe(200);
      const fork = await api.post(`/api/sessions/${id}/fork`, { position });
      expect(fork.status, await fork.clone().text()).toBe(201);
      const made = ((await fork.json()) as SessionResponse).session;
      expect(made).toMatchObject({ archived: false, attachment: "attached" });
      expect(await info(id)).toMatchObject({ archived: true, title: "Put away" });
    });

    it("is not what a background Session is: that one takes a message", async () => {
      const id = await seed("cli");
      const { runs } = stage(id);
      expect(await info(id)).toMatchObject({
        archived: false,
        category: "background",
        attachment: "detached",
      });
      expect((await say(id, "one more")).status).toBe(202);
      await waitFor(() => runs.length === 1);
    });

    it("runs again once it is unarchived", async () => {
      const id = await seed();
      await archive(id);
      expect((await api.patch(`/api/sessions/${id}`, { archived: false })).status).toBe(200);
      const { runs } = stage(id);
      expect((await say(id, "go on")).status).toBe(202);
      await waitFor(() => runs.length === 1);
      expect(await info(id)).toMatchObject({ archived: false, attachment: "attached" });
    });

    it("is still refused after the server restarted", async () => {
      const id = await seed();
      await archive(id);
      t = await restartTestApp(t);
      api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      const { runs } = stage(id);
      expect(await errorOf(await say(id, "go on"))).toMatchObject(REFUSED);
      expect(runs).toEqual([]);
    });

    it("takes its subagents with it, by the parent's route or their own", async () => {
      const child = await seed("subagent");
      // The conversation was there before the subagent it spawned.
      const parent = await seed("user", [subagentEvent(child)], {
        createdAt: `${DAY}T08:00:00.000Z`,
      });
      await archive(parent);
      const { runs } = stage(child);
      const viaParent = () =>
        api.post(`/api/sessions/${parent}/subagents/${child}/message`, { text: "more" });
      expect(await errorOf(await viaParent())).toMatchObject(REFUSED);
      expect(await errorOf(await say(child, "more"))).toMatchObject(REFUSED);
      expect(runs).toEqual([]);

      await api.patch(`/api/sessions/${parent}`, { archived: false });
      expect((await say(child, "more")).status).toBe(202);
      await waitFor(() => runs.length === 1);
    });
  });

  describe("archiving stops what runs", () => {
    it("asks first, then aborts the run and drops the message behind it", async () => {
      const id = await seed();
      const { runs, seen } = stage(id, true);
      await say(id, "long job");
      await waitFor(() => t.deps.manager.statusOf(id) === "running");
      expect((await say(id, "then this", { queueIfBusy: true })).status).toBe(202);

      expect(await errorOf(await archive(id))).toMatchObject({
        status: 409,
        code: "session_running",
        details: { running: "1" },
      });
      expect(await info(id)).toMatchObject({ archived: false, status: "running" });
      expect(seen.aborted).toBe(0);

      const res = await archive(id, true);
      expect(res.status).toBe(200);
      expect(((await res.json()) as SessionResponse).session).toMatchObject({
        archived: true,
        attachment: "archived",
        status: "idle",
      });
      expect(seen.aborted).toBe(1);
      expect(runs).toEqual(["long job"]);
      expect((await info(id)).pendingFollowUpCount ?? 0).toBe(0);
    });

    it("denies the approval a run waits for", async () => {
      const id = await seed();
      const decided: string[] = [];
      t.deps.manager.adopt(
        t.deps.sessionsRepo.findById(id)!,
        fakeSession(id, {
          async *run(_input, { approve }) {
            yield requestBegin();
            const call = toolCall({
              tool_call_id: "call_1",
              name: "exec_command",
              arguments: "{}",
            } as never);
            decided.push(String(await approve!(call as never)));
          },
        }),
      );
      t.deps.sessionsRepo.updateApprovalMode?.(id, "always-ask" as never);
      await say(id, "needs a hand");
      await waitFor(() => t.deps.manager.pendingApprovals(id).length === 1);
      expect((await archive(id, true)).status).toBe(200);
      await waitFor(() => decided.length === 1);
      expect(decided[0]).toContain("deny");
      expect(t.deps.manager.statusOf(id)).toBe("idle");
    });

    it("starts no round for the report of a background command that ends afterwards", async () => {
      const id = await seed();
      const rounds: AmspRecord[][] = [];
      const reports: AmspRecord[] = [];
      let commandEnded = () => {};
      t.deps.manager.adopt(
        t.deps.sessionsRepo.findById(id)!,
        fakeSession(id, {
          onBackgroundNotice: (listener) => (commandEnded = listener),
          takeBackgroundNotices: () => reports.splice(0),
          async *run(input) {
            rounds.push(input);
            yield requestBegin();
          },
        }),
      );
      // While the Session may run, a report starts a round by itself.
      reports.push(userText("the first command ended"));
      commandEnded();
      await waitFor(() => rounds.length === 1 && t.deps.manager.statusOf(id) === "idle");

      expect((await archive(id, true)).status).toBe(200);
      reports.push(userText("the second command ended"));
      commandEnded();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(rounds).toHaveLength(1);
      expect(await info(id)).toMatchObject({ category: "archived", status: "idle" });
    });

    it("archives a batch whole or not at all", async () => {
      const [idle, working] = [await seed("cli"), await seed("cli")];
      stage(working, true);
      await say(working, "long job");
      await waitFor(() => t.deps.manager.statusOf(working) === "running");
      const batch = (extra: object = {}) =>
        api.post("/api/me/archived-sessions/archive", { sessionIds: [idle, working], ...extra });

      expect(await errorOf(await batch())).toMatchObject({
        code: "session_running",
        details: { running: "1" },
      });
      expect((await info(idle)).archived).toBe(false);

      const res = await batch({ stop: true });
      expect((await res.json()) as ArchivedSessionsBatchResponse).toEqual({ done: 2, missing: [] });
      expect(await info(idle)).toMatchObject({ category: "archived" });
      expect(await info(working)).toMatchObject({ category: "archived", status: "idle" });
    });

    it("moves a background Session to the archive, and unarchive to the sidebar", async () => {
      const id = await seed("cli");
      const listed = async (category: string) =>
        (
          (await (
            await api.get(`/api/projects/${P}/agents/${A}/sessions?category=${category}`)
          ).json()) as SessionsResponse
        ).sessions.map((s) => s.sessionId);
      expect([await listed("background"), await listed("archived")]).toEqual([[id], []]);
      await api.post("/api/me/archived-sessions/archive", { sessionIds: [id] });
      expect([await listed("background"), await listed("archived")]).toEqual([[], [id]]);
      await api.post("/api/me/archived-sessions/unarchive", { sessionIds: [id] });
      expect([await listed("active"), await listed("background")]).toEqual([[id], []]);
    });
  });

  describe("attached and detached", () => {
    /** The `session_attachment` events the admin's channel carries from now on. */
    function heard(sessionId: string) {
      const events: Array<Record<string, unknown>> = [];
      t.deps.channels.get(userChannelKey("admin")).subscribe((evt) => {
        if (evt.event !== "server_event") return;
        const event = JSON.parse(evt.data) as ServerEvent;
        if (event.type !== "session_attachment" || event.sessionId !== sessionId) return;
        const { attachment, heldBy } = event;
        events.push({ attachment, ...(heldBy ? { heldBy } : {}) });
      });
      return events;
    }
    /** Opens the Session's stream as a client does; the answer hangs up. */
    async function open(
      client: Client,
      sessionId: string,
      query = "",
    ): Promise<() => Promise<void>> {
      const res = await client.get(`/api/sessions/${sessionId}/stream${query}`);
      expect(res.status).toBe(200);
      const reader = res.body!.getReader();
      await reader.read();
      return () => reader.cancel();
    }

    it("a command that waits holds the Session, and names the conversation it belongs to", async () => {
      const [main, worker] = [await seed(), await seed("cli")];
      const events = heard(worker);
      expect(await info(worker)).toMatchObject({ attachment: "detached" });

      const close = await open(api, worker, `?hold=1&holder=${main}`);
      expect(await info(worker)).toMatchObject({
        attachment: "attached",
        heldBy: { sessionId: main },
        category: "background",
      });
      await close();
      await waitFor(() => events.length === 2, 10_000);
      expect(events).toEqual([
        { attachment: "attached", heldBy: { sessionId: main } },
        { attachment: "detached" },
      ]);
      expect((await info(worker)).heldBy).toBeUndefined();
    });

    it("watching a Session does not hold it", async () => {
      const worker = await seed("cli");
      const close = await open(api, worker);
      expect(await info(worker)).toMatchObject({ attachment: "detached" });
      await close();
    });

    it("names no holder the caller cannot open", async () => {
      const secret = await seed();
      const { cookie } = await provisionUser(t.app, "holds_other");
      const other = apiClient(t.app, cookie);
      const own = uniqueSessionId();
      t.deps.sessionsRepo.insert(
        sessionRow(own, { projectId: "holds_other-default_project", client: "api" }),
      );
      const close = await open(other, own, `?hold=1&holder=${secret}`);
      const seen = ((await (await other.get(`/api/sessions/${own}`)).json()) as SessionResponse)
        .session;
      expect(seen.attachment).toBe("attached");
      expect(seen.heldBy).toBeUndefined();
      await close();
    });

    it("a conversation is attached by itself, and archived even while it is held", async () => {
      const id = await seed();
      expect(await info(id)).toMatchObject({ attachment: "attached", category: "active" });
      const close = await open(api, id, "?hold=1");
      await archive(id);
      expect(await info(id)).toMatchObject({ attachment: "archived" });
      await close();
    });
  });
});
