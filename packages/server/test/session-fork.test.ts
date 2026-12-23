/**
 * Forking a Session at one of its replies (POST /api/sessions/:id/fork).
 *
 * - A fork copies the history through the selected reply, snapshots the scratchpad, rewrites
 *   the local attachment markers to its own copy, and outlives the source's deletion.
 * - A fork is a person's conversation (`user`), whatever kind its source was: a fork of a
 *   `penguin run` (`cli`) Session lists as `user` and its Trace head records `user`.
 * - Forks of one source share a persistent number sequence, whatever reply they start from; a
 *   source with no title forks under a readable numbered fallback.
 * - A fork that fails after its row was committed removes the row and the cloned files.
 * - A fork the disk has no room for is refused with `disk_full` and leaves no files.
 * - A fork that fails for another reason does not keep the next one from being made.
 * - Given when the reply was written, a position that has another reply by now is refused.
 * - A user message, an intermediate assistant segment and a hidden compaction summary are not
 *   fork points; a running source is a 409 task_in_progress.
 * - A missing scratchpad forks as empty, and deleting the fork leaves the source intact.
 * - Deleting a fork takes the subagent Sessions it spawned; the ones its copied history names
 *   are its source's, and stay.
 * - Completed earlier shards are cloned and the selected one cut, with stable positions on a
 *   tail page.
 * - A Trace with Task records is cut after the selected Task's task_end, before the next Task's
 *   task_begin: the fork never ends on an unclosed Task.
 * - A compaction summary's hand-off file paths and the Trace file its block names are rewritten
 *   to the fork's scratchpad copy and the fork's copy of the file (a shard past `_999.jsonl`
 *   too); a quoted tool call's JSON arguments (a hand-off note quotes the last turn; a Windows
 *   path's backslashes doubled) are rewritten too.
 * - An in-session switch's Trace handoff is rewritten to name the fork and the fork's copy of the
 *   file it points at.
 * - A compaction that handed off carries the hand-off on its end: in the fork it names the fork's
 *   copies too, and still reads the same as the text the fork's next file opens with.
 * - Concurrent forks get unique Sessions and never overwrite the source.
 * - A user without Project access is not told the endpoint exists.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  imageUrlMessage,
  modelVisiblePath,
  requestBegin,
  requestEnd,
  parseTraceLines,
  scratchpadDir,
  sessionMeta,
  sessionUpdate,
  subagentEvent,
  taskBegin,
  taskEnd,
  tokenUsage,
  tracesDir,
  userText,
} from "@prismshadow/penguin-core";
import {
  buildContextSummaryText,
  buildModelSwitchMessage,
  parseInPlaceModelSwitch,
  transcribeToolCall,
  transcribeToolCallOutput,
} from "@prismshadow/amsp/markers";
import type { AmspRecord, SessionMetaPayload, TokenCounts } from "@prismshadow/penguin-core";
import type {
  MessagesResponse,
  ProjectCreateResponse,
  SessionForkResponse,
} from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser, writeTraceFile, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { RuntimeSession } from "@prismshadow/penguin-library-platform/session-manager";
import { rewriteSummaryPaths } from "../src/services/trace-service.js";
import { fakeSession } from "./fixtures/session.js";

const SID = "session-2026-08-14-10-00-00-aabbcc01";

function counts(total: number): TokenCounts {
  return { cache_read: 0, cache_write: 0, output: total, total };
}

function at(timestamp: string, message: AmspRecord): AmspRecord {
  return { ...message, timestamp };
}

function parkingFakeSession(sessionId: string, until: Promise<void>): RuntimeSession {
  return fakeSession(sessionId, {
    async *run() {
      await until;
      yield assistantText("done");
    },
  });
}

describe("session fork", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let projectId: string;
  let workspace: string;

  beforeEach(async () => {
    t = await createTestApp();
    const { cookie } = await provisionUser(t.app, "fork_owner");
    api = apiClient(t.app, cookie);
    const project = (await (
      await api.post("/api/projects", { projectId: "fork_owner-fork", name: "Fork project" })
    ).json()) as ProjectCreateResponse;
    projectId = project.project.projectId;
    workspace = path.join(t.root, "fork-workspace");
    await fs.mkdir(workspace, { recursive: true });
  });

  afterEach(async () => {
    await t.cleanup();
  });

  async function seedSource(): Promise<{ scratch: string; image: Buffer; row: SessionRow }> {
    const scratch = path.join(scratchpadDir(t.root, projectId, "default_agent"), SID);
    await fs.mkdir(scratch, { recursive: true });
    const image = Buffer.from("89504e470d0a1a0a", "hex");
    await fs.writeFile(path.join(scratch, "photo.png"), image);
    await fs.writeFile(path.join(scratch, "report.txt"), "source attachment", "utf8");
    await fs.mkdir(path.join(scratch, "truncated-tool-output"), { recursive: true });
    await fs.writeFile(
      path.join(scratch, "truncated-tool-output", "recovery.txt"),
      "recovery",
      "utf8",
    );

    const row: SessionRow = {
      sessionId: SID,
      projectId,
      agentId: "default_agent",
      provider: "custom",
      modelId: "fork-model",
      workspace,
      approvalMode: "always-ask",
      title: "Attachment discussion",
      client: "web",
      hasTrace: true,
      lastActiveAt: "2026-08-14T10:01:00.000Z",
      createdAt: "2026-08-14T10:00:00.000Z",
    };
    t.deps.sessionsRepo.insert(row);
    const meta: SessionMetaPayload = {
      session_id: SID,
      provider: "custom",
      model_id: "fork-model",
      model_context_window: 10_000,
      system_prompt: `Session ${SID}; scratchpad ${modelVisiblePath(scratch)}`,
      agent_state: path.join(
        t.root,
        "projects",
        projectId,
        "agents",
        "default_agent",
        "agent_state",
      ),
      workspace,
      source: "cli",
    };
    await writeTraceFile(t.root, projectId, "default_agent", "2026-08-14", SID, 1, [
      at("2026-08-14T10:00:00.000Z", sessionMeta(meta)),
      at(
        "2026-08-14T10:00:01.000Z",
        userText(
          [
            "inspect these",
            `[attached image: ${modelVisiblePath(path.join(scratch, "photo.png"))}]`,
            `[attached file: ${modelVisiblePath(path.join(scratch, "report.txt"))}]`,
            "[attached image: https://example.com/remote.png]",
            "[attached file: /tmp/user-shaped-marker.txt]",
          ].join("\n"),
        ),
      ),
      at("2026-08-14T10:00:01.100Z", imageUrlMessage("data:image/png;base64,aW5saW5l")),
      at("2026-08-14T10:00:02.000Z", requestBegin()),
      at("2026-08-14T10:00:03.000Z", assistantText("first answer")),
      at("2026-08-14T10:00:04.000Z", requestEnd("completed")),
      at("2026-08-14T10:00:04.100Z", tokenUsage(counts(100), counts(100))),
      at("2026-08-14T10:01:01.000Z", userText("later question")),
      at("2026-08-14T10:01:02.000Z", requestBegin()),
      at("2026-08-14T10:01:03.000Z", assistantText("later answer")),
      at("2026-08-14T10:01:04.000Z", requestEnd("completed")),
      at("2026-08-14T10:01:04.100Z", tokenUsage(counts(200), counts(100))),
    ]);
    return { scratch, image, row };
  }

  it("forks through the selected reply, snapshots scratchpad, rewrites local markers, and survives source deletion", async () => {
    const { image } = await seedSource();
    expect((await api.patch(`/api/sessions/${SID}`, { archived: true })).status).toBe(200);
    const history = (await (
      await api.get(`/api/sessions/${SID}/messages`)
    ).json()) as MessagesResponse;
    const selected = history.messages.find(
      (message) => (message.payload as { text?: string }).text === "first answer",
    );
    expect(selected?.tracePosition).toEqual({ fileIndex: 1, ordinal: 4 });

    const response = await api.post(`/api/sessions/${SID}/fork`, {
      position: selected!.tracePosition,
    });
    expect(response.status).toBe(201);
    const { session } = (await response.json()) as SessionForkResponse;
    expect(session.sessionId).not.toBe(SID);
    expect(session).toMatchObject({
      provider: "custom",
      modelId: "fork-model",
      workspace,
      approvalMode: "always-ask",
      title: "Attachment discussion (1)",
      archived: false,
      hasTrace: true,
    });
    expect(session.source).toBe("user");

    const forked = (await (
      await api.get(`/api/sessions/${session.sessionId}/messages`)
    ).json()) as MessagesResponse;
    const texts = forked.messages
      .map((message) => (message.payload as { text?: string }).text)
      .filter((text): text is string => text !== undefined);
    expect(texts).toContain("first answer");
    expect(texts).not.toContain("later question");
    expect(texts).not.toContain("later answer");
    const forkUser = texts.find((text) => text.startsWith("inspect these"))!;
    expect(forkUser).toContain(`/scratchpad/${session.sessionId}/photo.png`);
    expect(forkUser).toContain(`/scratchpad/${session.sessionId}/report.txt`);
    expect(forkUser).toContain("https://example.com/remote.png");
    expect(forkUser).toContain("[attached file: /tmp/user-shaped-marker.txt]");
    expect(
      forked.messages.some(
        (message) =>
          (message.payload as { image_url?: string }).image_url ===
          "data:image/png;base64,aW5saW5l",
      ),
    ).toBe(true);
    const forkMeta = forked.messages.find((message) => message.type === "session_meta");
    expect((forkMeta?.payload as SessionMetaPayload).session_id).toBe(session.sessionId);
    expect((forkMeta?.payload as SessionMetaPayload).system_prompt).toContain(session.sessionId);
    expect((forkMeta?.payload as SessionMetaPayload).system_prompt).not.toContain(SID);
    // The head records what the fork is, so a restart reads it the same way.
    expect((forkMeta?.payload as SessionMetaPayload).source).toBe("user");

    const forkScratch = path.join(
      scratchpadDir(t.root, projectId, "default_agent"),
      session.sessionId,
    );
    expect(await fs.readFile(path.join(forkScratch, "report.txt"), "utf8")).toBe(
      "source attachment",
    );
    expect(
      await fs.readFile(path.join(forkScratch, "truncated-tool-output", "recovery.txt"), "utf8"),
    ).toBe("recovery");
    expect(
      Buffer.from(
        await (
          await api.get(`/api/sessions/${session.sessionId}/scratchpad/photo.png`)
        ).arrayBuffer(),
      ),
    ).toEqual(image);

    const disposableResponse = await api.post(`/api/sessions/${SID}/fork`, {
      position: selected!.tracePosition,
    });
    expect(disposableResponse.status).toBe(201);
    const disposable = (await disposableResponse.json()) as SessionForkResponse;
    expect(disposable.session.title).toBe("Attachment discussion (2)");
    expect((await api.delete(`/api/sessions/${disposable.session.sessionId}`)).status).toBe(204);
    expect(
      await fs.readFile(
        path.join(scratchpadDir(t.root, projectId, "default_agent"), SID, "report.txt"),
        "utf8",
      ),
    ).toBe("source attachment");

    expect((await api.delete(`/api/sessions/${SID}`)).status).toBe(204);
    expect(
      Buffer.from(
        await (
          await api.get(`/api/sessions/${session.sessionId}/scratchpad/photo.png`)
        ).arrayBuffer(),
      ),
    ).toEqual(image);
    expect((await api.get(`/api/sessions/${session.sessionId}`)).status).toBe(200);
  });

  it("cuts a Trace with Task records after the selected Task's task_end, before the next Task's task_begin", async () => {
    await seedSource();
    const file = path.join(
      tracesDir(t.root, projectId, "default_agent"),
      "2026-08-14",
      `${SID}_001.jsonl`,
    );
    const [meta, ...records] = parseTraceLines(await fs.readFile(file, "utf8"));
    const later = records.findIndex(
      (m) => (m.payload as { text?: string }).text === "later question",
    );
    await fs.writeFile(
      file,
      [
        meta!,
        taskBegin(),
        ...records.slice(0, later),
        taskEnd(),
        taskBegin(),
        ...records.slice(later),
        taskEnd(),
      ]
        .map((m) => JSON.stringify(m))
        .join("\n") + "\n",
      "utf8",
    );
    const history = (await (
      await api.get(`/api/sessions/${SID}/messages`)
    ).json()) as MessagesResponse;
    const selected = history.messages.find(
      (message) => (message.payload as { text?: string }).text === "first answer",
    );

    const position = selected!.tracePosition;
    const atMs = Date.parse(selected!.timestamp);
    const other = await api.post(`/api/sessions/${SID}/fork`, { position, atMs: atMs - 1 });
    expect(other.status).toBe(400);
    expect(await other.json()).toMatchObject({ error: { code: "invalid_fork_position" } });

    const response = await api.post(`/api/sessions/${SID}/fork`, { position, atMs });
    expect(response.status).toBe(201);
    const { session } = (await response.json()) as SessionForkResponse;

    const forked = parseTraceLines(
      await fs.readFile(
        path.join(
          tracesDir(t.root, projectId, "default_agent"),
          "2026-08-14",
          `${session.sessionId}_001.jsonl`,
        ),
        "utf8",
      ),
    );
    const kinds = forked.map((m) => (m.payload as { type?: string }).type);
    expect(kinds.at(-1)).toBe("task_end");
    expect(kinds.filter((k) => k === "task_begin")).toHaveLength(1);
  });

  it("the last reply before a switch can be forked: the cut stops at the switch's session_update, and the fork runs on the model of the context it copies", async () => {
    await seedSource();
    const file = path.join(
      tracesDir(t.root, projectId, "default_agent"),
      "2026-08-14",
      `${SID}_001.jsonl`,
    );
    // The source then switched away from a model it could no longer reach: no compaction, the
    // target recorded behind the last reply, the next file not opened yet.
    await fs.appendFile(
      file,
      JSON.stringify(
        at(
          "2026-08-14T11:00:00.000Z",
          sessionUpdate({ provider: "custom", model_id: "fork-model-b" }),
        ),
      ) + "\n",
      "utf8",
    );
    const history = (await (
      await api.get(`/api/sessions/${SID}/messages`)
    ).json()) as MessagesResponse;
    const selected = history.messages.find(
      (message) => (message.payload as { text?: string }).text === "later answer",
    );

    const response = await api.post(`/api/sessions/${SID}/fork`, {
      position: selected!.tracePosition,
    });
    expect(response.status).toBe(201);
    const { session } = (await response.json()) as SessionForkResponse;
    expect(session).toMatchObject({ provider: "custom", modelId: "fork-model" });
    const forked = parseTraceLines(
      await fs.readFile(
        path.join(
          tracesDir(t.root, projectId, "default_agent"),
          "2026-08-14",
          `${session.sessionId}_001.jsonl`,
        ),
        "utf8",
      ),
    );
    expect(forked.map((m) => (m.payload as { type?: string }).type)).not.toContain(
      "session_update",
    );
  });

  it("shares one persistent number sequence across different reply positions", async () => {
    await seedSource();

    const first = (await (
      await api.post(`/api/sessions/${SID}/fork`, {
        position: { fileIndex: 1, ordinal: 4 },
      })
    ).json()) as SessionForkResponse;
    const second = (await (
      await api.post(`/api/sessions/${SID}/fork`, {
        position: { fileIndex: 1, ordinal: 9 },
      })
    ).json()) as SessionForkResponse;
    expect(first.session.title).toBe("Attachment discussion (1)");
    expect(second.session.title).toBe("Attachment discussion (2)");

    expect((await api.delete(`/api/sessions/${first.session.sessionId}`)).status).toBe(204);
    const third = (await (
      await api.post(`/api/sessions/${SID}/fork`, {
        position: { fileIndex: 1, ordinal: 4 },
      })
    ).json()) as SessionForkResponse;
    expect(third.session.title).toBe("Attachment discussion (3)");
  });

  it("uses a readable numbered fallback when the source has no title", async () => {
    await seedSource();
    t.deps.db.prepare("UPDATE sessions SET title = NULL WHERE session_id = ?").run(SID);

    const response = await api.post(`/api/sessions/${SID}/fork`, {
      position: { fileIndex: 1, ordinal: 4 },
    });
    expect(response.status).toBe(201);
    const { session } = (await response.json()) as SessionForkResponse;
    expect(session.title).toBe("(1)");
  });

  it("leaves the database ready for the next fork when one fails", async () => {
    await seedSource();
    const { sessionsRepo } = t.deps;
    const row = sessionsRepo.findById(SID)!;
    expect(() => sessionsRepo.insertFork("session-unknown", row)).toThrow("not found");

    const next = await api.post(`/api/sessions/${SID}/fork`, {
      position: { fileIndex: 1, ordinal: 4 },
    });
    expect(next.status).toBe(201);
  });

  it("names a full disk, and leaves nothing of the fork it refused", async () => {
    await seedSource();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { db } = t.deps;
    // A title longer than the room left in the database's last page: the copy's row has it too.
    db.prepare("UPDATE sessions SET title = ? WHERE session_id = ?").run("t".repeat(50_000), SID);
    const fork = () =>
      api.post(`/api/sessions/${SID}/fork`, { position: { fileIndex: 1, ordinal: 4 } });
    const folder = path.join(tracesDir(t.root, projectId, "default_agent"), "2026-08-14");
    const before = await fs.readdir(folder);
    db.exec("PRAGMA max_page_count = 1");
    const refused = await fork();
    expect(refused.status).toBe(507);
    expect(await refused.json()).toMatchObject({ error: { code: "disk_full" } });
    expect(await fs.readdir(folder)).toEqual(before);

    db.exec("PRAGMA max_page_count = 1000000");
    const done = await fork();
    expect(done.status).toBe(201);
    expect(((await done.json()) as SessionForkResponse).session.title).toMatch(/ \(1\)$/);
  });

  it("removes the committed fork row and cloned files when response shaping fails", async () => {
    await seedSource();
    const toInfo = vi
      .spyOn(t.deps.sessionService, "toInfo")
      .mockRejectedValueOnce(new Error("response shaping failed"));

    const response = await api.post(`/api/sessions/${SID}/fork`, {
      position: { fileIndex: 1, ordinal: 4 },
    });
    expect(response.status).toBe(500);

    const forkRow = toInfo.mock.calls[0]?.[0];
    expect(forkRow).toBeDefined();
    expect(t.deps.sessionsRepo.findById(forkRow!.sessionId)).toBeNull();
    await expect(
      fs.stat(path.join(scratchpadDir(t.root, projectId, "default_agent"), forkRow!.sessionId)),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(
      await fs.readdir(path.join(tracesDir(t.root, projectId, "default_agent"), "2026-08-14")),
    ).toEqual([`${SID}_001.jsonl`]);

    // The allocation remains consumed so a transient failure cannot make a number mean
    // two different forks over time.
    toInfo.mockRestore();
    const retry = (await (
      await api.post(`/api/sessions/${SID}/fork`, {
        position: { fileIndex: 1, ordinal: 4 },
      })
    ).json()) as SessionForkResponse;
    expect(retry.session.title).toBe("Attachment discussion (2)");
  });

  it("rejects a user-message coordinate rather than cutting an unsafe prefix", async () => {
    await seedSource();
    const response = await api.post(`/api/sessions/${SID}/fork`, {
      position: { fileIndex: 1, ordinal: 1 },
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "invalid_fork_position",
    );
  });

  it("returns 409 while the source Session is running", async () => {
    const { row } = await seedSource();
    let release = () => {};
    const parked = new Promise<void>((resolve) => {
      release = resolve;
    });
    t.deps.manager.adopt(row, parkingFakeSession(SID, parked));
    await api.post(`/api/sessions/${SID}/tasks`, { input: [{ type: "text", text: "busy" }] });
    await waitFor(() => t.deps.manager.statusOf(SID) === "running");

    const response = await api.post(`/api/sessions/${SID}/fork`, {
      position: { fileIndex: 1, ordinal: 4 },
    });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "task_in_progress",
    );

    release();
    await waitFor(() => t.deps.manager.statusOf(SID) === "idle");
  });

  it("treats a missing scratchpad as empty and deleting the fork leaves the source intact", async () => {
    const { scratch } = await seedSource();
    await fs.rm(scratch, { recursive: true, force: true });

    const response = await api.post(`/api/sessions/${SID}/fork`, {
      position: { fileIndex: 1, ordinal: 4 },
    });
    expect(response.status).toBe(201);
    const { session } = (await response.json()) as SessionForkResponse;
    expect((await api.delete(`/api/sessions/${session.sessionId}`)).status).toBe(204);

    const source = (await (
      await api.get(`/api/sessions/${SID}/messages`)
    ).json()) as MessagesResponse;
    expect(
      source.messages.some(
        (message) => (message.payload as { text?: string }).text === "later answer",
      ),
    ).toBe(true);
    expect((await api.get(`/api/sessions/${SID}`)).status).toBe(200);
  });

  it("deleting a fork takes the subagent Sessions it spawned and leaves the ones its source spawned", async () => {
    const source = "session-2026-08-14-11-00-00-aabbcc02";
    const sourceChild = "session-2026-08-14-11-00-02-cccc0001";
    const forkChild = "session-2026-08-14-11-30-00-cccc0002";
    const day = "2026-08-14";
    const meta = (sessionId: string, from: SessionMetaPayload["source"]): SessionMetaPayload => ({
      session_id: sessionId,
      provider: "custom",
      model_id: "fork-model",
      model_context_window: 10_000,
      system_prompt: `Session ${sessionId}`,
      agent_state: path.join(
        t.root,
        "projects",
        projectId,
        "agents",
        "default_agent",
        "agent_state",
      ),
      workspace,
      source: from,
    });
    const seedRow = (sessionId: string, createdAt: string) =>
      t.deps.sessionsRepo.insert({
        sessionId,
        projectId,
        agentId: "default_agent",
        provider: "custom",
        modelId: "fork-model",
        workspace,
        approvalMode: "allow-all",
        title: null,
        client: "web",
        hasTrace: true,
        lastActiveAt: createdAt,
        createdAt,
      });
    const seedChild = async (sessionId: string, createdAt: string) => {
      seedRow(sessionId, createdAt);
      await writeTraceFile(t.root, projectId, "default_agent", day, sessionId, 1, [
        at(createdAt, sessionMeta(meta(sessionId, "subagent"))),
        at(createdAt, userText("look it up")),
        at(createdAt, assistantText(`found by ${sessionId}`)),
      ]);
    };
    // The source delegates to a subagent before the reply the fork is cut at, so the fork's
    // copy of the history carries the source's pointer to that child.
    seedRow(source, "2026-08-14T11:00:00.000Z");
    await writeTraceFile(t.root, projectId, "default_agent", day, source, 1, [
      at("2026-08-14T11:00:00.000Z", sessionMeta(meta(source, "user"))),
      at("2026-08-14T11:00:01.000Z", userText("delegate the lookup")),
      at("2026-08-14T11:00:02.000Z", requestBegin()),
      at("2026-08-14T11:00:02.500Z", subagentEvent(sourceChild)),
      at("2026-08-14T11:00:03.000Z", assistantText("delegated answer")),
      at("2026-08-14T11:00:04.000Z", requestEnd("completed")),
    ]);
    await seedChild(sourceChild, "2026-08-14T11:00:02.500Z");

    const response = await api.post(`/api/sessions/${source}/fork`, {
      position: { fileIndex: 1, ordinal: 4 },
    });
    expect(response.status).toBe(201);
    const fork = ((await response.json()) as SessionForkResponse).session.sessionId;
    // The fork then delegates on its own.
    const later = new Date(Date.now() + 1000).toISOString();
    await fs.appendFile(
      path.join(tracesDir(t.root, projectId, "default_agent"), day, `${fork}_001.jsonl`),
      [
        at(later, userText("delegate another")),
        at(later, requestBegin()),
        at(later, subagentEvent(forkChild)),
        at(later, assistantText("second answer")),
        at(later, requestEnd("completed")),
      ]
        .map((message) => JSON.stringify(message))
        .join("\n") + "\n",
      "utf8",
    );
    await seedChild(forkChild, later);

    expect((await api.delete(`/api/sessions/${fork}`)).status).toBe(204);

    expect(t.deps.sessionsRepo.findById(forkChild)).toBeNull();
    expect(t.deps.sessionsRepo.findById(sourceChild)).not.toBeNull();
    // The source still shows its subagent's conversation.
    const history = (await (
      await api.get(`/api/sessions/${source}/messages`)
    ).json()) as MessagesResponse;
    expect(
      history.messages.some(
        (message) =>
          message.origin?.[0] === sourceChild &&
          (message.payload as { text?: string }).text === `found by ${sourceChild}`,
      ),
    ).toBe(true);
  });

  it("clones completed earlier shards, cuts the selected shard, and exposes stable positions on a tail page", async () => {
    const { scratch } = await seedSource();
    const meta: SessionMetaPayload = {
      session_id: SID,
      provider: "custom",
      model_id: "fork-model",
      model_context_window: 10_000,
      system_prompt: `Session ${SID}; scratchpad ${modelVisiblePath(scratch)}`,
      agent_state: path.join(
        t.root,
        "projects",
        projectId,
        "agents",
        "default_agent",
        "agent_state",
      ),
      workspace,
      source: "user",
    };
    const compaction = [
      at(
        "2026-08-14T10:01:05.000Z",
        compactionBegin({ reason: "context", mode: "summarize", context: 500, turns: 2 }),
      ),
      at("2026-08-14T10:01:05.100Z", requestBegin()),
      at("2026-08-14T10:01:05.200Z", assistantText("[summary]summary[/summary]")),
      at("2026-08-14T10:01:05.300Z", requestEnd("completed")),
      at(
        "2026-08-14T10:01:05.400Z",
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      ),
    ];
    await fs.appendFile(
      path.join(tracesDir(t.root, projectId, "default_agent"), "2026-08-14", `${SID}_001.jsonl`),
      compaction.map((message) => JSON.stringify(message)).join("\n") + "\n",
      "utf8",
    );
    await writeTraceFile(t.root, projectId, "default_agent", "2026-08-14", SID, 2, [
      at("2026-08-14T10:01:05.000Z", sessionMeta(meta)),
      at("2026-08-14T10:01:06.000Z", userText("[context_summary]\nsummary\n[/context_summary]")),
      at("2026-08-14T10:01:07.000Z", userText("after compaction")),
      at("2026-08-14T10:01:08.000Z", requestBegin()),
      at("2026-08-14T10:01:09.000Z", assistantText("fork shard two")),
      at("2026-08-14T10:01:10.000Z", requestEnd("completed")),
      at("2026-08-14T10:01:10.100Z", tokenUsage(counts(300), counts(100))),
      at("2026-08-14T10:02:00.000Z", userText("excluded shard tail")),
    ]);

    const tail = (await (
      await api.get(`/api/sessions/${SID}/messages?tailLimit=2`)
    ).json()) as MessagesResponse;
    const selected = tail.messages.find(
      (message) => (message.payload as { text?: string }).text === "fork shard two",
    );
    expect(selected?.tracePosition).toEqual({ fileIndex: 2, ordinal: 4 });
    // The window starts partway into shard two: the page says which model that context is on.
    expect(tail.page?.contextModel).toEqual({ provider: meta.provider, modelId: meta.model_id });

    const response = await api.post(`/api/sessions/${SID}/fork`, {
      position: selected!.tracePosition,
    });
    expect(response.status).toBe(201);
    const { session } = (await response.json()) as SessionForkResponse;
    const forked = (await (
      await api.get(`/api/sessions/${session.sessionId}/messages`)
    ).json()) as MessagesResponse;
    const metas = forked.messages.filter((message) => message.type === "session_meta");
    expect(metas).toHaveLength(2);
    expect(
      metas.every(
        (message) => (message.payload as SessionMetaPayload).session_id === session.sessionId,
      ),
    ).toBe(true);
    expect(
      forked.messages.some(
        (message) => (message.payload as { text?: string }).text === "first answer",
      ),
    ).toBe(true);
    expect(
      forked.messages.some(
        (message) => (message.payload as { text?: string }).text === "fork shard two",
      ),
    ).toBe(true);
    expect(
      forked.messages.some(
        (message) => (message.payload as { text?: string }).text === "excluded shard tail",
      ),
    ).toBe(false);
  });

  it("rejects an intermediate assistant segment and a hidden compaction summary", async () => {
    await seedSource();
    const meta: SessionMetaPayload = {
      session_id: SID,
      provider: "custom",
      model_id: "fork-model",
      model_context_window: 10_000,
      system_prompt: `Session ${SID}`,
      agent_state: path.join(
        t.root,
        "projects",
        projectId,
        "agents",
        "default_agent",
        "agent_state",
      ),
      workspace,
      source: "user",
    };
    await writeTraceFile(t.root, projectId, "default_agent", "2026-08-15", SID, 2, [
      at("2026-08-15T10:00:00.000Z", sessionMeta(meta)),
      at("2026-08-15T10:00:01.000Z", userText("tool task")),
      at("2026-08-15T10:00:02.000Z", requestBegin()),
      at("2026-08-15T10:00:03.000Z", assistantText("intermediate")),
      at("2026-08-15T10:00:04.000Z", requestEnd("completed")),
      at("2026-08-15T10:00:05.000Z", requestBegin()),
      at("2026-08-15T10:00:06.000Z", assistantText("final")),
      at("2026-08-15T10:00:07.000Z", requestEnd("completed")),
      at(
        "2026-08-15T10:00:08.000Z",
        compactionBegin({ reason: "context", mode: "summarize", context: 500, turns: 1 }),
      ),
      at("2026-08-15T10:00:09.000Z", requestBegin()),
      at("2026-08-15T10:00:10.000Z", assistantText("[summary]hidden[/summary]")),
      at("2026-08-15T10:00:11.000Z", requestEnd("completed")),
      at(
        "2026-08-15T10:00:12.000Z",
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      ),
    ]);

    for (const ordinal of [3, 10]) {
      const response = await api.post(`/api/sessions/${SID}/fork`, {
        position: { fileIndex: 2, ordinal },
      });
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "invalid_fork_position",
      );
    }

    const beforeCompaction = await api.post(`/api/sessions/${SID}/fork`, {
      position: { fileIndex: 2, ordinal: 6 },
    });
    expect(beforeCompaction.status).toBe(201);
    const { session } = (await beforeCompaction.json()) as SessionForkResponse;
    const forked = (await (
      await api.get(`/api/sessions/${session.sessionId}/messages`)
    ).json()) as MessagesResponse;
    expect(
      forked.messages.some(
        (message) =>
          message.type === "event_msg" &&
          (message.payload as { type?: string }).type === "compaction_begin",
      ),
    ).toBe(false);
  });

  it("a fork's model is the one of the shard it is cut in, not the model the source runs on now", async () => {
    const { scratch } = await seedSource();
    // The source switched models: shard 1 closes with the switch's plain manual pair, shard 2
    // opens headed by the new model's session_meta, and the source's row already carries it.
    const nextModel = { provider: "custom", model_id: "fork-model-b" };
    const closing = [
      at(
        "2026-08-14T10:01:05.000Z",
        compactionBegin({ reason: "manual", mode: "summarize", context: 500, turns: 2 }),
      ),
      at("2026-08-14T10:01:05.100Z", requestBegin()),
      at("2026-08-14T10:01:05.200Z", assistantText("[summary]summary[/summary]")),
      at("2026-08-14T10:01:05.300Z", requestEnd("completed")),
      at(
        "2026-08-14T10:01:05.400Z",
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
      ),
    ];
    await fs.appendFile(
      path.join(tracesDir(t.root, projectId, "default_agent"), "2026-08-14", `${SID}_001.jsonl`),
      closing.map((message) => JSON.stringify(message)).join("\n") + "\n",
      "utf8",
    );
    const metaB: SessionMetaPayload = {
      session_id: SID,
      provider: nextModel.provider,
      model_id: nextModel.model_id,
      model_context_window: 20_000,
      system_prompt: `Session ${SID}; scratchpad ${modelVisiblePath(scratch)}`,
      agent_state: path.join(
        t.root,
        "projects",
        projectId,
        "agents",
        "default_agent",
        "agent_state",
      ),
      workspace,
      source: "user",
    };
    await writeTraceFile(t.root, projectId, "default_agent", "2026-08-14", SID, 2, [
      at("2026-08-14T10:01:05.000Z", sessionMeta(metaB)),
      at("2026-08-14T10:01:06.000Z", userText("[context_summary]\nsummary\n[/context_summary]")),
      at("2026-08-14T10:01:07.000Z", userText("on the new model")),
      at("2026-08-14T10:01:08.000Z", requestBegin()),
      at("2026-08-14T10:01:09.000Z", assistantText("answered on b")),
      at("2026-08-14T10:01:10.000Z", requestEnd("completed")),
      at("2026-08-14T10:01:10.100Z", tokenUsage(counts(300), counts(100))),
    ]);
    t.deps.sessionsRepo.updateModel(SID, nextModel.provider, nextModel.model_id);

    // Cut in shard 2: the fork resumes on the model that answered there.
    const onB = (await (
      await api.post(`/api/sessions/${SID}/fork`, { position: { fileIndex: 2, ordinal: 4 } })
    ).json()) as SessionForkResponse;
    expect(onB.session).toMatchObject({ provider: "custom", modelId: "fork-model-b" });
    // Cut in shard 1: the fork resumes on shard 1's model, although the source has moved on.
    const onA = (await (
      await api.post(`/api/sessions/${SID}/fork`, { position: { fileIndex: 1, ordinal: 4 } })
    ).json()) as SessionForkResponse;
    expect(onA.session).toMatchObject({ provider: "custom", modelId: "fork-model" });
    expect(t.deps.sessionsRepo.findById(onA.session.sessionId)).toMatchObject({
      provider: "custom",
      modelId: "fork-model",
    });
  });

  it("a compaction summary's hand-off files and Trace file name the fork's copies, so the fork reads its own", async () => {
    const { scratch } = await seedSource();
    await fs.mkdir(path.join(scratch, "handoff"), { recursive: true });
    await fs.writeFile(path.join(scratch, "handoff", "plan.md"), "the plan", "utf8");
    const sourceFile = path.join(
      tracesDir(t.root, projectId, "default_agent"),
      "2026-08-14",
      `${SID}_001.jsonl`,
    );
    // Shard 1 ends on the compaction that wrote the hand-off file; shard 2 opens with its summary.
    await fs.appendFile(
      sourceFile,
      [
        at(
          "2026-08-14T10:01:05.000Z",
          compactionBegin({ reason: "context", mode: "summarize", context: 500, turns: 2 }),
        ),
        at("2026-08-14T10:01:05.100Z", requestBegin()),
        at("2026-08-14T10:01:05.200Z", assistantText("[summary]see the plan[/summary]")),
        at("2026-08-14T10:01:05.300Z", requestEnd("completed")),
        at(
          "2026-08-14T10:01:05.400Z",
          compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        ),
      ]
        .map((message) => JSON.stringify(message))
        .join("\n") + "\n",
      "utf8",
    );
    const plan = modelVisiblePath(path.join(scratch, "handoff", "plan.md"));
    const summary = buildContextSummaryText(`## Files\n${plan}: the release plan`, sourceFile);
    await writeTraceFile(t.root, projectId, "default_agent", "2026-08-14", SID, 2, [
      at(
        "2026-08-14T10:01:05.000Z",
        sessionMeta({
          session_id: SID,
          provider: "custom",
          model_id: "fork-model",
          model_context_window: 10_000,
          system_prompt: `Session ${SID}; scratchpad ${modelVisiblePath(scratch)}`,
          agent_state: path.join(
            t.root,
            "projects",
            projectId,
            "agents",
            "default_agent",
            "agent_state",
          ),
          workspace,
          source: "user",
        }),
      ),
      at("2026-08-14T10:01:06.000Z", userText(summary)),
      at("2026-08-14T10:01:07.000Z", userText("after compaction")),
      at("2026-08-14T10:01:08.000Z", requestBegin()),
      at("2026-08-14T10:01:09.000Z", assistantText("followed the plan")),
      at("2026-08-14T10:01:10.000Z", requestEnd("completed")),
      at("2026-08-14T10:01:10.100Z", tokenUsage(counts(300), counts(100))),
    ]);

    const fork = (await (
      await api.post(`/api/sessions/${SID}/fork`, { position: { fileIndex: 2, ordinal: 4 } })
    ).json()) as SessionForkResponse;
    const forkId = fork.session.sessionId;
    const shard2 = parseTraceLines(
      await fs.readFile(
        path.join(
          tracesDir(t.root, projectId, "default_agent"),
          "2026-08-14",
          `${forkId}_002.jsonl`,
        ),
        "utf8",
      ),
    );
    const text = (shard2[1]!.payload as { text: string }).text;
    const forkPlan = path.join(
      scratchpadDir(t.root, projectId, "default_agent"),
      forkId,
      "handoff",
      "plan.md",
    );
    const forkFile = path.join(path.dirname(sourceFile), `${forkId}_001.jsonl`);
    expect(text).toBe(
      buildContextSummaryText(
        `## Files\n${modelVisiblePath(forkPlan)}: the release plan`,
        forkFile,
      ),
    );
    // Both are the fork's own copies, there to be read.
    expect(await fs.readFile(forkPlan, "utf8")).toBe("the plan");
    await expect(fs.access(forkFile)).resolves.toBeUndefined();
  });

  it("a switch's Trace handoff names the fork and the fork's copy of the file it points at, so the fork still reads it as its own", async () => {
    const { scratch } = await seedSource();
    // The source switched models without a summary: shard 2 opens with the handoff naming the
    // source Session and its shard 1.
    const sourceFile = path.join(
      tracesDir(t.root, projectId, "default_agent"),
      "2026-08-14",
      `${SID}_001.jsonl`,
    );
    const handoff = buildModelSwitchMessage({
      sessionId: SID,
      tracePath: sourceFile,
      workspace,
      prevProvider: "custom",
      prevModelId: "fork-model",
    });
    await writeTraceFile(t.root, projectId, "default_agent", "2026-08-14", SID, 2, [
      at(
        "2026-08-14T10:01:05.000Z",
        sessionMeta({
          session_id: SID,
          provider: "custom",
          model_id: "fork-model-b",
          model_context_window: 20_000,
          system_prompt: `Session ${SID}; scratchpad ${modelVisiblePath(scratch)}`,
          agent_state: path.join(
            t.root,
            "projects",
            projectId,
            "agents",
            "default_agent",
            "agent_state",
          ),
          workspace,
          source: "user",
        }),
      ),
      at("2026-08-14T10:01:06.000Z", userText(handoff)),
      at("2026-08-14T10:01:07.000Z", userText("on the new model")),
      at("2026-08-14T10:01:08.000Z", requestBegin()),
      at("2026-08-14T10:01:09.000Z", assistantText("answered on b")),
      at("2026-08-14T10:01:10.000Z", requestEnd("completed")),
      at("2026-08-14T10:01:10.100Z", tokenUsage(counts(300), counts(100))),
    ]);

    const fork = (await (
      await api.post(`/api/sessions/${SID}/fork`, { position: { fileIndex: 2, ordinal: 4 } })
    ).json()) as SessionForkResponse;
    const forkId = fork.session.sessionId;
    const shard2 = parseTraceLines(
      await fs.readFile(
        path.join(
          tracesDir(t.root, projectId, "default_agent"),
          "2026-08-14",
          `${forkId}_002.jsonl`,
        ),
        "utf8",
      ),
    );
    const text = (shard2[1]!.payload as { text: string }).text;
    expect(parseInPlaceModelSwitch(text, forkId)).toMatchObject({
      sessionId: forkId,
      tracePath: path.join(path.dirname(sourceFile), `${forkId}_001.jsonl`),
      prevModelId: "fork-model",
    });
    // The file it names is the fork's own copy, there to be read.
    await expect(
      fs.access(path.join(path.dirname(sourceFile), `${forkId}_001.jsonl`)),
    ).resolves.toBeUndefined();
  });

  it("a compaction's recorded hand-off names the fork's copies, and still matches the text the fork's next file opens with", async () => {
    const { scratch } = await seedSource();
    const sourceFile = path.join(
      tracesDir(t.root, projectId, "default_agent"),
      "2026-08-14",
      `${SID}_001.jsonl`,
    );
    const plan = modelVisiblePath(path.join(scratch, "handoff", "plan.md"));
    const note = buildContextSummaryText(
      `No summary could be written.\nTrace file (JSONL, one record per line): ${sourceFile}\nHand-off file: ${plan}`,
    );
    // Shard 1 ends on a compaction its provider refused; shard 2 opens with the hand-off note.
    await fs.appendFile(
      sourceFile,
      [
        at(
          "2026-08-14T10:01:05.000Z",
          compactionBegin({ reason: "context", mode: "summarize", context: 500, turns: 2 }),
        ),
        at(
          "2026-08-14T10:01:05.400Z",
          compactionEnd({
            reason: "context",
            mode: "summarize",
            status: "completed",
            errorCode: "rejected",
            errorMessage: "prompt is too long",
            handoff: { text: note, tracePath: sourceFile },
          }),
        ),
      ]
        .map((message) => JSON.stringify(message))
        .join("\n") + "\n",
      "utf8",
    );
    await writeTraceFile(t.root, projectId, "default_agent", "2026-08-14", SID, 2, [
      at(
        "2026-08-14T10:01:05.000Z",
        sessionMeta({
          session_id: SID,
          provider: "custom",
          model_id: "fork-model",
          model_context_window: 10_000,
          system_prompt: `Session ${SID}; scratchpad ${modelVisiblePath(scratch)}`,
          agent_state: path.join(
            t.root,
            "projects",
            projectId,
            "agents",
            "default_agent",
            "agent_state",
          ),
          workspace,
          source: "user",
        }),
      ),
      at("2026-08-14T10:01:06.000Z", userText(note)),
      at("2026-08-14T10:01:07.000Z", userText("after the hand-off")),
      at("2026-08-14T10:01:08.000Z", requestBegin()),
      at("2026-08-14T10:01:09.000Z", assistantText("carried on")),
      at("2026-08-14T10:01:10.000Z", requestEnd("completed")),
      at("2026-08-14T10:01:10.100Z", tokenUsage(counts(300), counts(100))),
    ]);

    const fork = (await (
      await api.post(`/api/sessions/${SID}/fork`, { position: { fileIndex: 2, ordinal: 4 } })
    ).json()) as SessionForkResponse;
    const forkId = fork.session.sessionId;
    const shard = async (index: number) =>
      parseTraceLines(
        await fs.readFile(
          path.join(path.dirname(sourceFile), `${forkId}_00${index}.jsonl`),
          "utf8",
        ),
      );
    const end = (await shard(1)).at(-1)!.payload as {
      type: string;
      handoff?: { text: string; trace_path?: string };
    };
    const opening = ((await shard(2))[1]!.payload as { text: string }).text;
    const forkFile = path.join(path.dirname(sourceFile), `${forkId}_001.jsonl`);

    expect(end.type).toBe("compaction_end");
    expect(end.handoff).toEqual({ text: opening, trace_path: forkFile });
    expect(opening).toContain(forkFile);
    expect(opening).not.toContain(SID);
  });

  it("gives concurrent forks unique Sessions without overwriting the source", async () => {
    await seedSource();
    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        api.post(`/api/sessions/${SID}/fork`, {
          position: { fileIndex: 1, ordinal: 4 },
        }),
      ),
    );
    expect(responses.every((response) => response.status === 201)).toBe(true);
    const sessions = await Promise.all(
      responses.map(async (response) => ((await response.json()) as SessionForkResponse).session),
    );
    const ids = sessions.map((session) => session.sessionId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(sessions.map((session) => session.title).sort()).toEqual([
      "Attachment discussion (1)",
      "Attachment discussion (2)",
      "Attachment discussion (3)",
      "Attachment discussion (4)",
    ]);
    expect((await api.get(`/api/sessions/${SID}`)).status).toBe(200);
  });

  it("does not reveal the fork endpoint to a user without Project access", async () => {
    await seedSource();
    const { cookie } = await provisionUser(t.app, "fork_outsider");
    const outsider = apiClient(t.app, cookie);
    const response = await outsider.post(`/api/sessions/${SID}/fork`, {
      position: { fileIndex: 1, ordinal: 4 },
    });
    expect(response.status).toBe(404);
  });
});

describe("a forked summary's paths", () => {
  const FORK = "session-2026-08-14-10-05-00-ddeeff02";
  // Windows-shaped on every platform: the directory's native, model-visible and JSON spellings
  // then differ wherever the suite runs, which is the case the rewrite has to cover.
  const scratchpads = String.raw`C:\Users\u\.penguin\data\p1\agents\default_agent\scratchpad`;
  const traces = String.raw`C:\Users\u\.penguin\data\p1\agents\default_agent\traces\2026-08-14`;

  /** An opening naming a hand-off file, a quoted write of it, and the Trace file it came from. */
  function summaryOf(sessionId: string, shardSuffix = "001"): string {
    const plan = `${scratchpads}\\${sessionId}\\handoff\\plan.md`;
    return buildContextSummaryText(
      [
        `## Files\n${modelVisiblePath(plan)}: the release plan`,
        transcribeToolCall(
          "write_file",
          "toolu_h1",
          JSON.stringify({ file_path: plan, content: "1. Tag v1." }),
        ),
        transcribeToolCallOutput("toolu_h1", "completed", `Created "${plan}" (1 lines, 10 bytes).`),
      ].join("\n"),
      `${traces}\\${sessionId}_${shardSuffix}.jsonl`,
    );
  }

  it("a quoted tool call's JSON arguments name the fork's scratchpad, as do its output, the summary and the Trace file line", () => {
    expect(
      rewriteSummaryPaths(summaryOf(SID), `${scratchpads}\\${SID}`, `${scratchpads}\\${FORK}`, {
        source: SID,
        fork: FORK,
      }),
    ).toBe(summaryOf(FORK));
  });

  it("rewrites the Trace file of a summary written past shard 999", () => {
    expect(
      rewriteSummaryPaths(
        summaryOf(SID, "1000"),
        `${scratchpads}\\${SID}`,
        `${scratchpads}\\${FORK}`,
        { source: SID, fork: FORK },
      ),
    ).toBe(summaryOf(FORK, "1000"));
  });
});
