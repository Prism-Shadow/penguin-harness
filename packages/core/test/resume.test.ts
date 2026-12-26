/**
 * Session resume: `agent.resumeSession` and setHistory injection.
 *
 * - Resume source is the Trace file with the latest index; config carries over from session_meta
 *   (Workspace / Model cannot be swapped).
 * - A Trace file a process created and never got a record into is passed over, also when a server
 *   has since closed the open Task there: the Session resumes from the file before it, and one that
 *   has no other file has no Trace. So is a file whose session_meta the disk refused, until one is
 *   in it.
 * - Pairing-fallback placeholders, once constructed, are written into the original trace file;
 *   session_meta is never written twice.
 * - Errors when the session doesn't exist / the workspace is missing / the model is no longer in the project config
 *   — unless the caller resumes only to switch away from that model (`allowUnreachableModel`), in
 *   which case the switch sends it nothing and hands the history over by Trace path.
 * - A file whose completed switch's session_update is still pending resumes on its target, the
 *   next context assembled fresh with the summary pending; a target gone from the config is
 *   refused like any missing model.
 * - `groupHistoryToUniMessages` groups by adjacent same role; `GenerativeModel.setHistory` injects into MMSP.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import {
  buildContextSummaryText,
  transcribeRequestError,
  transcribeUserInput,
} from "@prismshadow/amsp/markers";
import { createAgent } from "../src/index.js";
import {
  abortEvent,
  assistantText,
  compactionBegin,
  compactionEnd,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionUpdate,
  taskBegin,
  taskEnd,
  tokenUsage,
  toolCall,
  toolListReady,
  userText,
} from "@prismshadow/amsp/records";
import type { AmspRecord, TokenCounts } from "@prismshadow/amsp/records";
import { RECORD_UNSAVED } from "../src/interfaces/record-unsaved.js";
import { GenerativeModel, groupHistoryToUniMessages } from "../src/llm/index.js";
import { findLatestTraceFile, readTrace } from "../src/trace/index.js";
import { agentsMdPath, systemConfigPath, tracesDir } from "../src/state/paths.js";
import { stubProviderKeys } from "./provider-keys.js";
import { seedProject } from "./seeded-project.js";

// The default project config ships with this model ((provider, model_id) pair reference; model_id is the upstream id).
const MODEL = { provider: "anthropic", model_id: "claude-sonnet-4-6" };

let tmpRoot: string;
let workspace: string;
let prevHome: string | undefined;
let restoreKeys: () => void;

beforeEach(async () => {
  prevHome = process.env.PENGUIN_HOME;
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-resume-"));
  workspace = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-resume-ws-"));
  process.env.PENGUIN_HOME = tmpRoot;
  restoreKeys = stubProviderKeys();
  // The Project a host would have seeded: core itself carries no models.
  await seedProject(tmpRoot);
});

afterEach(async () => {
  if (prevHome === undefined) delete process.env.PENGUIN_HOME;
  else process.env.PENGUIN_HOME = prevHome;
  restoreKeys();
  await fs.rm(tmpRoot, { recursive: true, force: true });
  await fs.rm(workspace, { recursive: true, force: true });
});

const usage = (total: number): TokenCounts => ({
  cache_read: 0,
  cache_write: 0,
  output: 1,
  total,
});

/** Manually constructs a session's trace file (simulating a record left behind by a previous process). */
async function writeTraceFile(
  root: string,
  sessionId: string,
  messages: AmspRecord[],
  opts?: { dateDir?: string; index?: string },
): Promise<string> {
  const dir = path.join(
    tracesDir(root, "default_project", "default_agent"),
    opts?.dateDir ?? "2026-07-06",
  );
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${sessionId}_${opts?.index ?? "001"}.jsonl`);
  await fs.writeFile(file, messages.map((m) => JSON.stringify(m)).join("\n") + "\n", "utf8");
  return file;
}

function metaFor(sessionId: string, workspaceDir: string, model = MODEL): AmspRecord {
  return sessionMeta({
    session_id: sessionId,
    provider: model.provider,
    model_id: model.model_id,
    model_context_window: 1000000,
    system_prompt: "ORIGINAL SYSTEM PROMPT",
    agent_state: "/agent/state",
    workspace: workspaceDir,
    source: "user",
  });
}

describe("agent.resumeSession", () => {
  const SID = "session-2026-07-06-10-00-00-abcdef01";

  it("resumes from the latest trace file and exposes render history", async () => {
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("hello"),
      requestBegin(),
      assistantText("hi there"),
      requestEnd("completed"),
      tokenUsage(usage(42), usage(42)),
    ]);

    const session = await agent.resumeSession({ sessionId: SID });
    expect(session.sessionId).toBe(SID);
    expect(session.provider).toBe(MODEL.provider);
    expect(session.modelId).toBe(MODEL.model_id);
    expect(session.workspaceDir).toBe(workspace);
    const texts = (session.resumedHistory ?? []).map(
      (m) => (m.payload as { text?: string }).text ?? "",
    );
    expect(texts).toEqual(["hello", "hi there"]);
  });

  it("keeps abort events in resumed render history", async () => {
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("long task"),
      requestBegin(),
      assistantText("partial answer"),
      requestEnd("aborted"),
      abortEvent(),
    ]);

    const session = await agent.resumeSession({ sessionId: SID });
    expect(
      (session.resumedHistory ?? []).map((m) => (m.payload as { type?: string }).type),
    ).toEqual(["text", "text", "abort"]);
  });

  it("closes a compaction the user quit out of as failed, discarding its draft (issue #288)", async () => {
    // The process died while a compaction ran: the shard ends inside the span (begin +
    // prompt + an unfinished request that had started writing a summary). That compaction
    // simply failed — resume closes the span before appending anything else, so the
    // conversation that follows is not hidden as compaction-internal, and the half-written
    // draft is discarded rather than adopted as a summary.
    const agent = await createAgent({});
    const file = await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("q1"),
      requestBegin(),
      assistantText("a1"),
      tokenUsage(usage(150), usage(150)),
      requestEnd("completed"),
      compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 1 }),
      userText("COMPACT NOW"),
      requestBegin(),
      assistantText("[summary]half-writ"),
    ]);

    const session = await agent.resumeSession({ sessionId: SID });
    const closed = await readTrace(file);
    const last = closed[closed.length - 1]!;
    expect(last.payload).toMatchObject({
      type: "compaction_end",
      reason: "context",
      mode: "summarize",
      status: "retryable",
    });
    // Nothing was reconstructed from the interrupted compaction: the original context is
    // resumed as it stood before it, with no `[context_summary]` injected.
    const injected = (session.resumedHistory ?? []).some((m) =>
      ((m.payload as { text?: string }).text ?? "").includes("[context_summary]"),
    );
    expect(injected).toBe(false);
    session.dispose();

    // Idempotent: a second resume sees the matched pair and appends nothing.
    const again = await agent.resumeSession({ sessionId: SID });
    again.dispose();
    expect((await readTrace(file)).length).toBe(closed.length);
  });

  it("does not write pairing placeholders to the trace file (resume is side-effect free)", async () => {
    const agent = await createAgent({});
    const file = await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("go"),
      requestBegin(),
      toolCall({ name: "exec_command", arguments: "{}", toolCallId: "tc1" }),
      requestEnd("completed"),
      tokenUsage(usage(10), usage(10)),
      // tc1's output was lost along with the process: the pairing placeholder is synthesized in memory and sent out with the next run, never persisted.
    ]);
    const before = await readTrace(file);

    await agent.resumeSession({ sessionId: SID });
    await agent.resumeSession({ sessionId: SID }); // resuming again has no side effects either
    const after = await readTrace(file);
    expect(after).toHaveLength(before.length);
    expect(
      after.filter((m) =>
        ((m.payload as { output?: string }).output ?? "").includes("interrupted"),
      ),
    ).toHaveLength(0);
    // session_meta is never written twice.
    expect(after.filter((m) => m.type === "session_meta")).toHaveLength(1);
  });

  it("picks the latest index when the context was compacted into multiple files", async () => {
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [metaFor(SID, workspace), userText("old context")], {
      index: "001",
    });
    await writeTraceFile(
      tmpRoot,
      SID,
      [
        metaFor(SID, workspace),
        userText("[context_summary]gist[/context_summary]"),
        requestBegin(),
        assistantText("resumed context"),
        requestEnd("completed"),
        tokenUsage(usage(5), usage(5)),
      ],
      { index: "002" },
    );

    const session = await agent.resumeSession({ sessionId: SID });
    const texts = (session.resumedHistory ?? []).map(
      (m) => (m.payload as { text?: string }).text ?? "",
    );
    expect(texts).toEqual(["[context_summary]gist[/context_summary]", "resumed context"]);
  });

  const late = userText("written behind it");
  const unsaved = `${JSON.stringify({ ...late, type: "event_msg", payload: { type: RECORD_UNSAVED } })}\n`;
  const close = [abortEvent("server_shutdown"), taskEnd()]
    .map((record) => `${JSON.stringify(record)}\n`)
    .join("");
  it.each([
    ["empty", ""],
    ["cut off in its first line", '{"type":"session_me'],
    ["closed though nothing was in it", close],
    ["cut off in its first line and then closed", `{"type":"session_me\n${close}`],
    ["without its session_meta, which the disk refused", `${unsaved}${JSON.stringify(late)}\n`],
    ["without its session_meta, with no room for a mark", `${JSON.stringify(late)}\n`],
    [
      "cut off in its first line, with more behind it",
      `{"type":"session_me\n${JSON.stringify(late)}\n`,
    ],
  ])("passes over a file that is %s", async (_, content) => {
    const agent = await createAgent({});
    const first = await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("q1"),
      requestBegin(),
      assistantText("a1"),
      requestEnd("completed"),
      tokenUsage(usage(150), usage(150)),
      compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 1 }),
      userText("COMPACT NOW"),
      requestBegin(),
      assistantText("[summary]the story so far[/summary]"),
      requestEnd("completed"),
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
    ]);
    // The compaction rotated, and the process ended as the next file was opened.
    await fs.writeFile(first.replace("_001.", "_002."), content);

    const session = await agent.resumeSession({ sessionId: SID });
    expect(session.compactability()).toBe("just_compacted");
    expect(session.hasPendingInput()).toBe(true);
    session.dispose();

    // The same with nothing before it: there is no Trace, so the Session can be created again.
    const dir = tracesDir(tmpRoot, "default_project", "default_agent");
    await fs.writeFile(first, content);
    expect(await findLatestTraceFile(dir, SID)).toBeNull();
    // Created again, it goes on in that file.
    await fs.appendFile(first, `\n${JSON.stringify(metaFor(SID, workspace))}\n`);
    expect(await findLatestTraceFile(dir, SID)).toMatchObject({ path: first });
  });

  it("errors when the session does not exist", async () => {
    const agent = await createAgent({});
    await expect(agent.resumeSession({ sessionId: "session-none" })).rejects.toThrow(
      /Session does not exist/,
    );
  });

  it("errors when the recorded workspace no longer exists (PRN-004: no auto-create)", async () => {
    const agent = await createAgent({});
    const gone = path.join(workspace, "gone");
    await writeTraceFile(tmpRoot, SID, [metaFor(SID, gone), userText("x")]);
    await expect(agent.resumeSession({ sessionId: SID })).rejects.toThrow(
      /Workspace no longer exists/,
    );
  });

  it("errors when the recorded model is no longer in the project config", async () => {
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace, { provider: "custom", model_id: "vanished-model" }),
      userText("x"),
    ]);
    await expect(agent.resumeSession({ sessionId: SID })).rejects.toThrow(
      /is not in the Project config/,
    );
  });

  it.each([
    {
      why: "gone from the config",
      gone: { provider: "custom", model_id: "vanished-model" },
      refusal: /is not in the Project config/,
    },
    {
      // The seeded gateway names its endpoint and holds no key: its client cannot be built.
      why: "left without a key",
      gone: { provider: "tokendance", model_id: "glm-5.3" },
      refusal: /./,
    },
  ])(
    "a model $why resumes only when allowed, and then only to switch: the switch sends it nothing and hands the history over by Trace path",
    async ({ gone, refusal }) => {
      const agent = await createAgent({});
      const oldFile = await writeTraceFile(tmpRoot, SID, [
        metaFor(SID, workspace, gone),
        userText("q1"),
        requestBegin(),
        assistantText("a1"),
        requestEnd("completed"),
        tokenUsage(usage(42), usage(42)),
      ]);
      const before = await fs.readFile(oldFile, "utf8");
      await expect(agent.resumeSession({ sessionId: SID })).rejects.toThrow(refusal);

      const session = await agent.resumeSession({ sessionId: SID, allowUnreachableModel: true });
      // Nothing is asked of that model before the switch either: a title gets no answer.
      expect(
        await session.generateTitle({ material: { userText: "q1", assistantText: "a1" } }),
      ).toMatchObject({ title: null });
      const streamed: AmspRecord[] = [];
      const switching = session.switchModel({ provider: MODEL.provider, modelId: MODEL.model_id });
      let status: string | undefined;
      for (;;) {
        const res = await switching.next();
        if (res.done) {
          status = res.value;
          break;
        }
        streamed.push(res.value);
      }

      expect(status).toBe("completed");
      expect(session.sessionId).toBe(SID);
      expect(session.modelId).toBe(MODEL.model_id);
      // No compaction pair: nothing was asked of the vanished model. The stream ends with the
      // record naming the target, then the handoff naming the file the history is in.
      const kinds = streamed.map((m) =>
        m.type === "session_meta" ? "session_meta" : (m.payload as { type?: string }).type,
      );
      expect(kinds).not.toContain("compaction_begin");
      expect(kinds.slice(-2)).toEqual(["session_update", "text"]);
      expect(streamed.at(-2)!.payload).toMatchObject({
        provider: MODEL.provider,
        model_id: MODEL.model_id,
      });
      const handoff = (streamed.at(-1)!.payload as { text: string }).text;
      expect(handoff).toMatch(/^\[model_switch_from\]/);
      expect(handoff).toContain(`session: ${SID}`);
      expect(handoff).toContain(`trace: ${oldFile}`);
      expect(handoff).toContain(`workspace: ${workspace}`);
      expect(handoff).toContain(`previous_model: ${gone.model_id}`);
      // The left file gains the record alone, and stays the latest: no file opens before a
      // message does.
      const after = await fs.readFile(oldFile, "utf8");
      expect(after.startsWith(before)).toBe(true);
      expect((await readTrace(oldFile)).at(-1)!.payload).toMatchObject({
        type: "session_update",
        provider: MODEL.provider,
        model_id: MODEL.model_id,
      });
      const latest = await findLatestTraceFile(
        tracesDir(tmpRoot, "default_project", "default_agent"),
        SID,
      );
      expect(latest!.path).toBe(oldFile);
      session.dispose();

      // A restart lands on the target, the handoff regenerated from the left file pending.
      const again = await agent.resumeSession({ sessionId: SID });
      expect(again.modelId).toBe(MODEL.model_id);
      expect(again.hasPendingInput()).toBe(true);
      again.dispose();
    },
  );

  it("errors clearly when session_meta lacks provider (old-format trace, no migration)", async () => {
    // An old-format trace's session_meta only has model_id (from the composite-id era): no backward compat, just a clear error.
    const agent = await createAgent({});
    const legacy = metaFor(SID, workspace);
    delete (legacy.payload as { provider?: string }).provider;
    await writeTraceFile(tmpRoot, SID, [legacy, userText("x")]);
    await expect(agent.resumeSession({ sessionId: SID })).rejects.toThrow(/legacy data/);
  });

  it("latestSessionId returns the newest session by embedded timestamp", async () => {
    const agent = await createAgent({});
    expect(await agent.latestSessionId()).toBeNull();
    const older = "session-2026-07-05-09-00-00-aaaaaaaa";
    const newer = "session-2026-07-06-11-00-00-bbbbbbbb";
    await writeTraceFile(tmpRoot, older, [metaFor(older, workspace), userText("older")], {
      dateDir: "2026-07-05",
    });
    await writeTraceFile(tmpRoot, newer, [metaFor(newer, workspace), userText("newer")], {
      dateDir: "2026-07-06",
    });
    expect(await agent.latestSessionId()).toBe(newer);
  });

  it("latestSessionId ignores empty traces that only contain session_meta", async () => {
    const agent = await createAgent({});
    const older = "session-2026-07-05-09-00-00-aaaaaaaa";
    const emptyNewer = "session-2026-07-06-11-00-00-bbbbbbbb";
    await writeTraceFile(tmpRoot, older, [metaFor(older, workspace), userText("older")], {
      dateDir: "2026-07-05",
    });
    await writeTraceFile(tmpRoot, emptyNewer, [metaFor(emptyNewer, workspace)], {
      dateDir: "2026-07-06",
    });
    expect(await agent.latestSessionId()).toBe(older);
  });

  it("manual compact on a new empty session does not create a resumable trace", async () => {
    const agent = await createAgent({});
    const session = await agent.createSession({ workspaceDir: workspace });
    const messages = [];
    for await (const msg of session.compact()) messages.push(msg);
    expect(messages).toHaveLength(0);
    expect(await agent.latestSessionId()).toBeNull();
  });

  it("compactability reflects the replayed turn count before the first run", async () => {
    // A process restart resumes a Session but does not run it, and the engine that holds
    // `sessionTurns` is built lazily by the first run. Availability therefore has to be
    // answered from the state the replay recovered, not from a not-yet-built engine —
    // otherwise a user with a full conversation is told there is nothing to compact
    // (the server turns this reason into a 409 `nothing_to_compact`).
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("q1"),
      requestBegin(),
      assistantText("a1"),
      requestEnd("completed"),
      tokenUsage(usage(42), usage(42)),
    ]);

    const session = await agent.resumeSession({ sessionId: SID });
    expect(session.compactability()).toBe("ok");
    session.dispose();
  });

  it("compactability keeps the just-compacted reason across a restart", async () => {
    // The trace ends on a completed compaction: the resumed context is empty because it was
    // *just compacted*, not because the user has never spoken. Both have zero turns and they
    // must not collapse into the same explanation.
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("q1"),
      requestBegin(),
      assistantText("a1"),
      requestEnd("completed"),
      tokenUsage(usage(150), usage(150)),
      compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 1 }),
      userText("COMPACT NOW"),
      requestBegin(),
      assistantText("[summary]the story so far[/summary]"),
      requestEnd("completed"),
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
    ]);

    const session = await agent.resumeSession({ sessionId: SID });
    expect(session.compactability()).toBe("just_compacted");
    session.dispose();
  });

  it("a file closed by a compaction stays closed when Task records follow it: the restart opens the next context with the summary pending", async () => {
    // A Task that ended on its compaction leaves its task_end, and the next Task its
    // task_begin, behind the compaction_end: Task records never open the next file. A
    // process that died right there must still find the summary in this file.
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      taskBegin(),
      userText("q1"),
      requestBegin(),
      assistantText("a1"),
      requestEnd("completed"),
      tokenUsage(usage(150), usage(150)),
      compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 1 }),
      userText("COMPACT NOW"),
      requestBegin(),
      assistantText("[summary]the story so far[/summary]"),
      requestEnd("completed"),
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      taskEnd(),
      taskBegin(),
    ]);

    const session = await agent.resumeSession({ sessionId: SID });
    try {
      expect(session.compactability()).toBe("just_compacted");
      // The summary is what the next run sends, and nothing of the closed context is replayed.
      expect(session.hasPendingInput()).toBe(true);
      expect(session.resumedHistory).toEqual([]);
    } finally {
      session.dispose();
    }
  });

  it("a file closed by a compaction that completed without a summary stays closed: the restart has the hand-off note pending", async () => {
    // The compaction's request was refused, so it completed with the error pair and the next
    // context opens with the note built from this file, not with the closed context replayed.
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      taskBegin(),
      userText("q1"),
      requestBegin(),
      assistantText("a1"),
      requestEnd("completed"),
      tokenUsage(usage(150), usage(150)),
      compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 1 }),
      userText("COMPACT NOW"),
      requestBegin(),
      requestEnd("fatal", { errorCode: "rejected", errorMessage: "prompt is too long" }),
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        attempt: 1,
        errorCode: "rejected",
        errorMessage: "prompt is too long",
      }),
      taskEnd(),
    ]);

    const session = await agent.resumeSession({ sessionId: SID });
    try {
      expect(session.compactability()).toBe("just_compacted");
      expect(session.hasPendingInput()).toBe(true);
      expect(session.resumedHistory).toEqual([]);
    } finally {
      session.dispose();
    }
  });

  it("the hand-off note a restart rebuilds is the template in the Agent's config at resume, filled from the closed file", async () => {
    // The closed file's context opens for the first time at the restart, so a template edited
    // on disk after the compaction ended is the one its note is filled from.
    const agent = await createAgent({});
    const closed = await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("q1"),
      requestBegin(),
      assistantText("a1"),
      requestEnd("completed"),
      tokenUsage(usage(150), usage(150)),
      compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 1 }),
      userText("COMPACT NOW"),
      requestBegin(),
      requestEnd("fatal", { errorCode: "rejected", errorMessage: "prompt is too long" }),
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        attempt: 1,
        errorCode: "rejected",
        errorMessage: "prompt is too long",
      }),
    ]);
    const configFile = systemConfigPath(tmpRoot, "default_project", "default_agent");
    const config = parseYaml(await fs.readFile(configFile, "utf8")) as {
      compaction: Record<string, unknown>;
    };
    config.compaction.handoff_note =
      "Edited note.\n{{ERROR}}\n{{USER_MESSAGES}}\nSee {{TRACE_PATH}}";
    await fs.writeFile(configFile, stringifyYaml(config), "utf8");

    const session = await agent.resumeSession({ sessionId: SID });
    try {
      const pending = (
        session as unknown as { engineDeps: { initialState?: { pendingSummary?: AmspRecord } } }
      ).engineDeps.initialState?.pendingSummary;
      expect((pending?.payload as { text?: string }).text).toBe(
        buildContextSummaryText(
          [
            "Edited note.",
            transcribeRequestError("rejected", "prompt is too long"),
            transcribeUserInput("q1"),
            `See ${closed}`,
          ].join("\n"),
        ),
      );
    } finally {
      session.dispose();
    }
  });

  it("compactability stays empty for a resumed session whose context has no completed turn", async () => {
    // The genuine `empty` case survives the fix: the only request in the trace was interrupted,
    // so no turn ever completed and there is truly nothing to fold.
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("q1"),
      requestBegin(),
      assistantText("half-writ"),
      abortEvent(),
    ]);

    const session = await agent.resumeSession({ sessionId: SID });
    expect(session.compactability()).toBe("empty");
    session.dispose();
  });

  it("compactability is empty on a brand-new session that has never run", async () => {
    const agent = await createAgent({});
    const session = await agent.createSession({ workspaceDir: workspace });
    expect(session.compactability()).toBe("empty");
    session.dispose();
  });
});

describe("setHistory injection", () => {
  it("groupHistoryToUniMessages groups adjacent same-role messages into UniMessages", () => {
    const uni = groupHistoryToUniMessages([
      userText("hello"),
      assistantText("hi"),
      toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "tc1" }),
      {
        ...userText("ignored-shape"),
        payload: {
          type: "tool_call_output",
          role: "user",
          output: "out",
          tool_call_id: "tc1",
          status: "completed",
        },
      } as AmspRecord,
      userText("next"),
      assistantText("done"),
    ]);
    expect(uni.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(uni[1]!.content_items.map((c) => c.type)).toEqual(["text.done", "tool_call.done"]);
    expect(uni[2]!.content_items.map((c) => c.type)).toEqual(["tool_result.done", "text.done"]);
  });

  it("GenerativeModel.setHistory seeds the MMSP client history", () => {
    // GenerativeModel takes the request id sent to MMSP (the upstream id), not the storage id.
    const model = new GenerativeModel({ modelId: "claude-sonnet-4-6", tools: [] });
    model.setHistory([userText("hello"), assistantText("hi")]);
    const client = (model as unknown as { client: { getHistory(): unknown[] } }).client;
    expect(client.getHistory()).toHaveLength(2);
  });
});

describe("agent.resumeSession system prompt per context", () => {
  const SID = "session-2026-07-06-13-00-00-abcdef11";
  const promptOf = (session: { metaMessage: AmspRecord }): string =>
    (session.metaMessage.payload as { system_prompt: string }).system_prompt;

  it("opens a context closed by a completed compaction with the current AGENTS.md, not the closed file's recorded prompt", async () => {
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("q1"),
      requestBegin(),
      assistantText("a1"),
      tokenUsage(usage(150), usage(150)),
      requestEnd("completed"),
      compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 1 }),
      userText("COMPACT NOW"),
      requestBegin(),
      assistantText("[summary]carry on[/summary]"),
      requestEnd("completed"),
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
    ]);
    await fs.writeFile(
      agentsMdPath(tmpRoot, "default_project", "default_agent"),
      "EDITED BEFORE RESUME",
      "utf8",
    );

    const session = await agent.resumeSession({ sessionId: SID });
    try {
      // The closed context is opened here for the first time — nothing was produced under any
      // prompt yet — so it gets the prompt assembled now, as the compaction would have opened it.
      expect(promptOf(session)).toContain("EDITED BEFORE RESUME");
      expect(promptOf(session)).not.toBe("ORIGINAL SYSTEM PROMPT");
    } finally {
      session.dispose();
    }
  });

  it("ignores a legacy recorded thinking level on resume: the level is a per-request parameter", async () => {
    const withLevel = (level: string): AmspRecord => {
      const meta = metaFor(SID, workspace);
      return {
        ...meta,
        payload: { ...meta.payload, thinking_level: level },
      } as unknown as AmspRecord;
    };
    const traceRecords = (meta: AmspRecord): AmspRecord[] => [
      meta,
      userText("hello"),
      requestBegin(),
      assistantText("hi there"),
      requestEnd("completed"),
    ];
    const agent = await createAgent({});
    // A legacy file recording "xhigh" does not shape the resumed context: the meta assembled
    // for it records no level at all — the level resolves per request from the pin and the
    // Agent config, exactly as on any other open.
    await writeTraceFile(tmpRoot, SID, traceRecords(withLevel("xhigh")));
    const session = await agent.resumeSession({ sessionId: SID });
    try {
      expect(
        (session.metaMessage.payload as { thinking_level?: string }).thinking_level,
      ).toBeUndefined();
    } finally {
      session.dispose();
    }
  });

  it("keeps the recorded prompt for an open context: its replayed history was produced under it", async () => {
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, [
      metaFor(SID, workspace),
      userText("hello"),
      requestBegin(),
      assistantText("hi there"),
      requestEnd("completed"),
    ]);
    await fs.writeFile(
      agentsMdPath(tmpRoot, "default_project", "default_agent"),
      "EDITED BEFORE RESUME",
      "utf8",
    );

    const session = await agent.resumeSession({ sessionId: SID });
    try {
      expect(promptOf(session)).toBe("ORIGINAL SYSTEM PROMPT");
    } finally {
      session.dispose();
    }
  });
});

describe("agent.resumeSession after an in-session model switch", () => {
  const SID = "session-2026-07-06-11-00-00-abcdef02";
  // The default Project config ships both: the Session starts on ORIGINAL and switches to MODEL.
  const ORIGINAL = { provider: "deepseek", model_id: "deepseek-flash" };
  const SUMMARY = "[context_summary]\nthe story so far\n[/context_summary]";
  const engineStateOf = (session: unknown) =>
    (
      session as {
        engineDeps: {
          initialState?: {
            pendingSummary?: AmspRecord;
            openingSummary?: AmspRecord;
            carryOver?: AmspRecord[];
            sessionTurns?: number;
            pendingTraceRotation?: boolean;
          };
        };
      }
    ).engineDeps.initialState;
  /** File 1: a context on `model` with one completed turn, closed by a completed summarize pair of `reason`. */
  const closedFile = (
    model: { provider: string; model_id: string },
    reason: "manual" | "context",
  ) => [
    metaFor(SID, workspace, model),
    userText("q1"),
    requestBegin(),
    assistantText("a1"),
    requestEnd("completed"),
    tokenUsage(usage(150), usage(150)),
    compactionBegin({ reason, mode: "summarize", context: 150, turns: 1 }),
    userText("COMPACT NOW"),
    requestBegin(),
    assistantText("[summary]the story so far[/summary]"),
    requestEnd("completed"),
    compactionEnd({ reason, mode: "summarize", status: "completed" }),
  ];

  it("a file an older harness opened at once for a switch still resumes on its model: history empty, the summary is the carry-over", async () => {
    const agent = await createAgent({});
    // An older harness closed the original model's context with a plain manual pair, and
    // opened the target's file at once: its session_meta, its toolset, the summary as its first
    // input.
    await writeTraceFile(tmpRoot, SID, closedFile(ORIGINAL, "manual"));
    await writeTraceFile(
      tmpRoot,
      SID,
      [metaFor(SID, workspace, MODEL), toolListReady([]), userText(SUMMARY)],
      { index: "002" },
    );

    const session = await agent.resumeSession({ sessionId: SID });
    try {
      expect(session.provider).toBe(MODEL.provider);
      expect(session.modelId).toBe(MODEL.model_id);
      expect((session.metaMessage.payload as { model_id: string }).model_id).toBe(MODEL.model_id);
      const state = engineStateOf(session);
      expect(state?.pendingSummary).toBeUndefined();
      expect(state?.pendingTraceRotation).toBe(false);
      expect(state?.sessionTurns).toBe(0);
      expect((state?.carryOver ?? []).map((m) => (m.payload as { text: string }).text)).toEqual([
        SUMMARY,
      ]);
      // Already on the file, so pending input rather than a pending summary — and still named
      // as the summary this context opened with.
      expect(state?.openingSummary).toBe(state?.carryOver?.[0]);
      expect(session.compactability()).toBe("just_compacted");
    } finally {
      session.dispose();
    }
  });

  it("a switch made right after the restart records its target in the file an older harness opened for a switch, and a restart then lands on it with the summary", async () => {
    const agent = await createAgent({});
    await writeTraceFile(tmpRoot, SID, closedFile(ORIGINAL, "manual"));
    const leaving = await writeTraceFile(
      tmpRoot,
      SID,
      [metaFor(SID, workspace, MODEL), toolListReady([]), userText(SUMMARY)],
      { index: "002" },
    );
    const kind = (m: AmspRecord): string | undefined =>
      m.type === "session_meta" ? "session_meta" : (m.payload as { type?: string }).type;

    const session = await agent.resumeSession({ sessionId: SID });
    try {
      // Nothing ran since the restart: the engine is built by the switch itself.
      const streamed: AmspRecord[] = [];
      for await (const msg of session.switchModel({
        provider: ORIGINAL.provider,
        modelId: ORIGINAL.model_id,
      })) {
        streamed.push(msg);
      }
      // The engine is built first, so the bootstrap of the context being left streams. That
      // context holds the summary and no completed turn: nothing to summarize and no pair —
      // the target's own records and the record follow.
      expect(streamed.map(kind)).toEqual(["tool_list_ready", "tool_list_ready", "session_update"]);
      expect(session.provider).toBe(ORIGINAL.provider);
      expect(session.modelId).toBe(ORIGINAL.model_id);

      // No file opens: the file being left gains the record and stays the latest.
      const located = await findLatestTraceFile(
        tracesDir(tmpRoot, "default_project", "default_agent"),
        SID,
      );
      expect(located!.path).toBe(leaving);
      expect((await readTrace(leaving)).map(kind)).toEqual([
        "session_meta",
        "tool_list_ready",
        "text",
        "session_update",
      ]);
    } finally {
      session.dispose();
    }

    // A restart lands on the target, the summary that context opened with pending.
    const again = await agent.resumeSession({ sessionId: SID });
    try {
      expect(again.modelId).toBe(ORIGINAL.model_id);
      const state = engineStateOf(again);
      expect(state?.pendingTraceRotation).toBe(true);
      expect((state?.pendingSummary?.payload as { text: string }).text).toBe(SUMMARY);
    } finally {
      again.dispose();
    }
  });

  it("a closed file whose switch is still pending resumes on its target: the next context is assembled fresh, the summary pending", async () => {
    const agent = await createAgent({});
    // The switch closed the original model's context with a manual pair and recorded its
    // target behind it; no message came, so the next file was never opened.
    const file = await writeTraceFile(tmpRoot, SID, [
      ...closedFile(ORIGINAL, "manual"),
      sessionUpdate(MODEL),
    ]);

    const session = await agent.resumeSession({ sessionId: SID });
    try {
      expect(session.provider).toBe(MODEL.provider);
      expect(session.modelId).toBe(MODEL.model_id);
      const meta = session.metaMessage.payload as { model_id: string; system_prompt: string };
      expect(meta.model_id).toBe(MODEL.model_id);
      // Opened here for the first time: the prompt is assembled now, not the left file's.
      expect(meta.system_prompt).not.toBe("ORIGINAL SYSTEM PROMPT");
      const state = engineStateOf(session);
      expect(state?.pendingTraceRotation).toBe(true);
      expect((state?.pendingSummary?.payload as { text: string }).text).toContain(
        "the story so far",
      );
      expect(session.resumedHistory).toEqual([]);
      expect(session.compactability()).toBe("just_compacted");
      // Resuming writes nothing: the next file opens with the first message.
      const located = await findLatestTraceFile(
        tracesDir(tmpRoot, "default_project", "default_agent"),
        SID,
      );
      expect(located!.path).toBe(file);
    } finally {
      session.dispose();
    }
  });

  it("a pending switch to a model gone from the config is refused like any missing model, and resumes only to switch again", async () => {
    const agent = await createAgent({});
    const gone = { provider: "custom", model_id: "vanished-model" };
    await writeTraceFile(tmpRoot, SID, [...closedFile(ORIGINAL, "manual"), sessionUpdate(gone)]);

    await expect(agent.resumeSession({ sessionId: SID })).rejects.toThrow(
      /is not in the Project config/,
    );
    const session = await agent.resumeSession({ sessionId: SID, allowUnreachableModel: true });
    try {
      expect(session.modelId).toBe(gone.model_id);
    } finally {
      session.dispose();
    }
  });

  it("a file a compaction opened, with no completed turn yet, answers just_compacted after a restart", async () => {
    const agent = await createAgent({});
    // An ordinary compaction, then the process died before the new context's first answer: the
    // file past the first holds the summary and a prompt whose request never completed.
    await writeTraceFile(tmpRoot, SID, closedFile(MODEL, "context"));
    await writeTraceFile(
      tmpRoot,
      SID,
      [
        metaFor(SID, workspace),
        toolListReady([]),
        userText(SUMMARY),
        userText("q2"),
        requestBegin(),
        abortEvent(),
      ],
      { index: "002" },
    );

    const session = await agent.resumeSession({ sessionId: SID });
    try {
      expect(engineStateOf(session)?.sessionTurns).toBe(0);
      expect(session.compactability()).toBe("just_compacted");
    } finally {
      session.dispose();
    }
  });
});
