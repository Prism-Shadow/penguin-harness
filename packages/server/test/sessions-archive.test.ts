/**
 * POST /api/projects/:projectId/sessions/archive: the sidebar's "delete workspace" archives every
 * active conversation of one Workspace group, loaded on a page or not, in one request.
 *
 * One app serves the file: the owner's Project with two Agents, a member of that Project, and a
 * user outside it. Each scenario seeds its own Workspace paths, so none sees another's rows.
 *
 * - Given active conversations of two Agents in Workspace A and one in Workspace B, archiving A
 *   answers `done: 2`; the list then serves none of A's as active and both as archived, and B's
 *   is untouched.
 * - Given an already archived conversation, an unkept `api` Session, a subagent Session and an
 *   organization's Session in A, none is counted or changed.
 * - Given a program's Session the user kept in A, it is archived again.
 * - Given a running conversation in A, it is archived and still running afterwards.
 * - Given an archive, each archived Session is announced once as `session_archived` to the
 *   Project's owner and members and to nobody else; a Workspace with nothing active answers
 *   `done: 0` and announces nothing.
 * - Given a member, the archive is done; given a user outside the Project, it is a 404
 *   `project_not_found` and nothing changes.
 * - Given a missing, non-string or blank `workspaceGroup`, it is a 400 and nothing changes.
 * - Given an archived Workspace, unarchiving one of its conversations puts the Workspace back in
 *   the list's per-Workspace counts with one active conversation.
 * - Given `temp`, the conversations of temporary Workspaces are archived and no named one.
 * - Given a count of A (GET), it names what an archive would take, how many of those run or wait,
 *   and when; given that time as the archive's `until`, a conversation created or unarchived since
 *   stays, is named in `kept` and is announced to nobody.
 * - Given a server whose clock is a day ahead, the count's time is read from that clock, as the marks
 *   it is compared with are.
 * - Given an archived Workspace, a delete chosen from a list read before that deletes none of it. One
 *   chosen from a list read since deletes what was archived, and neither what was used meanwhile nor
 *   what had come in after the count; only the deleted are announced as deleted.
 */
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requestBegin, sessionMeta, userText } from "@prismshadow/penguin-core";
import type {
  ServerEvent,
  SessionSource,
  SessionsArchiveCount,
  SessionsArchiveResponse,
  SessionsResponse,
} from "../src/api/types.js";
import { userChannelKey } from "@prismshadow/penguin-library-http/user-channel";
import { apiClient, createTestApp, provisionUser, waitFor, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { fakeSession, uniqueSessionId } from "./fixtures/session.js";

const AGENT = "default_agent";
const SECOND = "wsarch_second";
const DAY = "2026-09-01";
const STAMP = "2026-09-01T10:00:00.000Z";

describe("POST /api/projects/:projectId/sessions/archive", () => {
  let t: TestApp;
  type Client = ReturnType<typeof apiClient>;
  let owner: Client;
  let member: Client;
  let stranger: Client;
  const names = { owner: "wsarch_owner", member: "wsarch_member", stranger: "wsarch_stranger" };
  const projectId = `${names.owner}-default_project`;

  beforeAll(async () => {
    t = await createTestApp();
    owner = apiClient(t.app, (await provisionUser(t.app, names.owner)).cookie);
    member = apiClient(t.app, (await provisionUser(t.app, names.member)).cookie);
    stranger = apiClient(t.app, (await provisionUser(t.app, names.stranger)).cookie);
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: names.member })).status,
    ).toBe(201);
    expect(
      (await owner.post(`/api/projects/${projectId}/agents`, { agentId: SECOND })).status,
    ).toBe(201);
  });
  afterAll(async () => {
    await t.cleanup();
  });

  /**
   * A Session as its index row (client `web` unless given) and, when `source` is given, a Trace
   * whose head records it — the only place a run records where it came from.
   */
  async function seed(
    workspace: string,
    opts: {
      agentId?: string;
      client?: "web" | "api" | "org";
      source?: SessionSource;
      createdAt?: string;
    } = {},
  ): Promise<string> {
    const sessionId = uniqueSessionId();
    const agentId = opts.agentId ?? AGENT;
    t.deps.sessionsRepo.insert({
      sessionId,
      projectId,
      agentId,
      provider: "custom",
      modelId: "m-x",
      workspace,
      approvalMode: "allow-all",
      title: null,
      client: opts.client ?? "web",
      hasTrace: opts.source !== undefined,
      createdAt: opts.createdAt ?? STAMP,
      lastActiveAt: STAMP,
    });
    if (opts.source !== undefined) {
      const meta = {
        session_id: sessionId,
        model_id: "m-x",
        provider: "custom",
        model_context_window: 1000,
        system_prompt: "",
        agent_state: "/tmp/a",
        workspace,
        source: opts.source,
      };
      await writeTraceFile(t.root, projectId, agentId, DAY, sessionId, 1, [
        sessionMeta(meta as Parameters<typeof sessionMeta>[0]),
        userText("work"),
      ]);
    }
    return sessionId;
  }

  const archive = (client: Client, body: unknown) =>
    client.post(`/api/projects/${projectId}/sessions/archive`, body);
  const archived = async (client: Client, workspaceGroup: string): Promise<number> => {
    const res = await archive(client, { workspaceGroup });
    expect(res.status).toBe(200);
    return ((await res.json()) as SessionsArchiveResponse).done;
  };
  /** The ids the list serves for one Agent, one category and one Workspace group. */
  const listed = async (agentId: string, category: string, workspaceGroup: string) => {
    const qs = `category=${category}&excludeOrg=1&workspaceGroup=${encodeURIComponent(workspaceGroup)}`;
    const res = await owner.get(`/api/projects/${projectId}/agents/${agentId}/sessions?${qs}`);
    expect(res.status).toBe(200);
    return ((await res.json()) as SessionsResponse).sessions.map((s) => s.sessionId).sort();
  };
  /** The marks a row carries, read straight from the index. */
  const marks = (sessionId: string) => {
    const row = t.deps.sessionsRepo.findById(sessionId)!;
    return { archivedAt: row.archivedAt, keptAt: row.keptAt };
  };
  type ArchivedEvent = Extract<ServerEvent, { type: "session_archived" }>;
  /** The `session_archived` events a user's channel carries from now on. */
  function inbox(userId: string): ArchivedEvent[] {
    const events: ArchivedEvent[] = [];
    t.deps.channels.get(userChannelKey(userId)).subscribe((evt) => {
      if (evt.event !== "server_event") return;
      const event = JSON.parse(evt.data) as ServerEvent;
      if (event.type === "session_archived") events.push(event);
    });
    return events;
  }

  it("archives the group's conversations of every Agent and leaves another Workspace alone", async () => {
    const a = "/tmp/wsarch-two-agents-a";
    const b = "/tmp/wsarch-two-agents-b";
    const first = await seed(a);
    const second = await seed(a, { agentId: SECOND });
    const elsewhere = await seed(b);

    expect(await archived(owner, a)).toBe(2);
    expect(await listed(AGENT, "active", a)).toEqual([]);
    expect(await listed(SECOND, "active", a)).toEqual([]);
    expect(await listed(AGENT, "archived", a)).toEqual([first]);
    expect(await listed(SECOND, "archived", a)).toEqual([second]);
    expect(await listed(AGENT, "active", b)).toEqual([elsewhere]);
  });

  it("counts and changes no archived, unkept program, subagent or organization Session", async () => {
    const a = "/tmp/wsarch-left-alone";
    const conversation = await seed(a);
    const byHand = await seed(a);
    t.deps.sessionsRepo.setListing([byHand], "archived", STAMP);
    const unkeptApi = await seed(a, { client: "api" });
    const subagent = await seed(a, { source: "subagent" });
    // A person's conversation an organization owns: `user` by its head, `org` by its stamp.
    const orgOwned = await seed(a, { client: "org", source: "user" });
    const before = [byHand, unkeptApi, subagent, orgOwned].map(marks);

    expect(await archived(owner, a)).toBe(1);
    expect(marks(conversation).archivedAt).not.toBeNull();
    expect([byHand, unkeptApi, subagent, orgOwned].map(marks)).toEqual(before);
  });

  it("archives a program's Session the user had kept in the sidebar", async () => {
    const a = "/tmp/wsarch-kept";
    const kept = await seed(a, { client: "api" });
    t.deps.sessionsRepo.setListing([kept], "kept", STAMP);

    expect(await archived(owner, a)).toBe(1);
    expect(marks(kept)).toEqual({ archivedAt: expect.any(String), keptAt: null });
    expect(await listed(AGENT, "archived", a)).toEqual([kept]);
  });

  it("archives a running conversation without stopping it", async () => {
    const a = "/tmp/wsarch-running";
    const running = await seed(a);
    t.deps.manager.adopt(
      t.deps.sessionsRepo.findById(running)!,
      fakeSession(running, {
        async *run(_input, { signal }) {
          yield requestBegin();
          await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
        },
      }),
    );
    await t.deps.manager.startTask(running, [userText("long job")]);
    await waitFor(() => t.deps.manager.statusOf(running) === "running");

    expect(await archived(owner, a)).toBe(1);
    expect(t.deps.manager.statusOf(running)).toBe("running");
    expect(await listed(AGENT, "archived", a)).toEqual([running]);
    t.deps.manager.abortTask(running);
    await waitFor(() => t.deps.manager.statusOf(running) !== "running");
  });

  it("announces each archived Session once to the owner and members and to nobody else", async () => {
    const a = "/tmp/wsarch-announced";
    const boxes = {
      owner: inbox(names.owner),
      member: inbox(names.member),
      stranger: inbox(names.stranger),
    };
    const one = await seed(a);
    const two = await seed(a, { agentId: SECOND });

    expect(await archived(owner, a)).toBe(2);
    const expected = [
      { type: "session_archived", sessionId: one, projectId, agentId: AGENT, archived: true },
      { type: "session_archived", sessionId: two, projectId, agentId: SECOND, archived: true },
    ];
    const bySession = (events: ArchivedEvent[]) =>
      [...events].sort((x, y) => x.sessionId.localeCompare(y.sessionId));
    expect(bySession(boxes.owner)).toEqual(expected);
    expect(bySession(boxes.member)).toEqual(expected);
    expect(boxes.stranger).toEqual([]);

    // Nothing left to archive: nothing is written and nothing announced.
    expect(await archived(owner, a)).toBe(0);
    expect(await archived(owner, "/tmp/wsarch-never-used")).toBe(0);
    expect(boxes.owner).toHaveLength(2);
  });

  it("lets a member archive a group and answers a user outside the Project as an unknown one", async () => {
    const a = "/tmp/wsarch-who";
    const conversation = await seed(a);
    const refused = await archive(stranger, { workspaceGroup: a });
    expect(refused.status).toBe(404);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "project_not_found",
    );
    expect(marks(conversation).archivedAt).toBeNull();

    expect(await archived(member, a)).toBe(1);
    expect(marks(conversation).archivedAt).not.toBeNull();
  });

  it("refuses a missing, non-string or blank group with a 400, changing nothing", async () => {
    const a = "/tmp/wsarch-malformed";
    const conversation = await seed(a);
    for (const body of [{}, { workspaceGroup: 7 }, { workspaceGroup: "   " }]) {
      expect((await archive(owner, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(marks(conversation)).toEqual({ archivedAt: null, keptAt: null });
  });

  it("brings the Workspace back to the list's counts when one of its conversations is unarchived", async () => {
    const a = "/tmp/wsarch-comes-back";
    const first = await seed(a);
    await seed(a);
    expect(await archived(owner, a)).toBe(2);
    const counts = async () => {
      const res = await owner.get(
        `/api/projects/${projectId}/agents/${AGENT}/sessions?category=active&excludeOrg=1&counts=1&limit=10`,
      );
      return ((await res.json()) as SessionsResponse).workspaceCounts?.[a];
    };
    expect(await counts()).toEqual({ active: 0, archived: 2 });

    expect((await owner.patch(`/api/sessions/${first}`, { archived: false })).status).toBe(200);
    expect(await counts()).toEqual({ active: 1, archived: 1 });
  });

  it("archives the temporary Workspaces' conversations for `temp`, and no named Workspace's", async () => {
    const agentWorkspaces = path.join(t.root, "projects", projectId, "agents", AGENT, "workspaces");
    const auto = await seed(path.join(agentWorkspaces, "tmp-0000abcd"));
    const testWorkspace = await seed(path.join(agentWorkspaces, "eval-case-1"));
    const named = await seed("/tmp/wsarch-named");

    expect(await archived(owner, "temp")).toBe(2);
    expect(marks(auto).archivedAt).not.toBeNull();
    expect(marks(testWorkspace).archivedAt).not.toBeNull();
    expect(marks(named).archivedAt).toBeNull();
  });

  const count = (client: Client, group: string) =>
    client.get(
      `/api/projects/${projectId}/sessions/archive?workspaceGroup=${encodeURIComponent(group)}`,
    );
  const counted = async (group: string): Promise<SessionsArchiveCount> => {
    const res = await count(owner, group);
    expect(res.status).toBe(200);
    return (await res.json()) as SessionsArchiveCount;
  };

  it("counts what it would archive, and how many of those run", async () => {
    const a = "/tmp/wsarch-counted";
    const running = await seed(a);
    await seed(a, { agentId: SECOND });
    await seed(a, { client: "api" });
    const byHand = await seed(a);
    t.deps.sessionsRepo.setListing([byHand], "archived", STAMP);
    t.deps.manager.adopt(
      t.deps.sessionsRepo.findById(running)!,
      fakeSession(running, {
        async *run(_input, { signal }) {
          yield requestBegin();
          await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
        },
      }),
    );
    await t.deps.manager.startTask(running, [userText("long job")]);
    await waitFor(() => t.deps.manager.statusOf(running) === "running");

    const before = Date.now();
    const { asOf, ...numbers } = await counted(a);
    expect(numbers).toEqual({ count: 2, running: 1, waiting: 0 });
    expect(Date.parse(asOf)).toBeGreaterThanOrEqual(before);
    expect(marks(running).archivedAt).toBeNull();
    t.deps.manager.abortTask(running);
    await waitFor(() => t.deps.manager.statusOf(running) !== "running");

    expect((await count(owner, " ")).status).toBe(400);
    expect((await count(stranger, a)).status).toBe(404);
  });

  it("leaves alone and names what came in after the count", async () => {
    const a = "/tmp/wsarch-came-since";
    const there = await seed(a);
    const byHand = await seed(a);
    t.deps.sessionsRepo.setListing([byHand], "archived", STAMP);
    const { count: said, asOf } = await counted(a);
    expect(said).toBe(1);
    const later = new Date(Date.parse(asOf) + 1).toISOString();
    const created = await seed(a, { createdAt: later });
    t.deps.sessionsRepo.setListing([byHand], "kept", later);
    const box = inbox(names.owner);

    const res = await archive(owner, { workspaceGroup: a, until: asOf });
    const answer = (await res.json()) as SessionsArchiveResponse;
    expect({ ...answer, kept: answer.kept?.toSorted() }).toEqual({
      done: said,
      kept: [created, byHand].sort(),
    });
    expect(marks(there).archivedAt).not.toBeNull();
    expect(await listed(AGENT, "active", a)).toEqual([created, byHand].sort());
    expect(box.map((e) => e.sessionId)).toEqual([there]);

    expect((await archive(owner, { workspaceGroup: a, until: "soon" })).status).toBe(400);
    expect(await listed(AGENT, "active", a)).toHaveLength(2);
  });

  it("leaves to a delete only what it archived and nobody used since", async () => {
    const a = `/tmp/wsarch-then-deleted-${uniqueSessionId()}`;
    const [there, used] = [await seed(a), await seed(a)];
    const { asOf } = await counted(a);
    const later = new Date(Date.parse(asOf) + 1).toISOString();
    const cameIn = await seed(a, { createdAt: later });
    t.deps.sessionsRepo.touchLastActive(cameIn, later);
    const all = [there, used, cameIn];
    const remove = async (until: string) => {
      const res = await owner.post("/api/me/archived-sessions/delete", { sessionIds: all, until });
      expect(res.status).toBe(200);
      const answer = (await res.json()) as { done: number; kept?: string[] };
      return { ...answer, kept: answer.kept?.toSorted() };
    };
    const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
    await pause();
    expect(await (await archive(owner, { workspaceGroup: a, until: asOf })).json()).toEqual({
      done: 2,
      kept: [cameIn],
    });
    const deleted: string[] = [];
    t.deps.channels.get(userChannelKey(names.owner)).subscribe((evt) => {
      const event = evt.event === "server_event" ? (JSON.parse(evt.data) as ServerEvent) : null;
      if (event?.type === "session_deleted") deleted.push(event.sessionId);
    });

    expect(await remove(asOf)).toMatchObject({ done: 0, kept: all.toSorted() });
    expect(deleted).toEqual([]);

    await pause();
    const readAgain = await counted(a);
    await pause();
    const now = new Date().toISOString();
    for (const id of [used, cameIn]) t.deps.sessionsRepo.touchLastActive(id, now);
    expect(await remove(readAgain.asOf)).toMatchObject({
      done: 1,
      kept: [used, cameIn].toSorted(),
    });
    expect(all.map((id) => t.deps.sessionsRepo.findById(id) !== null)).toEqual([false, true, true]);
    expect(deleted).toEqual([there]);
  });
});

describe("GET /api/projects/:projectId/sessions/archive", () => {
  it("reads the count's time from the server's own clock", async () => {
    const ahead = () => new Date(Date.now() + 24 * 60 * 60_000);
    const t = await createTestApp({ now: ahead });
    try {
      const { cookie } = await provisionUser(t.app, "wsarch_ahead");
      const before = ahead().getTime();
      const res = await apiClient(t.app, cookie).get(
        "/api/projects/wsarch_ahead-default_project/sessions/archive?workspaceGroup=temp",
      );
      expect(res.status).toBe(200);
      const { asOf } = (await res.json()) as SessionsArchiveCount;
      expect(Date.parse(asOf)).toBeGreaterThanOrEqual(before);
    } finally {
      await t.cleanup();
    }
  });
});
