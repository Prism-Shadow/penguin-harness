/**
 * The demo store: the same world in both languages, models the built-in catalog knows, the
 * running states the gallery exists to show, and the scripts that move them — a sent message
 * streams a reply and settles, an approval decides the pending command, an abort stops a run and a
 * Retry then replays it without a new message (once) — and the self-evolution round, which reads
 * as one round and reports what the scoreboard holds.
 * - Given an autoplay Session in either language, sending its prompt streams one evolution
 *   round, rejects a duplicate start, carries its live answer on reconnect and shows the gain.
 * - Given a running walkthrough, abort cancels every later step; retry completes the round
 *   without echoing another prompt.
 * - Given paused playback, the evolution stream waits, then continues the same turn on resume.
 * - Given repeated rounds, completed automatic Sessions are reclaimed while manual and running Sessions stay.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerEvent } from "@prismshadow/penguin-server/api";
import {
  parseBackgroundTaskDoneMessage,
  parseHandoffMessage,
  parseOrgTriggerMessage,
  parseScheduledMessage,
  parseSkillsMessage,
} from "@prismshadow/amsp/markers";
import { catalogEntryFor } from "../../server/dist/model-catalog.js";
import { catalogDelta } from "../../web/src/lib/model-catalog-sync";
import { splitAttachments } from "../../web/src/lib/attachments";
import {
  createStreamModel,
  finalizeHistory,
  pushMessages,
} from "../../web/src/lib/amsp/stream-model";
import { refusalHandoff } from "../../web/src/lib/amsp/compaction-summary";
import { getSidebarApps } from "../../web/src/api/endpoints";
import { buildFixtures } from "../src/app/mock/fixtures";
import { ALL_SESSION_IDS, IDS } from "../src/app/mock/ids";
import { REPLY_CLOSE_MS, REPLY_HOLD_MS, REPLY_LEAD_MS, resetStore } from "../src/app/mock/store";
import { scriptDuration, streamScript } from "../src/app/mock/stream-script";
import { streamingAnswer, TOOL_CALL_IDS } from "../src/app/mock/transcripts";
import { payloadOf } from "../src/app/mock/types";
import {
  rsiPrompt,
  rsiReferenceScore,
  rsiCandidateEvaluation,
} from "../src/app/mock/rsi-transcript";
import type { AmspRecord, StreamHandlers } from "../src/app/mock/types";

const NOW = Date.parse("2026-09-29T08:00:00Z");

/** The dataset's shape with every string and number reduced to its type (a file's size follows its text), so the two languages compare. */
function shape(value: unknown): unknown {
  if (typeof value === "string") return "string";
  if (typeof value === "number") return "number";
  if (Array.isArray(value)) return value.map(shape);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, shape(v)]),
    );
  }
  return value;
}

/** A message's payload type, the session_meta record reading as its own kind. */
const typeOf = (m: AmspRecord): string => payloadOf(m)?.type ?? "session_meta";

/** The text deltas among `messages`, in order. */
const textDeltas = (messages: AmspRecord[]): string[] =>
  messages.flatMap((m) => {
    const p = payloadOf(m);
    return p?.type === "partial_text" && p.event_type === "delta" ? [p.text] : [];
  });

/** A subscriber that keeps what it is sent. */
function collector(): StreamHandlers & { messages: AmspRecord[]; events: ServerEvent[] } {
  const messages: AmspRecord[] = [];
  const events: ServerEvent[] = [];
  return {
    messages,
    events,
    onRecord: (msg) => messages.push(msg),
    onServerEvent: (ev) => events.push(ev),
  };
}

describe("the fixtures", () => {
  it.each(["en", "zh"] as const)(
    "starts the %s homepage with the installed apps and a new conversation",
    async (lang) => {
      const { f } = resetStore({ lang, signedIn: true, freshProject: true, now: NOW });
      expect(f.agents.map((agent) => agent.agentId)).toEqual([
        "default_agent",
        "penguin_support",
        "system_agent",
      ]);
      expect(f.appCenter.shortcuts.map((app) => app.workbenchId)).toEqual([
        "benchmark",
        "slides",
        "images",
        "support",
      ]);
      const sidebar = await getSidebarApps(IDS.project, IDS.agents.general, null);
      expect(sidebar).toMatchObject({
        apps: [
          { workbenchId: "benchmark", titleZh: "自进化工作台" },
          { workbenchId: "slides", titleZh: "AI PPT" },
          { workbenchId: "images", titleZh: "图像工作室" },
        ],
      });
      expect(f.sessions).toHaveLength(0);
      expect(f.models.defaultModel).toBeUndefined();
      expect(f.benchmarks.map((bench) => bench.id)).toContain("example-benchmark");
      expect(f.benchmarks.map((bench) => bench.id)).not.toContain(IDS.benchmarks.docs);
    },
  );

  it("hold the same structure and the same ids in both languages", () => {
    const en = buildFixtures("en", NOW);
    const zh = buildFixtures("zh", NOW);
    expect(shape({ ...en, lang: "x" })).toEqual(shape({ ...zh, lang: "x" }));
    expect(en.sessions.map((s) => s.sessionId)).toEqual(zh.sessions.map((s) => s.sessionId));
    expect(en.agents.map((a) => a.agentId)).toEqual(zh.agents.map((a) => a.agentId));
    expect(en.benchmarks.map((b) => b.id)).toEqual(zh.benchmarks.map((b) => b.id));
    // Prose in the language it claims.
    const han = /[一-鿿]/;
    expect(han.test(zh.agents[0]!.name!)).toBe(true);
    expect(han.test(en.agents[0]!.name!)).toBe(false);
  });

  it("seed every Session id the ids module lists, and no other", () => {
    const f = buildFixtures("en", NOW);
    expect(f.sessions.map((s) => s.sessionId).sort()).toEqual([...ALL_SESSION_IDS].sort());
  });

  it("carry the whole built-in catalog: the app's catalog check finds nothing to add", () => {
    const f = buildFixtures("en", NOW);
    for (const m of f.models.models) {
      if (m.provider === "custom") continue;
      expect(catalogEntryFor(m.provider, m.modelId), `${m.provider}/${m.modelId}`).toBeDefined();
    }
    expect(catalogDelta(f.models.models)).toEqual({ added: 0, refs: [] });
    // One row is the default, the one the default model names, and every Session runs on a row.
    expect(f.models.models.filter((m) => m.isDefault)).toEqual([
      expect.objectContaining(f.models.defaultModel),
    ]);
    for (const s of f.sessions)
      expect(f.models.models.some((m) => m.modelId === s.modelId)).toBe(true);
  });

  it("list a plugin update only for an Agent that carries that plugin", () => {
    const f = buildFixtures("en", NOW);
    const plugins = f.library.groups.flatMap((group) => group.plugins);
    for (const agent of f.agents) {
      const carried = new Set(f.installed[agent.agentId]?.skills.map((skill) => skill.name));
      for (const update of agent.pluginUpdates) {
        const plugin = plugins.find((p) => p.name === update.name)!;
        for (const skill of plugin.skills)
          expect(carried, `${agent.agentId}: ${skill.name}`).toContain(skill.name);
      }
    }
    expect(f.agents.some((agent) => agent.pluginUpdates.length > 0)).toBe(true);
  });
});

describe("the running states", () => {
  it("a tool call executing: its call is in the history, its output is not, and the Session runs", () => {
    const store = resetStore({ lang: "en", signedIn: true, now: NOW });
    const transcript = store.transcript(IDS.sessions.runningTool)!;
    const calls = transcript.history.filter((m) => typeOf(m) === "tool_call");
    const outputs = transcript.history.filter((m) => typeOf(m) === "tool_call_output");
    expect(calls.length).toBe(outputs.length + 1);
    expect(transcript.running).toBe(true);
    expect(store.liveTail(IDS.sessions.runningTool)).toEqual({ cursor: "g1-0", fragments: [] });
  });

  it("thinking mid-stream: the live tail carries the open fragment, and the stream keeps adding to it", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "zh", signedIn: true, now: NOW });
    const tail = store.liveTail(IDS.sessions.thinking)!;
    expect(tail.fragments).toHaveLength(1);
    expect(tail.fragments[0]!.payload).toMatchObject({
      type: "partial_thinking",
      event_type: "start",
    });
    const sub = collector();
    store.channel(IDS.sessions.thinking)!.subscribe(sub);
    store.onSubscribe(IDS.sessions.thinking, sub);
    expect(sub.events[0]).toEqual({ type: "task_state", state: "running" });
    vi.advanceTimersByTime(5000);
    expect(
      sub.messages.filter((m) => typeOf(m) === "partial_thinking").length,
    ).toBeGreaterThanOrEqual(3);
    const grown = store.liveTail(IDS.sessions.thinking)!;
    const before = (tail.fragments[0]!.payload as { thinking: string }).thinking;
    const after = (grown.fragments[0]!.payload as { thinking: string }).thinking;
    expect(after.length).toBeGreaterThan(before.length);
    expect(grown.cursor).not.toBe(tail.cursor);
  });

  it("a reply streaming on a loop: bursty deltas, the complete answer, then a rewind, a resync and the next round", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "zh", signedIn: true, now: NOW });
    const id = IDS.sessions.streaming;
    const base = store.transcript(id)!.history.length;
    const answer = streamingAnswer("zh");
    const sub = collector();
    store.channel(id)!.subscribe(sub);
    store.onSubscribe(id, sub);
    // A second subscription (a remount) joins the running loop rather than starting another.
    store.onSubscribe(id, sub);
    expect(sub.events[0]).toEqual({ type: "task_state", state: "running" });

    // Mid-round, the live tail carries the open fragment with exactly what has streamed.
    vi.advanceTimersByTime(REPLY_LEAD_MS + 1500);
    const streamed = textDeltas(sub.messages).join("");
    expect(streamed.length).toBeGreaterThan(0);
    expect(answer.startsWith(streamed)).toBe(true);
    expect(store.liveTail(id)!.fragments.at(-1)!.payload).toEqual({
      type: "partial_text",
      role: "assistant",
      event_type: "start",
      text: streamed,
    });

    // The round closes with the complete answer in the history, cut as the first seed's script.
    const round = REPLY_LEAD_MS + scriptDuration(streamScript(answer, 1)) + REPLY_CLOSE_MS;
    vi.advanceTimersByTime(round - (REPLY_LEAD_MS + 1500));
    expect(textDeltas(sub.messages)).toEqual(streamScript(answer, 1).map((c) => c.text));
    expect(store.transcript(id)!.history.length).toBe(base + 1);
    expect(store.transcript(id)!.history.at(-1)!.payload).toMatchObject({ text: answer });
    expect(store.liveTail(id)!.fragments).toEqual([]);

    // After the hold it is rewound out of the history, the page is told to refetch, and the next
    // round opens a fresh fragment.
    vi.advanceTimersByTime(REPLY_HOLD_MS);
    expect(store.transcript(id)!.history.length).toBe(base);
    expect(sub.events.at(-1)).toEqual({ type: "resync_required" });
    vi.advanceTimersByTime(REPLY_LEAD_MS);
    const starts = sub.messages.filter((m) => {
      const p = payloadOf(m);
      return p?.type === "partial_text" && p.event_type === "start";
    });
    expect(starts).toHaveLength(2);
    expect(store.session(id)?.status).toBe("running");
  });

  it("held still for a picture, the streaming reply plays once and rests on the complete answer", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "en", signedIn: true, still: true, now: NOW });
    const id = IDS.sessions.streaming;
    const answer = streamingAnswer("en");
    const sub = collector();
    store.channel(id)!.subscribe(sub);
    store.onSubscribe(id, sub);
    vi.advanceTimersByTime(60_000);
    // A page that subscribes again afterwards finds the answer, not a new round.
    store.onSubscribe(id, sub);
    vi.advanceTimersByTime(60_000);
    expect(textDeltas(sub.messages).join("")).toBe(answer);
    expect(store.transcript(id)!.history.at(-1)!.payload).toMatchObject({ text: answer });
    expect(sub.events).not.toContainEqual({ type: "resync_required" });
    expect(store.session(id)?.status).toBe("running");
  });

  it("an approval pending: the subscription is told, and a decision runs the command and settles", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "en", signedIn: true, now: NOW });
    const sub = collector();
    store.channel(IDS.sessions.approval)!.subscribe(sub);
    store.onSubscribe(IDS.sessions.approval, sub);
    expect(sub.events.map((e) => e.type)).toEqual(["task_state", "approval_request"]);
    expect(store.decide(IDS.sessions.approval, "nope", "allow")).toBe(false);
    expect(store.decide(IDS.sessions.approval, TOOL_CALL_IDS.pendingPublish, "allow")).toBe(true);
    expect(sub.messages.at(-1)?.payload).toMatchObject({
      type: "approval_decision",
      decision: "allow",
    });
    vi.advanceTimersByTime(4000);
    const types = sub.messages.map(typeOf);
    expect(types).toContain("tool_call_output");
    expect(types).toContain("text");
    expect(sub.events.at(-1)).toEqual({ type: "task_state", state: "idle" });
    expect(store.session(IDS.sessions.approval)?.status).toBe("idle");
    expect(store.session(IDS.sessions.approval)?.pendingApprovalCount).toBe(0);
  });
});

describe("the harness Session", () => {
  it("reads, through the chat's own stream model, as every row the harness writes", () => {
    const store = resetStore({ lang: "zh", signedIn: true, now: NOW });
    const model = createStreamModel();
    pushMessages(model, store.transcript(IDS.sessions.harness)!.history, NOW);
    finalizeHistory(model);
    const kinds = model.items.map((item) => item.kind);
    for (const kind of [
      "mcp_connect",
      "background_notice",
      "reconnect",
      "abort",
      "llm_error",
      "compaction",
      "model_change",
      "user_steering",
      "task_stats",
    ]) {
      expect(kinds, kind).toContain(kind);
    }
    const sent = model.items.flatMap((item) => (item.kind === "user_text" ? [item] : []));
    expect(parseHandoffMessage(sent[0]!.text)?.sessionId).toBe(IDS.sessions.notes[0]);
    const prompt = parseSkillsMessage(sent[1]!.text)!;
    expect(prompt.skills).toEqual(["claude-code-expert", "docs-sync"]);
    expect(splitAttachments(prompt.rest).files).toHaveLength(1);
    expect(sent.filter((t) => t.sender === "harness")).toHaveLength(3);
    const done = sent.map((t) => parseBackgroundTaskDoneMessage(t.text)?.done.status);
    expect(done).toContain("completed");
    const fired = sent.map((t) => parseScheduledMessage(t.text)?.origin.name);
    expect(fired).toContain("weekly-link-check");
    const mcp = model.items.find((item) => item.kind === "mcp_connect");
    expect(mcp?.kind === "mcp_connect" && mcp.failed).toEqual(["docs-search"]);
    const compactions = model.items.flatMap((item) => (item.kind === "compaction" ? [item] : []));
    expect(compactions.every((c) => c.status === "completed" && c.mode === "summarize")).toBe(true);
    // The switch's compaction wrote a full summary, and shows it with its thinking; the
    // compactions that completed without one show none, each saying why on its mark.
    const full = compactions.filter((c) => c.errorCode === undefined);
    expect(full).toHaveLength(1);
    expect(full[0]!.thinkingText).toBeTruthy();
    expect(full[0]!.summaryText).toBeTruthy();
    const degraded = compactions.filter((c) => c.errorCode !== undefined);
    expect(degraded.map((c) => c.errorCode)).toEqual(["denied", "rejected"]);
    expect(degraded.every((c) => c.summaryText === undefined)).toBe(true);
    // The refused request's retry line resolved in the next context, and the hand-off it led
    // to is the Session's latest compaction: the composer raises its notice for it.
    const refusedRetry = model.items.findLast((item) => item.kind === "reconnect");
    expect(refusedRetry).toMatchObject({ errorCode: "rejected", retrying: true });
    expect(refusalHandoff(model.items)).not.toBeNull();
    expect(kinds.at(-1)).toBe("task_stats");

    // The goal banner: a fresh subscription is told the goal run and its outcome.
    const sub = collector();
    store.onSubscribe(IDS.sessions.harness, sub);
    expect(sub.events.map((e) => e.type)).toEqual(["task_state", "goal_started", "goal_finished"]);
  });

  it("opens the organization's desk Session with its trigger block", () => {
    const store = resetStore({ lang: "en", signedIn: true, now: NOW });
    const history = store.transcript(IDS.sessions.orgDesk)!.history;
    const first = history.find((m) => payloadOf(m)?.type === "text")!;
    const text = (payloadOf(first) as { text: string }).text;
    expect(parseOrgTriggerMessage(text)?.origin.kind).toBe("event");
    expect(store.session(IDS.sessions.orgDesk)?.client).toBe("org");
  });
});

describe("the self-evolution round", () => {
  it("reads, through the chat's own stream model, as one round: each evaluator under its own call, the report last", () => {
    const store = resetStore({ lang: "en", signedIn: true, now: NOW });
    const model = createStreamModel();
    pushMessages(model, store.transcript(IDS.sessions.optimize)!.history, NOW);
    finalizeHistory(model);
    const calls = model.items.flatMap((item) =>
      item.kind === "tool_call" && item.name === "run_subagent" ? [item] : [],
    );
    // Each evaluator binds to the call that started it, none is left over as a loose card, and
    // every call has its evaluator's result.
    expect(calls.map((call) => call.subagentSessionId)).toEqual([...IDS.sessions.evaluators]);
    expect(model.items.some((item) => item.kind === "subagent")).toBe(false);
    expect(calls.every((call) => call.outputComplete && call.decision === "allow")).toBe(true);
    // The round was started from the default Agent's workbench: its request preselects the
    // optimizer and the evaluator and names the Benchmark's folder in that workbench's data.
    const prompt = model.items.find((item) => item.kind === "user_text");
    const started = prompt?.kind === "user_text" ? parseSkillsMessage(prompt.text) : null;
    expect(started?.skills).toEqual(["agent-optimization", "agent-evaluation"]);
    expect(started?.rest).toContain(
      `/agents/${IDS.agents.general}/app/data/benchmark/${IDS.benchmarks.docs}`,
    );
    expect(model.items.at(-1)?.kind).toBe("task_stats");
    // Each evaluator's own Session is the history that rode in its parent.
    for (const id of IDS.sessions.evaluators) {
      const own = store.transcript(id)!.history;
      expect(own[0]!.type).toBe("session_meta");
      expect(own.at(-1)!.payload).toMatchObject({ type: "request_end" });
    }
  });

  it("reports what the Benchmark records: the kept version is the docs Agent's and the scoreboard's newest, above its Reference", () => {
    for (const lang of ["en", "zh"] as const) {
      const store = resetStore({ lang, signedIn: true, now: NOW });
      const benchmark = store.f.benchmarks.find((b) => b.id === IDS.benchmarks.docs)!;
      const [reference, kept] = benchmark.evaluations.slice(-2);
      const docs = store.f.agents.find((a) => a.agentId === IDS.agents.docs)!;
      expect(kept!.version).toBe(docs.version);
      expect(kept!.score).toBeGreaterThan(reference!.score);
      // The docs Agent's line climbs from its first evaluation to the kept one.
      const line = benchmark.evaluations
        .filter((e) => e.provider === kept!.provider && e.modelId === kept!.modelId)
        .map((e) => e.score);
      expect(line).toEqual([...line].sort((a, b) => a - b));
      // The Test Sessions the scoreboard names exist, archived as `penguin run` Sessions are.
      expect(kept!.cases.map((c) => c.runs[0]!.sessionId)).toEqual([...IDS.sessions.tests]);
      for (const id of IDS.sessions.tests) {
        expect(store.session(id)).toMatchObject({ source: "cli", archived: true });
      }
      // The report quotes the scoreboard's numbers, both versions, case by case.
      const history = store.transcript(IDS.sessions.optimize)!.history;
      const report = history.flatMap((m) => {
        const p = payloadOf(m);
        return p?.type === "text" && p.role === "assistant" && m.origin === undefined
          ? [p.text]
          : [];
      });
      expect(report).toHaveLength(1);
      reference!.cases.forEach((c, i) => {
        const row = report[0]!.split("\n").find((line) => line.startsWith(`| ${c.case} |`));
        expect(row).toBe(`| ${c.case} | ${c.score} | ${kept!.cases[i]!.score} |`);
      });
      expect(report[0]).toContain(String(kept!.score));
    }
  });
});

describe("a sent message", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("streams thinking, a tool call with its output and the answer, then settles with a title", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "en", signedIn: true, now: NOW });
    const user = collector();
    store.userChannel.subscribe(user);
    const row = store.createSession(IDS.agents.docs, {});
    expect(user.events.at(-1)).toMatchObject({ type: "session_created", sessionId: row.sessionId });
    const sub = collector();
    store.channel(row.sessionId)!.subscribe(sub);
    expect(store.startTask(row.sessionId, "What does the corpus say?")).toBe(true);
    expect(store.startTask(row.sessionId, "again")).toBe(false);
    expect(sub.events[0]).toEqual({ type: "task_state", state: "running" });
    expect(sub.messages[0]?.payload).toMatchObject({ type: "text", role: "user" });
    vi.advanceTimersByTime(30_000);
    const types = sub.messages.map(typeOf);
    for (const expected of [
      "partial_thinking",
      "thinking",
      "partial_tool_call",
      "tool_call",
      "tool_call_output",
      "partial_text",
      "text",
      "token_usage",
      "request_end",
    ]) {
      expect(types, expected).toContain(expected);
    }
    // The complete messages are history; the fragments never are.
    const history = store.transcript(row.sessionId)!.history.map(typeOf);
    expect(history.some((t) => t.startsWith("partial_"))).toBe(false);
    expect(history).toContain("text");
    expect(sub.events.at(-1)).toEqual({ type: "task_state", state: "idle" });
    expect(store.session(row.sessionId)?.title).toBeDefined();
    expect(user.events.some((e) => e.type === "session_title")).toBe(true);
  });

  it("stops on abort, leaving the Session idle with an abort event in its history", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "en", signedIn: true, now: NOW });
    const row = store.createSession(IDS.agents.docs, {});
    const sub = collector();
    store.channel(row.sessionId)!.subscribe(sub);
    store.startTask(row.sessionId, "hi");
    vi.advanceTimersByTime(1000);
    store.abort(row.sessionId);
    const count = sub.messages.length;
    vi.advanceTimersByTime(30_000);
    expect(sub.messages.length).toBe(count);
    expect(store.session(row.sessionId)?.status).toBe("idle");
    const last = store.transcript(row.sessionId)!.history.at(-1);
    expect(last && typeOf(last)).toBe("abort");
  });

  it("a Retry after the stop replays the reply without a new message, and only once", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "en", signedIn: true, now: NOW });
    const row = store.createSession(IDS.agents.docs, {});
    expect(store.retryTask(row.sessionId)).toBe(false);
    store.startTask(row.sessionId, "hi");
    vi.advanceTimersByTime(1000);
    store.abort(row.sessionId);
    const sub = collector();
    store.channel(row.sessionId)!.subscribe(sub);

    expect(store.retryTask(row.sessionId)).toBe(true);
    vi.advanceTimersByTime(30_000);

    const said = sub.messages.flatMap((m) => {
      const p = payloadOf(m);
      return p?.type === "text" ? [p.role] : [];
    });
    expect(said).toContain("assistant");
    expect(said).not.toContain("user");
    expect(store.session(row.sessionId)?.status).toBe("idle");
    expect(store.retryTask(row.sessionId)).toBe(false);
  });
});

describe("the evolution walkthrough", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reclaims completed rounds without deleting manual or unfinished Sessions", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "en", signedIn: true, now: NOW, evolutionDemo: true });
    const manual = store.createSession(IDS.agents.general, {});
    const completed = store.createSession(IDS.agents.general, {});
    store.startTask(completed.sessionId, rsiPrompt("en"));
    vi.advanceTimersByTime(30_000);
    const running = store.createSession(IDS.agents.general, {});
    store.startTask(running.sessionId, rsiPrompt("en"));
    const sub = collector();
    store.userChannel.subscribe(sub);
    store.clearEvolutionRounds();
    expect(store.session(completed.sessionId)).toBeUndefined();
    expect(store.transcript(completed.sessionId)).toBeUndefined();
    expect(store.session(manual.sessionId)).toBeDefined();
    expect(store.session(running.sessionId)?.status).toBe("running");
    expect(sub.events).toContainEqual({
      type: "session_deleted",
      sessionId: completed.sessionId,
      projectId: completed.projectId,
    });
    store.dispose();
  });

  it.each(["en", "zh"] as const)(
    "streams the %s evolution round once and finishes with the evaluated improvement",
    (lang) => {
      vi.useFakeTimers();
      const store = resetStore({ lang, signedIn: true, now: NOW, evolutionDemo: true });
      const row = store.createSession(store.f.chatDefaults.agentId!, {});
      const sub = collector();
      store.channel(row.sessionId)!.subscribe(sub);
      expect(store.startTask(row.sessionId, rsiPrompt(lang))).toBe(true);
      expect(store.startTask(row.sessionId, rsiPrompt(lang))).toBe(false);
      vi.advanceTimersByTime(14_500);
      const fragments = store.liveTail(row.sessionId)!.fragments;
      expect(fragments.some((m) => payloadOf(m)?.type === "partial_text")).toBe(true);
      vi.advanceTimersByTime(10_000);
      expect(store.session(row.sessionId)?.status).toBe("idle");
      const messages = store.transcript(row.sessionId)!.history;
      expect(
        messages.filter((m) => {
          const p = payloadOf(m);
          return p?.type === "text" && p.role === "user" && !m.origin;
        }),
      ).toHaveLength(1);
      expect(
        messages.some((m) => {
          const p = payloadOf(m);
          return p?.type === "tool_call" && p.name === "edit_file";
        }),
      ).toBe(true);
      expect(
        messages.filter((m) => {
          const p = payloadOf(m);
          return p?.type === "tool_call" && p.name === "run_subagent";
        }).length,
      ).toBeGreaterThan(1);
      const answer = messages.findLast((m) => {
        const p = payloadOf(m);
        return !m.origin && p?.type === "text" && p.role === "assistant";
      });
      const p = payloadOf(answer!);
      expect(p?.type === "text" && p.text).toContain(String(rsiReferenceScore()));
      expect(p?.type === "text" && p.text).toContain(String(rsiCandidateEvaluation().score));
      expect(textDeltas(sub.messages).length).toBeGreaterThan(1);
      store.dispose();
    },
  );

  it("holds the evolution stream and resumes the same turn", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "en", signedIn: true, now: NOW, evolutionDemo: true });
    const row = store.createSession(IDS.agents.general, {});
    const sub = collector();
    store.channel(row.sessionId)!.subscribe(sub);
    store.evolutionPlayback.setPaused(true);
    store.startTask(row.sessionId, rsiPrompt("en"));
    const start = sub.messages.length;
    vi.advanceTimersByTime(30_000);
    expect(sub.messages).toHaveLength(start);
    store.evolutionPlayback.setPaused(false);
    vi.advanceTimersByTime(6000);
    expect(sub.messages.length).toBeGreaterThan(start);
    store.evolutionPlayback.setPaused(true);
    const middle = sub.messages.length;
    vi.advanceTimersByTime(30_000);
    expect(sub.messages).toHaveLength(middle);
    expect(store.session(row.sessionId)?.status).toBe("running");
    store.evolutionPlayback.setPaused(false);
    vi.advanceTimersByTime(30_000);
    expect(store.session(row.sessionId)?.status).toBe("idle");
    expect(textDeltas(sub.messages).join("")).toContain(String(rsiCandidateEvaluation().score));
    store.dispose();
  });

  it("stops future evolution steps on abort and retries without echoing a second prompt", () => {
    vi.useFakeTimers();
    const store = resetStore({ lang: "en", signedIn: true, now: NOW, evolutionDemo: true });
    const row = store.createSession(IDS.agents.general, {});
    const sub = collector();
    store.channel(row.sessionId)!.subscribe(sub);
    store.startTask(row.sessionId, rsiPrompt("en"));
    vi.advanceTimersByTime(2000);
    store.evolutionPlayback.setPaused(true);
    store.abort(row.sessionId);
    store.evolutionPlayback.setPaused(false);
    const count = sub.messages.length;
    vi.advanceTimersByTime(30_000);
    expect(sub.messages).toHaveLength(count);
    expect(store.retryTask(row.sessionId)).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(store.session(row.sessionId)?.status).toBe("idle");
    const prompts = store.transcript(row.sessionId)!.history.filter((m) => {
      const p = payloadOf(m);
      return !m.origin && p?.type === "text" && p.role === "user";
    });
    expect(prompts).toHaveLength(1);
    expect(store.liveTail(row.sessionId)).toBeUndefined();
    store.dispose();
  });
});
