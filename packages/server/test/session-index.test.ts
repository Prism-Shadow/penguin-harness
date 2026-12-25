/**
 * Integration tests for the Session index: creation (default model / workspace
 * guard), listing (DB union Trace directory discovery), PATCH approval mode and
 * thinking level, and createdAt parsing.
 *
 * One app and one Project serve the file; each case works in an Agent of its own, which it
 * deletes on the way out.
 *
 * Scenarios:
 * - Given no default model, or a model with no usable credential, creating a Session is a 400
 *   with its own code; half a model reference is a 400, never completed for the caller.
 * - Given a configured model, a created Session gets a temporary Workspace inside its Agent,
 *   allow-all, a lastActiveAt equal to its creation stored on the row, and shows in the list;
 *   an explicit Workspace only has to exist.
 * - Given many rows, the list pages newest first, filters by Workspace group and by
 *   organization, and its counts stay whole-Agent; junk parameters are 400s. (A Session's
 *   source and the category filter built on it: session-source.test.ts.)
 * - Given order=activity, the list runs by last activity (equal stamps by id, code points), and
 *   a client that asks for no order keeps the creation order and its offsets.
 * - Given a before cursor, pages cover every row once; a row that runs mid-paging moves above
 *   the cursor and is neither repeated nor makes another row go missing; the cursor composes
 *   with the filters and leaves the totals whole-list; a cursor in the wrong form is a 400.
 * - Given an unmanaged Trace, the startup sweep adopts it once as a client:'cli' row.
 * - Given a client hint, 'cli' or 'web' is stored and listed; 'org' cannot be claimed.
 * - Given a PATCH, the answer is the row after the write; approval mode and thinking level
 *   persist; bad values are 400s. A title has its runs of whitespace stored as one space; a
 *   control or bidi-override character in it is a 400 that leaves the stored title as it
 *   was, while an emoji held together by a zero-width joiner is kept.
 * - Given a DELETE, the row and every Trace shard go and the list does not resurrect it; the
 *   Workspace directory stays.
 * - Given a Trace, the single GET names its latest shard; list rows do not.
 * - Given a goal, a malformed budget, an image-only objective or a file attachment is a 400.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionMeta, userText } from "@prismshadow/penguin-core";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/penguin-core";
import type {
  ProjectCreateResponse,
  SessionCreateResponse,
  SessionResponse,
  SessionsResponse,
} from "../src/api/types.js";
import { sessionIdCreatedAt } from "@prismshadow/penguin-library-session/session-service";
import { apiClient, createTestApp, provisionUser, writeTraceFile } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("session-index", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let projectId: string;
  /** The case's own Agent: every list here is one Agent's, so no case sees another's rows. */
  let agentId: string;
  let cases = 0;
  const base = () => `/api/projects/${projectId}/agents/${agentId}/sessions`;

  beforeAll(async () => {
    t = await createTestApp();
    const { cookie } = await provisionUser(t.app, "alice");
    api = apiClient(t.app, cookie);
    const created = (await (
      await api.post("/api/projects", { projectId: "alice-index", name: "test project" })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
  });
  afterAll(async () => {
    await t.cleanup();
  });
  beforeEach(async () => {
    agentId = `case_${++cases}`;
    expect((await api.post(`/api/projects/${projectId}/agents`, { agentId })).status).toBe(201);
  });
  afterEach(async () => {
    // Deleting the Agent takes its index rows and Traces with it, so a retried case starts
    // from nothing, the fixed session ids below included.
    await api.delete(`/api/projects/${projectId}/agents/${agentId}`);
  });

  async function configureModels(): Promise<void> {
    const res = await api.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "anthropic", modelId: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", modelId: "claude-sonnet-4-6", contextWindow: 128000 }],
    });
    expect(res.status).toBe(200);
  }

  it("creating a Session with no default model configured → 400 no_default_model", async () => {
    // A newly created Project comes with a default model preset: first replace
    // the whole table to clear it (omitting defaultModel + the original default
    // absent from models = removes default_model), then verify the
    // no-default-model error path.
    const cleared = await api.put(`/api/projects/${projectId}/models`, {
      models: [{ provider: "custom", modelId: "m-no-default" }],
    });
    expect(cleared.status).toBe(200);
    const res = await api.post(base(), {});
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("no_default_model");
  });

  it("creating a Session when the model has no usable credential → 400 model_credential_missing", async () => {
    // A model using the OpenAI protocol: the SDK requires a credential as soon as
    // the client is constructed. Clear the environment variable key so none is
    // available — the error must carry an **error code** (the frontend renders
    // localized text from the code, not by parsing the message text).
    const prev = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      await api.put(`/api/projects/${projectId}/models`, {
        defaultModel: { provider: "custom", modelId: "no-key-model" },
        models: [{ provider: "custom", modelId: "no-key-model", clientType: "openai" }],
      });
      // Refused before anything is sent: no request to the provider, so no network timeout or
      // retry stands between the first message and the error.
      const outbound = vi.spyOn(globalThis, "fetch");
      const res = await api.post(base(), {});
      expect(outbound).not.toHaveBeenCalled();
      outbound.mockRestore();
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("model_credential_missing");
      // The raw SDK message (littered with the env var name) must not leak.
      expect(body.error.message).not.toMatch(/OPENAI_API_KEY/);
      expect(body.error.message).toContain("no-key-model");
    } finally {
      if (prev !== undefined) process.env.OPENAI_API_KEY = prev;
    }
  });

  it("creating a Session: temporary Workspace by default, allow-all default, shows in the list", async () => {
    await configureModels();
    const res = await api.post(base(), {});
    expect(res.status).toBe(201);
    const { session } = (await res.json()) as SessionCreateResponse;
    expect(session.sessionId).toMatch(/^session-\d{4}-/);
    expect(session.modelId).toBe("claude-sonnet-4-6");
    expect(session.approvalMode).toBe("allow-all");
    expect(session.status).toBe("idle");
    expect(session.hasTrace).toBe(false);
    // The temporary Workspace lives inside this Agent's workspaces directory.
    expect(session.workspace).toContain(path.join(projectId, "agents", agentId, "workspaces"));

    const list = (await (await api.get(base())).json()) as SessionsResponse;
    expect(list.sessions.map((s) => s.sessionId)).toContain(session.sessionId);
  });

  it("SessionInfo carries lastActiveAt (ISO, = createdAt at creation) through create, list, and single GET", async () => {
    await configureModels();
    const res = await api.post(base(), {});
    expect(res.status).toBe(201);
    const { session } = (await res.json()) as SessionCreateResponse;
    expect(session.lastActiveAt).toBe(session.createdAt);
    expect(session.lastActiveAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    const list = (await (await api.get(base())).json()) as SessionsResponse;
    const listed = list.sessions.find((s) => s.sessionId === session.sessionId);
    expect(listed?.lastActiveAt).toBe(session.createdAt);

    const got = (await (
      await api.get(`/api/sessions/${session.sessionId}`)
    ).json()) as SessionResponse;
    expect(got.session.lastActiveAt).toBe(session.createdAt);

    // The real creation path must leave a stored cell, not just a value the read layer
    // computes: every mapped read coalesces to created_at, so a row written NULL would
    // answer all three assertions above identically.
    const stored = t.deps.db
      .prepare("SELECT last_active_at AS v FROM sessions WHERE session_id = ?")
      .get(session.sessionId) as { v: unknown } | undefined;
    expect(stored?.v).toBe(session.createdAt);
  });

  it("PATCH answers with the row as it stands after the write, not the pre-PATCH snapshot", async () => {
    await configureModels();
    const { session } = (await (await api.post(base(), {})).json()) as SessionCreateResponse;
    // Stand in for a run that advanced the stamp while the PATCH was in flight: the route
    // reads its row before awaiting, so without a re-read the response would carry — and
    // the web store would adopt — a value older than what is on disk.
    // A day past its creation, so the stamp moves forward whatever today's date is.
    const advanced = new Date(Date.parse(session.createdAt) + 86_400_000).toISOString();
    t.deps.sessionsRepo.touchLastActive(session.sessionId, advanced);
    const patched = (await (
      await api.patch(`/api/sessions/${session.sessionId}`, { title: "renamed" })
    ).json()) as SessionResponse;
    expect(patched.session.title).toBe("renamed");
    expect(patched.session.lastActiveAt).toBe(advanced);
  });

  it("list paging: limit/offset slice the newest-first list; absent params keep the full list; invalid values 400", async () => {
    await configureModels();
    // Three sessions with distinct createdAt ordering (insert directly for deterministic times).
    const mk = (n: number) => ({
      sessionId: `session-2026-07-0${n}-08-00-00-aaaa000${n}`,
      projectId,
      agentId,
      provider: "custom",
      modelId: "m-page",
      workspace: `/tmp/w-${n}`,
      approvalMode: "allow-all" as const,
      title: null,
      createdAt: `2026-07-0${n}T08:00:00.000Z`,
      lastActiveAt: `2026-07-0${n}T08:00:00.000Z`,
    });
    for (const n of [1, 2, 3]) t.deps.sessionsRepo.insert(mk(n));

    const ids = async (qs: string) => {
      const res = await api.get(`${base()}${qs}`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as SessionsResponse;
      return body.sessions.map((s) => s.sessionId);
    };
    const all = await ids("");
    expect(all).toEqual([mk(3).sessionId, mk(2).sessionId, mk(1).sessionId]); // newest first, unpaged
    expect(await ids("?limit=2")).toEqual(all.slice(0, 2));
    expect(await ids("?limit=2&offset=2")).toEqual(all.slice(2));
    expect(await ids("?limit=2&offset=9")).toEqual([]); // past the end: empty page, not an error
    // The sidebar's limit+1 trick: one extra row answers "has more" without an envelope change.
    expect((await ids("?limit=3")).length).toBe(3);

    for (const bad of ["?limit=0", "?limit=-1", "?limit=abc", "?limit=1001", "?offset=1"]) {
      expect((await api.get(`${base()}${bad}`)).status, bad).toBe(400);
    }
    expect((await api.get(`${base()}?limit=2&offset=-1`)).status).toBe(400);
  });

  it("searches the full authorized Agent list before paging, including children outside the sidebar categories", async () => {
    const oldest = "session-2026-07-01-00-00-00-dead0001";
    const second = "session-2026-07-02-00-00-00-dead0002";
    for (const [id, at] of [
      [oldest, "2026-07-01"],
      [second, "2026-07-02"],
    ] as const) {
      const stamp = at + "T00:00:00.000Z";
      t.deps.sessionsRepo.insert({
        sessionId: id,
        projectId,
        agentId,
        provider: "custom",
        modelId: "m1",
        workspace: "/work/past",
        title: "Prior child",
        approvalMode: "allow-all",
        hasTrace: true,
        createdAt: stamp,
        lastActiveAt: stamp,
      });
      await writeTraceFile(t.root, projectId, agentId, at, id, 1, [
        sessionMeta({
          session_id: id,
          provider: "custom",
          model_id: "m1",
          model_context_window: 1000,
          system_prompt: "",
          agent_state: "/tmp/a",
          workspace: "/work/past",
          source: "subagent",
        }),
      ]);
    }
    const get = async (query: string) =>
      ((await (await api.get(base() + query)).json()) as SessionsResponse).sessions;
    expect(
      (await get("?limit=1&order=activity&search=" + encodeURIComponent("PRIOR CHILD")))[0]
        ?.sessionId,
    ).toBe(second);
    expect((await get("?limit=1&order=activity&search=dead0001"))[0]).toMatchObject({
      sessionId: oldest,
      source: "subagent",
    });
    expect(await get("?limit=1&search=dead0001&category=active")).toHaveLength(0);
    expect(await get("?limit=1&search=dead0001&category=archived")).toHaveLength(0);
  });

  it("workspaceGroup pages one Workspace group's own stream, temporary workspaces as one group", async () => {
    // Rows are inserted straight into the index: the group filter reads the stored path, and
    // going through create() would only add realpath validation this has nothing to say about.
    const agentDir = `${t.root}/${projectId}/agents/${agentId}`;
    const seed = async (sessionId: string, workspace: string, createdAt: string) =>
      t.deps.sessionsRepo.insert({
        sessionId,
        projectId,
        agentId,
        provider: "custom",
        modelId: "m-x",
        workspace,
        approvalMode: "allow-all",
        title: null,
        createdAt,
        lastActiveAt: createdAt,
      });
    // Interleaved by creation time, so no single page of the Agent's whole stream can be
    // one group's page: alpha, beta and two single-use temporary workspaces.
    const alpha = "/tmp/ws-alpha";
    const beta = "/tmp/ws-beta";
    await seed("session-2026-07-03-09-00-00-aaaa0001", alpha, "2026-07-03T09:00:00.000Z");
    await seed("session-2026-07-03-09-01-00-bbbb0001", beta, "2026-07-03T09:01:00.000Z");
    await seed("session-2026-07-03-09-02-00-aaaa0002", alpha, "2026-07-03T09:02:00.000Z");
    await seed("session-2026-07-03-09-03-00-bbbb0002", beta, "2026-07-03T09:03:00.000Z");
    await seed(
      "session-2026-07-03-09-04-00-cccc0001",
      `${agentDir}/workspaces/tmp-0123abcd`,
      "2026-07-03T09:04:00.000Z",
    );
    await seed(
      "session-2026-07-03-09-05-00-cccc0002",
      `${agentDir}/workspaces/tmp-89abcdef`,
      "2026-07-03T09:05:00.000Z",
    );
    // The isolated Test Workspace an evaluation creates for one Case × Run: directly under
    // the Agent's workspaces/, named by the Skill.
    await seed(
      "session-2026-07-03-09-06-00-dddd0001",
      `${agentDir}/workspaces/eval-example-benchmark-case-1-run-1`,
      "2026-07-03T09:06:00.000Z",
    );

    const list = async (qs: string) => {
      const res = await api.get(`${base()}${qs}`);
      expect(res.status, qs).toBe(200);
      return (await res.json()) as SessionsResponse;
    };
    const ids = (body: SessionsResponse) => body.sessions.map((s) => s.sessionId);

    // A group's stream holds its rows and nobody else's.
    expect(ids(await list(`?category=active&workspaceGroup=${encodeURIComponent(alpha)}`))).toEqual(
      ["session-2026-07-03-09-02-00-aaaa0002", "session-2026-07-03-09-00-00-aaaa0001"],
    );
    expect(ids(await list(`?category=active&workspaceGroup=${encodeURIComponent(beta)}`))).toEqual([
      "session-2026-07-03-09-03-00-bbbb0002",
      "session-2026-07-03-09-01-00-bbbb0001",
    ]);

    // Every auto-created temporary Workspace is ONE group (they are single-use, so a group
    // per path would be one-session noise) — and so is every other directory directly under
    // the Agent's workspaces/, the evaluation Skill's Test Workspaces among them.
    expect(ids(await list("?category=active&workspaceGroup=temp"))).toEqual([
      "session-2026-07-03-09-06-00-dddd0001",
      "session-2026-07-03-09-05-00-cccc0002",
      "session-2026-07-03-09-04-00-cccc0001",
    ]);

    // Paging runs within the group: offset/limit walk that group's stream, not the Agent's.
    const first = await list(
      `?category=active&workspaceGroup=${encodeURIComponent(alpha)}&limit=1&offset=0`,
    );
    const second = await list(
      `?category=active&workspaceGroup=${encodeURIComponent(alpha)}&limit=1&offset=1`,
    );
    expect(ids(first)).toEqual(["session-2026-07-03-09-02-00-aaaa0002"]);
    expect(ids(second)).toEqual(["session-2026-07-03-09-00-00-aaaa0001"]);
    expect(
      (await list(`?category=active&workspaceGroup=${encodeURIComponent(alpha)}&limit=1&offset=2`))
        .sessions,
    ).toEqual([]);

    // A group nobody lives in is empty, not unfiltered.
    expect((await list("?category=active&workspaceGroup=/tmp/ws-nobody")).sessions).toEqual([]);

    // The counts stay whole-Agent under a group filter: the sidebar reads a group's share
    // from the per-Workspace breakdown, and the folder labels need the Agent's totals.
    const counted = await list(
      `?category=active&counts=1&workspaceGroup=${encodeURIComponent(alpha)}`,
    );
    expect(ids(counted)).toHaveLength(2);
    expect(counted.counts?.active).toBe(7);
    // Each path's newest Session rides with the counts: what places a Workspace group the
    // sidebar has loaded no rows of. Keyed by the stored path — the client merges the
    // temporary ones — and whole-Agent under the group filter, like the counts.
    expect(counted.workspaceLatest).toEqual({
      [alpha]: "2026-07-03T09:02:00.000Z",
      [beta]: "2026-07-03T09:03:00.000Z",
      [`${agentDir}/workspaces/tmp-0123abcd`]: "2026-07-03T09:04:00.000Z",
      [`${agentDir}/workspaces/tmp-89abcdef`]: "2026-07-03T09:05:00.000Z",
      [`${agentDir}/workspaces/eval-example-benchmark-case-1-run-1`]: "2026-07-03T09:06:00.000Z",
    });

    // An empty group name is rejected, never silently unfiltered.
    expect((await api.get(`${base()}?workspaceGroup=`)).status).toBe(400);
  });

  describe("order=activity and the before cursor", () => {
    /** Inserted straight into the index: the order reads only the stored stamps. */
    const seed = (
      sessionId: string,
      createdAt: string,
      lastActiveAt: string,
      workspace = "/tmp/ws-activity",
    ) =>
      t.deps.sessionsRepo.insert({
        sessionId,
        projectId,
        agentId,
        provider: "custom",
        modelId: "m-x",
        workspace,
        approvalMode: "allow-all",
        title: null,
        createdAt,
        lastActiveAt,
      });
    /** `n` rows whose stamps repeat in fours, so a page of ten ends inside a run of equal stamps. */
    const seedMany = (n: number) => {
      for (let i = 0; i < n; i++) {
        const stamp = `2026-08-0${1 + Math.floor(i / 4)}T10:00:00.000Z`;
        seed(`session-act-${String(i).padStart(2, "0")}`, stamp, stamp);
      }
    };
    const list = async (qs: string) => {
      const res = await api.get(`${base()}${qs}`);
      expect(res.status, qs).toBe(200);
      return (await res.json()) as SessionsResponse;
    };
    const ids = async (qs: string) => (await list(qs)).sessions.map((s) => s.sessionId);
    const cursor = (row: { lastActiveAt: string; sessionId: string }) =>
      encodeURIComponent(`${row.lastActiveAt},${row.sessionId}`);
    /**
     * The sidebar's walk: pages of `shown + 1` rows, each next page asked for below the last
     * SHOWN row (the overflow row only says there is more). Starts below `from` when given.
     */
    const pageThrough = async (
      shown: number,
      scope = "",
      from?: { lastActiveAt: string; sessionId: string },
    ) => {
      const pages: string[][] = [];
      let below = from;
      for (;;) {
        const qs = `?order=activity&limit=${shown + 1}${below ? `&before=${cursor(below)}` : ""}${scope}`;
        const rows = (await list(qs)).sessions;
        pages.push(rows.slice(0, shown).map((s) => s.sessionId));
        if (rows.length <= shown) return pages;
        below = rows[shown - 1];
      }
    };

    it("lists by last activity, equal stamps by id descending in code-point order, while no order keeps the creation order and its offsets", async () => {
      // Created first but run last: leads the activity order, trails the creation order.
      seed("session-act-old", "2026-07-01T08:00:00.000Z", "2026-07-09T08:00:00.000Z");
      // Equal stamps, ids differing only in case: code points put "a" (0x61) above "B" (0x42)
      // where locale collation puts B first. The client sorts the same rows itself, so the
      // server must not collate.
      seed("session-act-tie-B", "2026-07-02T08:00:00.000Z", "2026-07-06T08:00:00.000Z");
      seed("session-act-tie-a", "2026-07-03T08:00:00.000Z", "2026-07-06T08:00:00.000Z");
      seed("session-act-new", "2026-07-05T08:00:00.000Z", "2026-07-05T08:00:00.000Z");

      expect(await ids("?order=activity")).toEqual([
        "session-act-old",
        "session-act-tie-a",
        "session-act-tie-B",
        "session-act-new",
      ]);
      // A client that sends no order (every client before this one) gets the creation order and
      // its offset pages, unchanged.
      const created = [
        "session-act-new",
        "session-act-tie-a",
        "session-act-tie-B",
        "session-act-old",
      ];
      expect(await ids("")).toEqual(created);
      expect(await ids("?order=created")).toEqual(created);
      expect(await ids("?limit=2&offset=1")).toEqual(created.slice(1, 3));
      expect((await api.get(`${base()}?order=recent`)).status).toBe(400);
    });

    it("pages below the last shown row cover every row exactly once, the overflow row opening the next page", async () => {
      seedMany(25);
      const pages = await pageThrough(10);
      expect(pages.map((p) => p.length)).toEqual([10, 10, 5]);
      expect(pages.flat()).toEqual(await ids("?order=activity"));
    });

    it("a row that runs mid-paging moves above the cursor: the later pages neither repeat it nor skip another row", async () => {
      seedMany(25);
      const whole = await ids("?order=activity");
      const first = (await list("?order=activity&limit=11")).sessions.slice(0, 10);
      // A row on the third page runs now and rises above everything already shown.
      const moved = whole[20]!;
      t.deps.sessionsRepo.touchLastActive(moved, "2026-09-01T10:00:00.000Z");
      expect(await ids("?order=activity&limit=1")).toEqual([moved]);

      const later = await pageThrough(10, "", first.at(-1));
      expect([...first.map((s) => s.sessionId), ...later.flat()]).toEqual(
        whole.filter((id) => id !== moved),
      );
    });

    it("a cursor composes with category and workspaceGroup, while counts stay whole-list and each path keeps its newest creation", async () => {
      const alpha = "/tmp/ws-act-alpha";
      const beta = "/tmp/ws-act-beta";
      // alpha: four active rows and an archived one; beta: one row, created and run last.
      seed("session-act-a1", "2026-07-01T08:00:00.000Z", "2026-07-08T08:00:00.000Z", alpha);
      seed("session-act-a2", "2026-07-02T08:00:00.000Z", "2026-07-07T08:00:00.000Z", alpha);
      seed("session-act-a3", "2026-07-03T08:00:00.000Z", "2026-07-03T08:00:00.000Z", alpha);
      seed("session-act-a4", "2026-07-04T08:00:00.000Z", "2026-07-06T08:00:00.000Z", alpha);
      seed("session-act-a5", "2026-07-05T08:00:00.000Z", "2026-07-05T08:00:00.000Z", alpha);
      t.deps.sessionsRepo.setListing(["session-act-a5"], "archived", "2026-07-10T08:00:00.000Z");
      seed("session-act-b1", "2026-07-06T08:00:00.000Z", "2026-07-09T08:00:00.000Z", beta);

      const scope = `&category=active&workspaceGroup=${encodeURIComponent(alpha)}`;
      expect(await pageThrough(2, scope)).toEqual([
        ["session-act-a1", "session-act-a2"],
        ["session-act-a4", "session-act-a3"],
      ]);

      const below = cursor({
        lastActiveAt: "2026-07-07T08:00:00.000Z",
        sessionId: "session-act-a2",
      });
      const counted = await list(`?order=activity&limit=1&before=${below}&counts=1${scope}`);
      expect(counted.sessions.map((s) => s.sessionId)).toEqual(["session-act-a4"]);
      expect(counted.counts).toEqual({ active: 5, archived: 1 });
      expect(counted.workspaceCounts?.[alpha]).toEqual({ active: 4, archived: 1 });
      // Groups are still placed by their newest CREATION, not by the walk's first row.
      expect(counted.workspaceLatest).toEqual({
        [alpha]: "2026-07-05T08:00:00.000Z",
        [beta]: "2026-07-06T08:00:00.000Z",
      });
    });

    it("a cursor outside order=activity, beside an offset, without a limit, or malformed is a 400", async () => {
      const ok = cursor({ lastActiveAt: "2026-07-01T08:00:00.000Z", sessionId: "session-x" });
      const stamp = encodeURIComponent("2026-07-01T08:00:00.000Z");
      for (const qs of [
        `?before=${ok}&limit=2`,
        `?order=created&before=${ok}&limit=2`,
        `?order=activity&before=${ok}&limit=2&offset=0`,
        `?order=activity&before=${ok}`,
        "?order=activity&limit=2&before=",
        `?order=activity&limit=2&before=${stamp}`,
        `?order=activity&limit=2&before=${stamp}%2C`,
        "?order=activity&limit=2&before=yesterday%2Csession-x",
        `?order=activity&limit=2&before=${stamp}%2C..%2Fsession-x`,
      ]) {
        const res = await api.get(`${base()}${qs}`);
        expect(res.status, qs).toBe(400);
        expect(((await res.json()) as { error: { code: string } }).error.code, qs).toBe(
          "bad_request",
        );
      }
    });
  });

  it("half a model reference is 400: the missing half is never inferred", async () => {
    await configureModels();
    // Only modelId: even though it names the one configured model, the provider is never
    // filled in for the caller — a reference is submitted as a pair or not at all.
    const onlyModel = await api.post(base(), { modelId: "claude-sonnet-4-6" });
    expect(onlyModel.status).toBe(400);
    const onlyProvider = await api.post(base(), { provider: "anthropic" });
    expect(onlyProvider.status).toBe(400);
    // The complete pair works, and so does omitting both (Project default).
    expect(
      (await api.post(base(), { provider: "anthropic", modelId: "claude-sonnet-4-6" })).status,
    ).toBe(201);
    expect((await api.post(base(), {})).status).toBe(201);
  });

  it("an explicit Workspace only needs to exist; it may live outside the Project directory", async () => {
    await configureModels();
    const inside = path.join(t.root, "projects", projectId, "my-workdir");
    await fs.mkdir(inside, { recursive: true });
    const ok = await api.post(base(), { workspace: inside });
    expect(ok.status).toBe(201);
    const { session } = (await ok.json()) as SessionCreateResponse;
    expect(session.workspace).toBe(await fs.realpath(inside));

    // An existing directory outside the Project directory is likewise allowed (reachability is left to file permissions).
    const outside = path.join(t.root, "not-a-project");
    await fs.mkdir(outside, { recursive: true });
    const okOutside = await api.post(base(), { workspace: outside });
    expect(okOutside.status).toBe(201);

    // A nonexistent directory is still 400 (not auto-created).
    expect(
      (await api.post(base(), { workspace: path.join(t.root, "projects", projectId, "ghost") }))
        .status,
    ).toBe(400);
  });

  it("startup adoption sweep: an unmanaged Trace becomes a client:'cli' row, and lists serve it from the DB", async () => {
    await configureModels();
    const discovered = "session-2026-07-01-08-30-00-deadbeef";
    const meta: SessionMetaPayload = {
      session_id: discovered,
      model_id: "cli-model",
      provider: "custom",
      model_context_window: 1000,
      system_prompt: "",
      agent_state: "/tmp/a",
      workspace: "/tmp/cli-workspace",
      source: "user",
    };
    await writeTraceFile(t.root, projectId, agentId, "2026-07-01", discovered, 1, [
      sessionMeta(meta),
      userText("cli session"),
    ]);

    // Lists are DB-only (#139 — no Trace-directory scanning per request): before the
    // sweep runs, the unmanaged Trace is neither listed nor reachable.
    const before = (await (await api.get(base())).json()) as SessionsResponse;
    expect(before.sessions.find((s) => s.sessionId === discovered)).toBeUndefined();
    expect((await api.get(`/api/sessions/${discovered}`)).status).toBe(404);

    // The boot-time sweep (fired at platform create; called directly here) adopts it.
    const adopted = await t.deps.sessionService.adoptUnmanagedTraceSessions();
    expect(adopted).toBe(1);
    const list = (await (await api.get(base())).json()) as SessionsResponse;
    const found = list.sessions.find((s) => s.sessionId === discovered);
    expect(found).toBeDefined();
    expect(found!.modelId).toBe("cli-model");
    expect(found!.workspace).toBe("/tmp/cli-workspace");
    expect(found!.approvalMode).toBe("allow-all");
    expect(found!.hasTrace).toBe(true);
    expect(found!.createdAt).toBe(sessionIdCreatedAt(discovered));
    expect(t.deps.sessionsRepo.findById(discovered)!.client).toBe("cli");

    // Counts include the adopted row, the deep link works, and a re-run adopts nothing new.
    const after = (await (await api.get(`${base()}?counts=1`)).json()) as SessionsResponse;
    expect(after.counts!.active).toBe(1);
    expect((await api.get(`/api/sessions/${discovered}`)).status).toBe(200);
    expect(await t.deps.sessionService.adoptUnmanagedTraceSessions()).toBe(0);
  });

  it("create stores the client hint: 'cli' when sent, 'web' by default, junk 400s; lists carry both", async () => {
    await configureModels();
    const fromCli = (await (
      await api.post(base(), { client: "cli" })
    ).json()) as SessionCreateResponse;
    const fromWeb = (await (await api.post(base(), {})).json()) as SessionCreateResponse;
    expect(t.deps.sessionsRepo.findById(fromCli.session.sessionId)!.client).toBe("cli");
    expect(t.deps.sessionsRepo.findById(fromWeb.session.sessionId)!.client).toBe("web");
    expect((await api.post(base(), { client: "carrier-pigeon" })).status).toBe(400);
    // "org" is the organization runtime's own marker: it calls SessionService directly, so
    // no request may claim it and hide its Session from development mode's list.
    expect((await api.post(base(), { client: "org" })).status).toBe(400);
    const list = (await (await api.get(base())).json()) as SessionsResponse;
    const ids = list.sessions.map((s) => s.sessionId);
    expect(ids).toContain(fromCli.session.sessionId);
    expect(ids).toContain(fromWeb.session.sessionId);
    // The DTO carries the stamp, which is what the two modes' lists partition on.
    expect(list.sessions.find((s) => s.sessionId === fromCli.session.sessionId)!.client).toBe(
      "cli",
    );
    expect(fromWeb.session.client).toBe("web");
  });

  it("an organization's session carries client: 'org' through the list and the single GET", async () => {
    const deskSession = "session-2026-07-03-09-00-00-0abc0002";
    t.deps.sessionsRepo.insert({
      sessionId: deskSession,
      projectId,
      agentId,
      provider: "custom",
      modelId: "m-desk",
      workspace: "/tmp/w-desk",
      approvalMode: "allow-all",
      title: null,
      client: "org",
      createdAt: "2026-07-03T09:00:00.000Z",
      lastActiveAt: "2026-07-03T09:00:00.000Z",
    });
    const list = (await (await api.get(base())).json()) as SessionsResponse;
    expect(list.sessions.find((s) => s.sessionId === deskSession)!.client).toBe("org");
    const one = (await (await api.get(`/api/sessions/${deskSession}`)).json()) as SessionResponse;
    expect(one.session.client).toBe("org");
    // A row that predates the column says nothing rather than claiming a client.
    const legacyId = "session-2026-07-03-10-00-00-0abc0003";
    t.deps.sessionsRepo.insert({
      sessionId: legacyId,
      projectId,
      agentId,
      provider: "custom",
      modelId: "m-legacy",
      workspace: "/tmp/w-legacy",
      approvalMode: "allow-all",
      title: null,
      createdAt: "2026-07-03T10:00:00.000Z",
      lastActiveAt: "2026-07-03T10:00:00.000Z",
    });
    const again = (await (await api.get(base())).json()) as SessionsResponse;
    expect(again.sessions.find((s) => s.sessionId === legacyId)!.client).toBeUndefined();
  });

  it("legacy rows without a client marker stay visible by default (grandfathered as web)", async () => {
    const legacy = "session-2026-07-02-09-00-00-0abc0001";
    t.deps.sessionsRepo.insert({
      sessionId: legacy,
      projectId,
      agentId,
      provider: "custom",
      modelId: "m-legacy",
      workspace: "/tmp/w-legacy",
      approvalMode: "allow-all",
      title: null,
      createdAt: "2026-07-02T09:00:00.000Z",
      lastActiveAt: "2026-07-02T09:00:00.000Z",
    });
    const list = (await (await api.get(base())).json()) as SessionsResponse;
    expect(list.sessions.find((s) => s.sessionId === legacy)).toBeDefined();
  });

  it("DELETE Session: clears the index row and every Trace shard; the list doesn't resurrect it; re-delete 404", async () => {
    await configureModels();
    const { session } = (await (await api.post(base(), {})).json()) as SessionCreateResponse;
    const sessionId = session.sessionId;
    // Create a Trace spanning multiple dated shards: deletion must clear all of
    // them, or the listing's directory discovery would resurrect the session.
    const meta: SessionMetaPayload = {
      session_id: sessionId,
      model_id: "anthropic/claude-sonnet-4-6",
      provider: "custom",
      model_context_window: 1000,
      system_prompt: "",
      agent_state: "/tmp/a",
      workspace: session.workspace,
      source: "user",
    };
    const f1 = await writeTraceFile(t.root, projectId, agentId, "2026-07-01", sessionId, 1, [
      sessionMeta(meta),
      userText("round one"),
    ]);
    const f2 = await writeTraceFile(t.root, projectId, agentId, "2026-07-02", sessionId, 2, [
      sessionMeta(meta),
      userText("round two"),
    ]);

    const del = await api.delete(`/api/sessions/${sessionId}`);
    expect(del.status).toBe(204);

    await expect(fs.stat(f1)).rejects.toThrow();
    await expect(fs.stat(f2)).rejects.toThrow();

    const list = (await (await api.get(base())).json()) as SessionsResponse;
    expect(list.sessions.map((s) => s.sessionId)).not.toContain(sessionId);
    expect((await api.delete(`/api/sessions/${sessionId}`)).status).toBe(404);
    expect((await api.get(`/api/sessions/${sessionId}`)).status).toBe(404);
  });

  it("DELETE Session: the Workspace directory is not removed (user-supplied directories must survive)", async () => {
    await configureModels();
    const inside = path.join(t.root, "projects", projectId, "keep-me");
    await fs.mkdir(inside, { recursive: true });
    const { session } = (await (
      await api.post(base(), { workspace: inside })
    ).json()) as SessionCreateResponse;

    expect((await api.delete(`/api/sessions/${session.sessionId}`)).status).toBe(204);
    expect((await fs.stat(inside)).isDirectory()).toBe(true);
  });

  it("the list is sorted by createdAt descending", async () => {
    await configureModels();
    const older = "session-2020-01-01-00-00-00-00000001";
    await writeTraceFile(t.root, projectId, agentId, "2020-01-01", older, 1, [
      sessionMeta({
        session_id: older,
        model_id: "m",
        provider: "custom",
        model_context_window: 1,
        system_prompt: "",
        agent_state: "/a",
        workspace: "/w",
        source: "user",
      }),
    ]);
    const created = (await (await api.post(base(), {})).json()) as SessionCreateResponse;
    await t.deps.sessionService.adoptUnmanagedTraceSessions();
    const list = (await (await api.get(base())).json()) as SessionsResponse;
    expect(list.sessions[0]!.sessionId).toBe(created.session.sessionId);
    expect(list.sessions[list.sessions.length - 1]!.sessionId).toBe(older);
  });

  it("orgId marks organization sessions on the list and the single GET; ordinary rows carry none", async () => {
    await configureModels();
    const create = async () =>
      ((await (await api.post(base(), {})).json()) as SessionCreateResponse).session.sessionId;
    const deskSession = await create();
    const ticketSession = await create();
    const plainSession = await create();
    // The organization caches are the source: a desk row for the employee, a ticket row for
    // a session contributing to one of the organization's tickets.
    t.deps.orgCacheRepo.syncDeskSessions(projectId, "acme", [
      { sessionId: deskSession, agentId: "acme_ceo", current: true },
    ]);
    t.deps.orgCacheRepo.addTicketSession(
      projectId,
      "acme",
      "2026-09-02-site",
      ticketSession,
      "acme_dev",
    );

    const list = (await (await api.get(base())).json()) as SessionsResponse;
    const orgIdOf = (sessionId: string) =>
      list.sessions.find((s) => s.sessionId === sessionId)?.orgId;
    expect(orgIdOf(deskSession)).toBe("acme");
    expect(orgIdOf(ticketSession)).toBe("acme");
    expect(orgIdOf(plainSession)).toBeUndefined();

    for (const [sessionId, orgId] of [
      [deskSession, "acme"],
      [ticketSession, "acme"],
      [plainSession, undefined],
    ] as const) {
      const got = (await (await api.get(`/api/sessions/${sessionId}`)).json()) as SessionResponse;
      expect(got.session.orgId).toBe(orgId);
    }
  });

  it("excludeOrg=1 serves the user's own rows only: an organization's Sessions leave the page, the totals, the Workspace breakdown and its stamps together", async () => {
    await configureModels();
    const own = ((await (await api.post(base(), {})).json()) as SessionCreateResponse).session
      .sessionId;
    // A desk session, stamped at creation — and newer than every own row, so it would head
    // the unfiltered stream. A ticket session the organization caches name but the reconcile
    // pass has not stamped yet: the same predicate must catch it through `orgId`.
    const desk = "session-2027-01-01-09-00-00-0abc0011";
    const ticket = "session-2027-01-01-09-30-00-0abc0012";
    // Stamped a day ahead of now, so they stay the newest rows whatever today's date is.
    const deskAt = new Date(Date.now() + 86_400_000).toISOString();
    const ticketAt = new Date(Date.now() + 86_400_000 + 30 * 60_000).toISOString();
    for (const [sessionId, createdAt, client] of [
      [desk, deskAt, "org"],
      [ticket, ticketAt, undefined],
    ] as const) {
      t.deps.sessionsRepo.insert({
        sessionId,
        projectId,
        agentId,
        provider: "custom",
        modelId: "m-org",
        workspace: "/tmp/w-org",
        approvalMode: "allow-all",
        title: null,
        ...(client !== undefined ? { client } : {}),
        createdAt,
        lastActiveAt: createdAt,
      });
    }
    t.deps.orgCacheRepo.addTicketSession(projectId, "acme", "2026-09-02-site", ticket, agentId);
    const list = async (qs: string) => {
      const res = await api.get(`${base()}${qs}`);
      expect(res.status, qs).toBe(200);
      return (await res.json()) as SessionsResponse;
    };
    const ids = (body: SessionsResponse) => body.sessions.map((s) => s.sessionId);

    // Without the flag the plain list serves every row. A counted list already leaves the desk
    // out — a Session the organization runtime opened is a company Session, in no category —
    // but not the ticket session the stamp has not reached: that one is the flag's to drop.
    expect(ids(await list(""))).toEqual([ticket, desk, own]);
    const full = await list("?counts=1");
    expect(ids(full)).toEqual([ticket, own]);
    expect(full.counts!.active).toBe(2);
    expect(full.workspaceCounts!["/tmp/w-org"]!.active).toBe(1);
    expect(full.workspaceLatest!["/tmp/w-org"]).toBe(ticketAt);

    // With it, the organization's rows are gone from every part of the answer at once — a
    // total or a stamp that still counted them would conjure their Workspace as a group.
    const mine = await list("?counts=1&excludeOrg=1");
    expect(ids(mine)).toEqual([own]);
    expect(mine.counts!.active).toBe(1);
    expect(mine.workspaceCounts!["/tmp/w-org"]).toBeUndefined();
    expect(mine.workspaceLatest!["/tmp/w-org"]).toBeUndefined();
    // Paging and the category filter walk the filtered stream: the first own row is the
    // first row, not the third.
    expect(ids(await list("?excludeOrg=1&limit=1&offset=0"))).toEqual([own]);
    expect(ids(await list("?excludeOrg=1&category=active&limit=1&offset=0"))).toEqual([own]);
    expect(ids(await list("?excludeOrg=1&limit=1&offset=1"))).toEqual([]);

    expect((await api.get(`${base()}?excludeOrg=yes`)).status).toBe(400);
  });

  it("sessionIdPrefix serves only the rows whose id starts it, before paging, and refuses what no session id could start with", async () => {
    await configureModels();
    const created = ((await (await api.post(base(), {})).json()) as SessionCreateResponse).session
      .sessionId;
    // A second row that shares only the `session-` head, seeded straight into the index and
    // older than the created one, so paging an unfiltered stream would not even reach it.
    const other = "session-2020-01-01-00-00-00-0prefix2";
    t.deps.sessionsRepo.insert({
      sessionId: other,
      projectId,
      agentId,
      provider: "custom",
      modelId: "m-x",
      workspace: "/tmp/w-prefix",
      approvalMode: "allow-all",
      title: null,
      createdAt: "2020-01-01T00:00:00.000Z",
      lastActiveAt: "2020-01-01T00:00:00.000Z",
    });
    const list = async (qs: string) => {
      const res = await api.get(`${base()}${qs}`);
      return { status: res.status, body: (await res.json()) as SessionsResponse };
    };
    const ids = (body: SessionsResponse) => body.sessions.map((s) => s.sessionId);

    // The created session's own head — the head every completion query starts from — answers
    // both rows; a longer prefix narrows to one, and paging applies within the filter.
    expect(ids((await list("?sessionIdPrefix=session-")).body)).toEqual([created, other]);
    expect(ids((await list(`?sessionIdPrefix=${created.slice(0, 24)}`)).body)).toEqual([created]);
    expect(ids((await list("?sessionIdPrefix=session-&limit=1&offset=1")).body)).toEqual([other]);
    // A prefix no session id can start with, or one past the length cap, is a 400 that read
    // nothing — never an empty page dressed up as an answer.
    expect((await list("?sessionIdPrefix=history")).status).toBe(400);
    expect((await list(`?sessionIdPrefix=session-${"x".repeat(65)}`)).status).toBe(400);
  });

  it("sessionIdPrefix serves trace-only Sessions the index holds no row for (head facts, deduplicated, page-bounded)", async () => {
    await configureModels();
    const created = ((await (await api.post(base(), {})).json()) as SessionCreateResponse).session
      .sessionId;
    // Two traces on disk, the boot adoption intentionally not run: only the trace heads name
    // them — the shape a Session wears between adoption runs, with its trace file on disk and
    // no active session row behind it (the single GET answers 404 just the same).
    const userOrphan = "session-2026-10-31-22-26-00-9a000001";
    const cliOrphan = "session-2026-10-31-22-26-00-9b000002";
    for (const [sessionId, source] of [
      [userOrphan, "user"],
      [cliOrphan, "cli"],
    ] as const) {
      await writeTraceFile(t.root, projectId, agentId, "2026-10-31", sessionId, 1, [
        sessionMeta({
          session_id: sessionId,
          model_id: "m",
          provider: "custom",
          model_context_window: 1,
          system_prompt: "",
          agent_state: "/a",
          workspace: "/w",
          source,
        }),
      ]);
    }
    const list = async (qs: string) => {
      const res = await api.get(`${base()}${qs}`);
      expect(res.status, qs).toBe(200);
      return (await res.json()) as SessionsResponse;
    };
    const ids = (body: SessionsResponse) => body.sessions.map((s) => s.sessionId);

    // An exact prefix names a trace-only Session no index row backs; the head's source decides
    // the listing rule: the user's conversation reads active, the program's reads archived
    // until kept — and the pseudo row reports the trace it was read from.
    const users = await list(`?sessionIdPrefix=${userOrphan}`);
    expect(ids(users)).toEqual([userOrphan]);
    expect(users.sessions[0]).toMatchObject({ hasTrace: true, archived: false });
    const clis = await list(`?sessionIdPrefix=${cliOrphan}`);
    expect(ids(clis)).toEqual([cliOrphan]);
    expect(clis.sessions[0]).toMatchObject({ hasTrace: true, archived: true });

    // The head answer rides alongside the index rows, never instead of them, and never twice:
    // the whole stream stays free of one id twice.
    const whole = await list("?sessionIdPrefix=session-");
    expect(ids(whole)).toEqual(expect.arrayContaining([created, cliOrphan, userOrphan]));
    expect(new Set(ids(whole)).size).toBe(ids(whole).length);

    // A page the index rows fill leaves no room for the trace-only rows: the asked page size
    // bounds the whole answer.
    const bounded = await list(`?sessionIdPrefix=session-2026-10-31&limit=1`);
    expect(ids(bounded)).toHaveLength(1);
    expect(ids(bounded)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^session-2026-10-31-22-26-00-9/)!]),
    );

    // Once the adoption has registered the row, the index answer wins and the pseudo row is
    // not duplicated on top of it.
    await t.deps.sessionService.adoptUnmanagedTraceSessions();
    const adopted = await list(`?sessionIdPrefix=${userOrphan}`);
    expect(ids(adopted)).toEqual([userOrphan]);
  });

  it("PATCH approval mode persists and reads back", async () => {
    await configureModels();
    const { session } = (await (await api.post(base(), {})).json()) as SessionCreateResponse;
    // Change from the default allow-all to a different mode, to confirm it's actually persisted.
    const patched = await api.patch(`/api/sessions/${session.sessionId}`, {
      approvalMode: "always-ask",
    });
    expect(patched.status).toBe(200);
    const got = (await (
      await api.get(`/api/sessions/${session.sessionId}`)
    ).json()) as SessionResponse;
    expect(got.session.approvalMode).toBe("always-ask");
    // An invalid mode returns 400.
    expect(
      (await api.patch(`/api/sessions/${session.sessionId}`, { approvalMode: "sometimes" })).status,
    ).toBe(400);
  });

  // Every stored level is explicit: a Session created without one stores the Agent's level as
  // it applies on the Session's model, and a later Agent edit leaves it where it is.
  it("a new Session stores the Agent's level as it applies on its model", async () => {
    const model = { provider: "deepseek", modelId: "deepseek-v4-pro" };
    expect(
      (
        await api.put(`/api/projects/${projectId}/models`, {
          defaultModel: model,
          models: [{ ...model, apiKey: "sk-test" }],
        })
      ).status,
    ).toBe(200);
    const agentConfig = `/api/projects/${projectId}/agents/${agentId}/config`;
    const setAgentLevel = async (thinkingLevel: string) =>
      expect((await api.put(agentConfig, { config: { model: { thinkingLevel } } })).status).toBe(
        200,
      );
    await setAgentLevel("medium");
    const created = await api.post(base(), {});
    expect(created.status, await created.clone().text()).toBe(201);
    const { session } = (await created.json()) as SessionCreateResponse;
    // DeepSeek V4 Pro lists none / low / high / max: a request at medium runs at high.
    expect(session.thinkingLevel).toBe("high");
    await setAgentLevel("low");
    const got = (await (
      await api.get(`/api/sessions/${session.sessionId}`)
    ).json()) as SessionResponse;
    expect(got.session.thinkingLevel).toBe("high");
  });

  it("PATCH thinking level pins it on the Session and reads back (survives a reload)", async () => {
    await configureModels();
    const { session } = (await (await api.post(base(), {})).json()) as SessionCreateResponse;
    // A new Session already holds a level: the one it was created at.
    expect(session.thinkingLevel).toBeDefined();
    const patched = await api.patch(`/api/sessions/${session.sessionId}`, {
      thinkingLevel: "high",
    });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as SessionResponse).session.thinkingLevel).toBe("high");
    // Read back through a fresh GET — this is what a page reload sees.
    const got = (await (
      await api.get(`/api/sessions/${session.sessionId}`)
    ).json()) as SessionResponse;
    expect(got.session.thinkingLevel).toBe("high");
    // An invalid level returns 400, and an empty body still reports nothing to update.
    expect(
      (await api.patch(`/api/sessions/${session.sessionId}`, { thinkingLevel: "ultra" })).status,
    ).toBe(400);
    expect((await api.patch(`/api/sessions/${session.sessionId}`, {})).status).toBe(400);
  });

  describe("PATCH title", () => {
    async function namedSession(): Promise<string> {
      await configureModels();
      const { session } = (await (await api.post(base(), {})).json()) as SessionCreateResponse;
      const res = await api.patch(`/api/sessions/${session.sessionId}`, { title: "Before" });
      expect(res.status).toBe(200);
      return session.sessionId;
    }
    const storedTitle = async (sessionId: string) =>
      ((await (await api.get(`/api/sessions/${sessionId}`)).json()) as SessionResponse).session
        .title;

    it("stores runs of whitespace, newlines and tabs included, as one space", async () => {
      const sessionId = await namedSession();
      const res = await api.patch(`/api/sessions/${sessionId}`, {
        title: "  Q3\n\trelease   prep  ",
      });
      expect(res.status).toBe(200);
      expect(await storedTitle(sessionId)).toBe("Q3 release prep");
    });

    it.each([
      ["an ANSI escape", "\x1b[2Jfake prompt"],
      ["a bell", "ding\x07"],
      ["a right-to-left override", "invoice\u202Etxt.exe"],
      ["a directional isolate", "\u2066isolated\u2069"],
    ])("refuses %s with 400 invalid_title and keeps the stored title", async (_case, title) => {
      const sessionId = await namedSession();
      const res = await api.patch(`/api/sessions/${sessionId}`, { title });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_title");
      expect(await storedTitle(sessionId)).toBe("Before");
    });

    it("keeps an emoji sequence held together by a zero-width joiner", async () => {
      const sessionId = await namedSession();
      const title = "Pairing \u{1F469}\u200D\u{1F4BB}";
      expect((await api.patch(`/api/sessions/${sessionId}`, { title })).status).toBe(200);
      expect(await storedTitle(sessionId)).toBe(title);
    });
  });

  it("insertOrIgnore is idempotent: concurrent first discovery of one Session doesn't throw on the UNIQUE constraint", async () => {
    const createdAt = new Date().toISOString();
    const row = {
      sessionId: "session-2026-07-02-00-00-00-11223344",
      projectId,
      agentId,
      modelId: "cli-model",
      provider: "custom",
      workspace: "/tmp/w",
      approvalMode: "always-ask" as const,
      title: null,
      createdAt,
      lastActiveAt: createdAt,
    };
    t.deps.sessionsRepo.insertOrIgnore(row);
    // A second insert with different fields for the same id: silently ignored, no throw, first-inserted value is kept.
    expect(() =>
      t.deps.sessionsRepo.insertOrIgnore({ ...row, modelId: "other-model" }),
    ).not.toThrow();
    expect(t.deps.sessionsRepo.findById(row.sessionId)!.modelId).toBe("cli-model");
  });

  it("sessionIdCreatedAt: invalid formats return null", () => {
    expect(sessionIdCreatedAt("session-2026-07-01-08-30-00-deadbeef")).toBe(
      new Date(2026, 6, 1, 8, 30, 0).toISOString(),
    );
    expect(sessionIdCreatedAt("not-a-session")).toBeNull();
  });

  it("single-session GET exposes tracePath (the LATEST shard); absent without a trace; list rows omit it", async () => {
    await configureModels();
    const res = await api.post(base(), {});
    const { session } = (await res.json()) as SessionCreateResponse;
    // No trace yet: no tracePath.
    const before = (await (
      await api.get(`/api/sessions/${session.sessionId}`)
    ).json()) as SessionResponse;
    expect(before.session.tracePath).toBeUndefined();

    const meta: SessionMetaPayload = {
      session_id: session.sessionId,
      model_id: session.modelId,
      provider: session.provider,
      model_context_window: 128000,
      system_prompt: "",
      agent_state: "/tmp/a",
      workspace: session.workspace,
      source: "user",
    };
    await writeTraceFile(t.root, projectId, agentId, "2026-07-02", session.sessionId, 1, [
      sessionMeta(meta),
      userText("a"),
    ]);
    await writeTraceFile(t.root, projectId, agentId, "2026-07-03", session.sessionId, 2, [
      sessionMeta(meta),
      userText("b"),
    ]);
    const after = (await (
      await api.get(`/api/sessions/${session.sessionId}`)
    ).json()) as SessionResponse;
    // The /model switch block hands this to the model: it must point at the latest shard.
    expect(after.session.tracePath?.endsWith(`${session.sessionId}_002.jsonl`)).toBe(true);
    // List rows omit it (locating it would cost a directory walk per row).
    const list = (await (await api.get(base())).json()) as SessionsResponse;
    expect(list.sessions.find((s) => s.sessionId === session.sessionId)?.tracePath).toBeUndefined();
  });

  it("rejects a malformed goal.budget with 400", async () => {
    await configureModels();
    const res = await api.post(base(), {});
    const { session } = (await res.json()) as SessionCreateResponse;
    for (const budget of ["500k", 0, -2, 1.5]) {
      const bad = await api.post(`/api/sessions/${session.sessionId}/tasks`, {
        input: [{ type: "text", text: "objective" }],
        goal: { budget },
      });
      expect(bad.status).toBe(400);
    }
    // An image alone states no goal: the objective is re-injected as text every round.
    const imageOnly = await api.post(`/api/sessions/${session.sessionId}/tasks`, {
      input: [{ type: "image_url", imageUrl: "data:image/png;base64,aGk=" }],
      goal: {},
    });
    expect(imageOnly.status).toBe(400);
    // With text alongside them the images are fine: they reach the manager, and core folds
    // them into the objective as path lines from there. startGoal stands in for the run so
    // the assertion is about validation alone — a real goal loop would still be settling
    // after the test closed its database.
    const started: AmspRecord[][] = [];
    vi.spyOn(t.deps.manager, "startGoal").mockImplementation(async (sessionId, args) => {
      started.push(args.messages);
      return { sessionId };
    });
    const withText = await api.post(`/api/sessions/${session.sessionId}/tasks`, {
      input: [
        { type: "text", text: "objective" },
        { type: "image_url", imageUrl: "data:image/png;base64,aGk=" },
      ],
      goal: {},
    });
    expect(withText.status).toBe(202);
    // The user's own messages verbatim (the manager appends the plugin's round-1 protocol
    // message behind them).
    expect(started[0]?.map((m) => (m.payload as { type: string }).type)).toEqual([
      "text",
      "image_url",
    ]);
    // A file attachment is the one input a goal cannot take, images notwithstanding: nothing
    // folds it into the objective every round re-injects, so it is refused before any upload
    // is written to disk (startGoal is never reached).
    const withFile = await api.post(`/api/sessions/${session.sessionId}/tasks`, {
      input: [
        { type: "text", text: "objective" },
        {
          type: "file",
          fileName: "report.pdf",
          dataUrl: `data:application/pdf;base64,${Buffer.from("PDF-BYTES").toString("base64")}`,
        },
      ],
      goal: {},
    });
    expect(withFile.status).toBe(400);
    expect(started).toHaveLength(1);
  });
});
