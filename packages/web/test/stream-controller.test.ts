/**
 * stream-controller.ts unit tests: buffer/replay phase machine, task_state as the
 * authoritative state while streaming (history-closing decision), the generation guard
 * against rebuild re-entrancy during replay, resync rebuild (clears the pending table +
 * keeps localDecisions), approval re-delivery keyed by origin composite key + missing
 * card backfill, the command-policy rule an approval names — and, for a call a history window folded, the whole call the approval carries in
 * place of the folded copy — the local answer time an optimistic resolveApproval stamps, and
 * history load failure/retry.
 *
 * Windowed history: a conversation opens on its newest 20 Q&A pairs and each scroll to the top
 * asks for 20 more; a page the server cut short at its byte budget still offers the history
 * before it; a user image the page carries by reference and the stream's inline copy of it
 * draw one picture.
 *
 * History over the stream (lib/history, the `history` stream's reads):
 * - Given a conversation opened, the first read asks for the newest Tasks within the first-paint
 *   budget and the fill behind them; once its window is on screen, older windows follow, each
 *   asking for the Tasks still missing, until 20 Tasks are on screen — and none once they are.
 * - Given the beginning reached before 20 Tasks, no further window is asked for, and nothing marks
 *   the beginning; only a window the reader scrolled up for, past those Tasks, says it is there.
 * - Given a window, its Tasks are the count its page gives (the server's): a prompt with its
 *   images is one.
 * - Given the first paint's backfill, the older row is one loading state from its first window to
 *   its last, keeping its last reading between them; a scroll-up meanwhile asks nothing more.
 * - Given a subagent spawned in a backfilled Task speaking again live, its history stays with it —
 *   also when it speaks, or its approval is re-sent, before that window has landed: the window's
 *   copy takes over the child, and no stray card is left in the newest Task. A live record the
 *   window also carries shows once (so does a child a resync's bridge reads again); a long
 *   streamed reply does not exhaust the log; and a card of the running Task the older child was
 *   bound to by position is let go for that Task's own child.
 * - Given an older window landing, the transcript below it is untouched: the same items, the
 *   same ids, so the reading position holds.
 * - Given a machine's read reporting progress, it shows as the window's until the window is on
 *   screen, then as the fill's until the fill ends, and an older window's as its own.
 * - Given the reader leaves (dispose), every read the conversation opened is closed — the fill
 *   behind the transcript included — and nothing it sends afterwards lands.
 * - Given a stream dropped mid-window and re-issued, frames sent again are not taken twice, and
 *   a window rebuilt under a new id replaces the one in part: every record lands once.
 * - Given a stream that lost frames, it is read again from scratch, a couple of times, and then
 *   the load fails with an error rather than a window with a hole in it.
 * - Given a read the server failed, the page is handed what failed with its words and the
 *   server's code, and it offers a report: a stream's error event carries no status, so whatever
 *   its code it reads as a failure.
 * - Given a stream that closes a window it never began (the server ends the stream after `done`),
 *   it is closed and read again, never left for the socket to re-issue for ever.
 * - Given a live event equal to a history record that came folded (a long thinking block), the
 *   event is dropped as a duplicate: the block is drawn once. So is a live tool output whose
 *   image the window carries by reference, or — a child's, with no Trace position — folded away.
 * - Given the window read waiting on the machine, Retry now opens it again.
 * - Given an item with folded values unfolded, each value is fetched by its ref, the item shows
 *   the whole values once all have arrived, and a failed fetch is said on the item and starts
 *   over on the next unfold. Its progress never runs back, even when the stream starts over.
 * - Given a resync while a value comes over, the rebuilt item joins the fetch running and ends
 *   whole; a later rebuild gives the item its whole value back at once, fetching nothing.
 * - Given the window on screen, a re-issue that builds the window again stays off the fill row.
 *
 * Resync with earlier windows on screen (the decision tree in stream-controller.ts `rebuild`):
 * - Given the refetched tail starting where the old one did, the earlier windows are kept.
 * - Given it starting later, the windows between are read while the old transcript stays on
 *   screen, cut at the old start by their Trace positions, and join the earlier ones; given a cut
 *   that cannot be proven, all of it is read again.
 * - Given records the disk had refused in the Trace by now, all of it is read again: told so, or
 *   on any resync after a window that held the mark of one, in the tail or an older one. And
 *   where another record is at the old start than before, the windows before it are read again.
 * - Given all of it read again, it reaches down to where the old transcript starts and replaces it
 *   in one step: what both hold keeps its id, and older windows and live records number on.
 * - Given a backfill window in flight, it is closed and nothing it sends lands; the backfill goes
 *   on behind the kept windows, and the newest read alone drives the older row.
 *
 * Resync whose read fails: the transcript stays, `unread` says why, and it is asked for again.
 * - What arrives meanwhile goes on in it, whole messages only, and is in the next one once, under
 *   the ids it had. The queued rows and the page hear of each event once.
 * - The open questions are the server's at every moment, while a read is under way too: one that is
 *   asked shows at once, one settled elsewhere goes, and a re-read asked for by a disk that took
 *   the records after all closes none, for the server doesn't say them again.
 * - Given messages that came meanwhile, however many and in whichever window, each is there once.
 *
 * Memory updates when session_meta falls before the window:
 * - Given a completed tail, loading it shows one update per topic, excluding the index.
 * - Given a running tail, edits received live show the same updates when the Task finishes.
 * - Given an older page, loading it adds that page's updates without mixing them into the tail.
 * - Given a reconnect, rebuilding the tail preserves its updates without duplicating them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isReportable } from "../src/lib/report";
import {
  approvalDecision,
  assistantText,
  compactionBegin,
  compactionEnd,
  imageUrlMessage,
  partialText,
  partialToolCallOutput,
  requestBegin,
  requestEnd,
  sessionMeta,
  taskBegin,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
  type AmspRecord,
  type TokenCounts,
} from "@prismshadow/amsp";

import type {
  HistoryMessage,
  MessagesLiveTail,
  MessagesPageInfo,
  PendingFollowUpInfo,
  PendingSteeringInfo,
  ServerEvent,
  SessionStatus,
} from "@prismshadow/penguin-server/api";
import type { HistoryStreamQuery } from "../src/api/sse";
import {
  FIRST_PAINT_BYTES,
  OLDER_UNITS,
  TAIL_UNITS,
  createStreamController,
} from "../src/lib/amsp/stream-controller";
import type {
  HistoryTransfer,
  StreamController,
  StreamControllerDeps,
} from "../src/lib/amsp/stream-controller";
import { RECORD_UNSAVED, elideHistoryRecord } from "@prismshadow/penguin-core/interfaces";
import { FakeHistoryStream, deliver, progressOf, windowEvents } from "./helpers/history-stream";
import {
  approvalKey,
  buildDedupIndex,
  findToolCard,
  isDuplicate,
} from "../src/lib/amsp/stream-model";
import type {
  AssistantTextItem,
  ChatItem,
  TaskStatsItem,
  ToolCallItem,
  UserImageItem,
} from "../src/lib/amsp/stream-model";

/** Override a message timestamp (constructor defaults to the current time). */
function at<M extends AmspRecord>(msg: M, ts: string): M {
  return { ...msg, timestamp: ts };
}

function counts(total: number): TokenCounts {
  return { cache_read: 0, cache_write: 0, output: 0, total };
}

/** Flush microtasks/macrotasks: let async loads started inside rebuild finish. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Harness {
  controller: StreamController;
  stream: FakeHistoryStream;
  states: SessionStatus[];
  returnedSteering: PendingSteeringInfo[][];
  errors: Array<string | null>;
  loadings: boolean[];
  transfers: HistoryTransfer[];
  /** History reads opened so far. */
  loadCalls: () => number;
  /** The query of each history read, in the order they were opened. */
  queries: () => HistoryStreamQuery[];
  /** Answers the oldest open window read (a tail, or the whole transcript) with a window. */
  resolveLoad: (
    messages: AmspRecord[],
    live?: MessagesLiveTail,
    serverNowMs?: number | null,
    page?: MessagesPageInfo,
  ) => void;
  /** Fails the oldest open window read. */
  rejectLoad: (err: Error) => void;
  /** What each reported failure threw, beside its words (`errors`). */
  causes: unknown[];
  /** Answers the oldest open older-window read (`before`). */
  resolveOlder: (messages: AmspRecord[], page: MessagesPageInfo) => void;
  /** Fails the oldest open older-window read. */
  rejectOlder: (err: Error) => void;
}

const isWindowRead = (q: HistoryStreamQuery) => q.kind === "tail" || q.kind === "full";
const isOlderRead = (q: HistoryStreamQuery) => q.kind === "before";

function createHarness(over: Partial<StreamControllerDeps> = {}): Harness {
  const stream = new FakeHistoryStream();
  const states: SessionStatus[] = [];
  const returnedSteering: PendingSteeringInfo[][] = [];
  const errors: Array<string | null> = [];
  const causes: unknown[] = [];
  const loadings: boolean[] = [];
  const transfers: HistoryTransfer[] = [];
  const controller = createStreamController({
    sessionId: "s1",
    openHistory: stream.open,
    openBody: stream.openBody,
    onTransfer: (t) => transfers.push(t),
    onTaskState: (s) => states.push(s),
    onReturnedSteering: (items) => returnedSteering.push(items),
    onLoading: (l) => loadings.push(l),
    onError: (e, cause) => {
      errors.push(e);
      causes.push(cause);
    },
    onModelChange: () => {},
    onPendingChange: () => {},
    now: () => 1_000_000,
    ...over,
  });
  return {
    controller,
    stream,
    states,
    returnedSteering,
    errors,
    causes,
    loadings,
    transfers,
    loadCalls: () => stream.reads.length,
    queries: () => stream.reads.map((r) => r.query),
    resolveLoad: (messages, live, serverNowMs, page) =>
      stream.window(stream.next(isWindowRead), {
        messages: messages as HistoryMessage[],
        ...(live !== undefined ? { live } : {}),
        ...(serverNowMs !== undefined ? { serverNowMs } : {}),
        ...(page !== undefined ? { page } : {}),
      }),
    rejectLoad: (err) => stream.fail(stream.next(isWindowRead), err.message),
    resolveOlder: (messages, page) =>
      stream.window(stream.next(isOlderRead), { messages: messages as HistoryMessage[], page }),
    rejectOlder: (err) => stream.fail(stream.next(isOlderRead), err.message),
  };
}

/** The first read's query: the newest Tasks within the first-paint budget, and (on a first load) the fill. */
const FIRST_PAINT = { kind: "tail", limit: TAIL_UNITS, budget: FIRST_PAINT_BYTES } as const;

/**
 * Shorthand for a page envelope (zeroed priors unless overridden). `units` is the server's count
 * of the Tasks the window holds: one, as most windows here hold, unless the case says otherwise.
 */
function pageInfo(over: Partial<MessagesPageInfo> = {}): MessagesPageInfo {
  return {
    earlierTurns: 0,
    units: 1,
    prior: {
      subagentTokens: 0,
      elapsedMs: 0,
      apiMs: 0,
      toolMs: 0,
      sessionTokens: 0,
      contextTokens: 0,
    },
    ...over,
  };
}

const HISTORY_TASK: AmspRecord[] = [
  at(userText("question"), "2026-07-05T00:00:00.000Z"),
  at(assistantText("answer"), "2026-07-05T00:00:03.000Z"),
  at(tokenUsage(counts(1000), counts(1000)), "2026-07-05T00:00:05.000Z"),
];

/** After everything in `HISTORY_TASK`. */
const LATER = "2026-07-05T00:01:00.000Z";

/** `n` Tasks of one question and one answer each, a minute apart on day `day`. */
const turns = (n: number, day = "04"): AmspRecord[] =>
  Array.from({ length: n }, (_, i) => {
    const minute = String(i).padStart(2, "0");
    return [
      at(userText(`question ${i}`), `2026-07-${day}T00:${minute}:00.000Z`),
      at(assistantText(`answer ${i}`), `2026-07-${day}T00:${minute}:30.000Z`),
    ];
  }).flat();

/** `msg` as a window carries it: at its place in the Trace (`<file>:<ordinal>`, the cursors' terms). */
function placed<M extends AmspRecord>(msg: M, position: string): M & HistoryMessage {
  const [fileIndex, ordinal] = position.split(":").map(Number) as [number, number];
  return { ...msg, tracePosition: { fileIndex, ordinal } };
}

describe("the running Task's live anchor is back-dated from the server's clock at read time", () => {
  it("counts an event still in flight, which the Trace's own span cannot see", async () => {
    const h = createHarness();
    const p = h.controller.load();
    // Still running, so the Task stays open. Its last Trace entry is 5s in, but the server's
    // clock says 300s have passed — a tool has been executing throughout, appending nothing.
    h.controller.handleServer({ type: "task_state", state: "running" });
    h.resolveLoad(HISTORY_TASK, undefined, Date.parse("2026-07-05T00:05:00.000Z"));
    await p;
    expect(h.controller.model.taskOpen).toBe(true);
    // The harness's local clock is 1_000_000, nothing like the server's: the anchor is
    // back-dated by the full 300s the server reports, not by the 5s the Trace shows.
    expect(1_000_000 - h.controller.model.taskStartLocalMs).toBe(300_000);
  });

  it("falls back to the Trace's span when no Date header came back", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" });
    h.resolveLoad(HISTORY_TASK, undefined, null);
    await p;
    expect(1_000_000 - h.controller.model.taskStartLocalMs).toBe(5_000);
  });
});

/**
 * A steering message sent into the running Task waits in the composer's queued tray until the
 * agent takes it in, then its delivered bubble takes its place (pending-steering.ts):
 * - Given a reload while it waits, it is there again once the history is on screen.
 * - Given its delivery — the mirror losing it, then its record — the message is on screen
 *   exactly once after every event, and the delivered copy knows it replaced the queued row.
 * - Given a server that sends the record first, the same.
 * - Given two delivered at one boundary, they hand over one at a time.
 * - Given it taken back in another tab, it leaves with the next record; taken back on this page,
 *   at once.
 * - Given the run ending, it leaves at once (the composer takes it back).
 */
describe("a queued steering message gives way to its delivery in one update", () => {
  const pending = (id: string, text: string): PendingSteeringInfo => ({
    id,
    text,
    images: 0,
    files: 0,
  });
  const delivery = (text: string) => userText(`[user_steering]\n${text}\n[/user_steering]`);
  const running = (...items: PendingSteeringInfo[]): ServerEvent => ({
    type: "task_state",
    state: "running",
    ...(items.length > 0 ? { pendingSteering: items } : {}),
  });
  /** Every copy of `text` on screen: a queued row, or the delivered bubble. */
  const copies = (h: Harness, text: string): string[] => [
    ...h.controller.pendingSteering.filter((p) => p.text === text).map(() => "pending"),
    ...h.controller.model.items
      .filter((i) => i.kind === "user_steering" && i.text === text)
      .map(() => "delivered"),
  ];
  async function live(...snapshot: PendingSteeringInfo[]): Promise<Harness> {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer(running(...snapshot));
    h.resolveLoad(HISTORY_TASK.slice(0, 2));
    await p;
    return h;
  }

  it("is back after a reload, from the mirror the subscription snapshot carries", async () => {
    const h = await live(pending("st-1", "hold on"));
    expect(copies(h, "hold on")).toEqual(["pending"]);
  });

  it("is on screen exactly once through its delivery, and the delivered copy does not enter again", async () => {
    const h = await live(pending("st-1", "hold on"));
    h.controller.handleServer(running());
    expect(copies(h, "hold on")).toEqual(["pending"]);
    h.controller.handleRecord(delivery("hold on"));
    expect(copies(h, "hold on")).toEqual(["delivered"]);
    const item = h.controller.model.items.find((i) => i.kind === "user_steering");
    expect(item).toMatchObject({ replacesPending: true });
  });

  it("hands over the same way when the record comes before the mirror", async () => {
    const h = await live(pending("st-1", "hold on"));
    h.controller.handleRecord(delivery("hold on"));
    expect(copies(h, "hold on")).toEqual(["delivered"]);
    h.controller.handleServer(running());
    expect(copies(h, "hold on")).toEqual(["delivered"]);
  });

  it("hands over two delivered at one boundary one at a time", async () => {
    const h = await live(pending("a", "first"), pending("b", "second"));
    h.controller.handleServer(running(pending("b", "second")));
    h.controller.handleRecord(delivery("first"));
    expect([copies(h, "first"), copies(h, "second")]).toEqual([["delivered"], ["pending"]]);
    h.controller.handleServer(running());
    expect(copies(h, "second")).toEqual(["pending"]);
    h.controller.handleRecord(delivery("second"));
    expect([copies(h, "first"), copies(h, "second")]).toEqual([["delivered"], ["delivered"]]);
  });

  it("leaves with the next record when it was taken back in another tab", async () => {
    const h = await live(pending("st-1", "hold on"));
    h.controller.handleServer(running());
    h.controller.handleRecord(assistantText("still working"));
    expect(copies(h, "hold on")).toEqual([]);
  });

  it("leaves at once when this page took it back", async () => {
    const h = await live(pending("st-1", "hold on"));
    h.controller.forgetSteering("st-1");
    expect(copies(h, "hold on")).toEqual([]);
    // The mirror that follows agrees, and changes nothing.
    h.controller.handleServer(running());
    expect(copies(h, "hold on")).toEqual([]);
  });

  it("leaves at once when the run ends before delivering it", async () => {
    const h = await live(pending("st-1", "hold on"));
    h.controller.handleServer({
      type: "task_state",
      state: "idle",
      returnedSteering: [pending("st-1", "hold on")],
    });
    expect(copies(h, "hold on")).toEqual([]);
  });
});

/**
 * A follow-up waits in the composer's queue until the run ends and the next one takes it; its row
 * then gives way to its message in the transcript (pending-follow-ups.ts):
 * - Given a reload while it waits, its row is there before the history is.
 * - Given the next run taking it, the message is on screen exactly once after every event, also
 *   while that run connects its tools and says so; until its record, its row says it is starting.
 * - Given an older server, which sends the record first, the same.
 * - Given another one behind it, that one stays, and one added meanwhile joins it.
 * - Given it taken back, or a run that ends before it recorded anything, its row leaves at once.
 * - Given a steer that interrupts the run, it changes from one queue to the other in one update.
 */
describe("a queued follow-up gives way to its message in one update", () => {
  const waiting = (id: string, text: string): PendingFollowUpInfo => ({
    id,
    text,
    images: 0,
    files: 0,
  });
  const state = (now: SessionStatus, ...queue: PendingFollowUpInfo[]): ServerEvent => ({
    type: "task_state",
    state: now,
    ...(queue.length > 0 ? { queued: queue.length, pendingFollowUps: queue } : {}),
  });
  /** Every copy of `text` on screen: a queued row (`starting` once a run has it), or the message. */
  const copies = (h: Harness, text: string): string[] => [
    ...h.controller.pendingFollowUps
      .filter((p) => p.text === text)
      .map((p) => (p.starting === true ? "starting" : "waiting")),
    ...h.controller.model.items
      .filter((i) => i.kind === "user_text" && i.text === text)
      .map(() => "message"),
  ];
  const later = <M extends AmspRecord>(msg: M) => at(msg, "2026-07-05T00:01:00.000Z");
  /** A conversation at rest between two runs, `queue` waiting. */
  async function between(...queue: PendingFollowUpInfo[]): Promise<Harness> {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer(state("running", ...queue));
    h.resolveLoad(HISTORY_TASK);
    await p;
    h.controller.handleServer(state("idle", ...queue));
    return h;
  }

  it("is there before the history is", () => {
    const h = createHarness();
    void h.controller.load();
    h.controller.handleServer(state("running", waiting("a", "next up")));
    expect(copies(h, "next up")).toEqual(["waiting"]);
    h.controller.handleServer(state("running"));
    expect(copies(h, "next up")).toEqual([]);
  });

  it("is on screen exactly once while the next run starts with it", async () => {
    const h = await between(waiting("a", "next up"));
    expect(copies(h, "next up")).toEqual(["waiting"]);
    h.controller.handleServer(state("running"));
    expect(copies(h, "next up")).toEqual(["starting"]);
    h.controller.handleServer(state("running"));
    h.controller.handleRecord(later(taskBegin()));
    expect(copies(h, "next up")).toEqual(["starting"]);
    h.controller.handleRecord(later(userText("next up")));
    expect(copies(h, "next up")).toEqual(["message"]);
    // Drawn at once where its row stood, with no entrance; another message has one.
    h.controller.handleRecord(later(userText("something else")));
    expect(h.controller.model.items.filter((i) => i.kind === "user_text").slice(-2)).toMatchObject([
      { text: "next up", replacesPending: true },
      { text: "something else" },
    ]);
    expect(h.controller.model.items.at(-1)).not.toHaveProperty("replacesPending");
  });

  it("hands over the same way when the record comes before the state", async () => {
    const h = await between(waiting("a", "next up"), waiting("b", "and then"));
    h.controller.handleRecord(later(userText("next up")));
    expect(copies(h, "next up")).toEqual(["message"]);
    h.controller.handleServer(state("running", waiting("b", "and then")));
    expect(copies(h, "next up")).toEqual(["message"]);
    expect(copies(h, "and then")).toEqual(["waiting"]);
  });

  it("leaves the ones behind it waiting, and takes one more meanwhile", async () => {
    const h = await between(waiting("a", "next up"), waiting("b", "and then"));
    h.controller.handleServer(state("running", waiting("b", "and then")));
    h.controller.handleServer(state("running", waiting("b", "and then"), waiting("c", "last")));
    expect(h.controller.pendingFollowUps.map((p) => p.id)).toEqual(["a", "b", "c"]);
    h.controller.handleRecord(later(userText("next up")));
    expect(h.controller.pendingFollowUps.map((p) => p.id)).toEqual(["b", "c"]);
  });

  it("leaves at once when it was taken back, or when its run ends with nothing recorded", async () => {
    const back = await between(waiting("a", "next up"));
    back.controller.handleServer(state("idle"));
    expect(copies(back, "next up")).toEqual([]);

    const ended = await between(waiting("a", "next up"));
    ended.controller.handleServer(state("running"));
    ended.controller.handleServer(state("idle"));
    expect(copies(ended, "next up")).toEqual([]);

    const running = await between();
    running.controller.handleServer(state("running", waiting("a", "next up")));
    running.controller.handleServer(state("running"));
    expect(copies(running, "next up")).toEqual([]);
  });

  it("takes over the row of a steer that interrupts the run", async () => {
    const h = await between();
    const steer = waiting("st-1", "stop here");
    h.controller.handleServer({
      ...state("running"),
      pendingSteering: [steer],
    } as ServerEvent);
    h.controller.handleServer(state("running", { ...steer, interrupt: true }));
    expect(h.controller.pendingSteering).toEqual([]);
    expect(copies(h, "stop here")).toEqual(["waiting"]);
  });
});

describe("in-stream task_state is the authoritative running state (history-closing decision)", () => {
  it("subscription snapshot idle: history closes, producing the last Task's stats row", async () => {
    const h = createHarness();
    const p = h.controller.load();
    // Connection comes first: the snapshot arrives before history, so it's buffered.
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK);
    await p;
    expect(h.states).toContain("idle");
    expect(h.controller.model.items.map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
    ]);
  });

  it("the same idle said again draws nothing: a conversation that comes back hears it each time", async () => {
    const onModelChange = vi.fn();
    const h = createHarness({ onModelChange });
    const p = h.controller.load();
    h.resolveLoad(HISTORY_TASK);
    await p;
    onModelChange.mockClear();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    expect(onModelChange).toHaveBeenCalledTimes(1);
    h.controller.handleServer({ type: "task_state", state: "idle" });
    expect(onModelChange).toHaveBeenCalledTimes(1);
  });

  it("subscription snapshot running: no early close; only the later idle event closes", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" });
    h.resolveLoad(HISTORY_TASK);
    await p;
    expect(h.controller.model.items.some((i) => i.kind === "task_stats")).toBe(false);
    // The real flip event arrives (live phase) → closes out.
    h.controller.handleServer({ type: "task_state", state: "idle" });
    expect(h.controller.model.items.some((i) => i.kind === "task_stats")).toBe(true);
  });

  it("no close on the list snapshot while the stream snapshot is missing; a late idle snapshot completes the same close", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad(HISTORY_TASK);
    await p;
    // No in-stream state at all → doesn't close out (list snapshot isn't trusted).
    expect(h.controller.model.items.some((i) => i.kind === "task_stats")).toBe(false);
    h.controller.handleServer({ type: "task_state", state: "idle" });
    expect(h.controller.model.items.some((i) => i.kind === "task_stats")).toBe(true);
  });

  it("task_state during buffering reports to the input area immediately (without waiting for history replay)", async () => {
    const h = createHarness();
    void h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" });
    // History hasn't returned yet, but state is already reported.
    expect(h.states).toEqual(["running"]);
  });

  it("reports steering the run handed back, so the composer can take it into its draft", async () => {
    const h = createHarness();
    void h.controller.load();
    // The interrupt case: the run went idle and reported the message it never delivered.
    h.controller.handleServer({
      type: "task_state",
      state: "idle",
      returnedSteering: [{ id: "st-1", text: "wait", images: 0, files: 1 }],
    });
    // Once the composer has taken it, the next event omits the field — reported as empty.
    h.controller.handleServer({ type: "task_state", state: "idle" });
    expect(h.returnedSteering).toEqual([[{ id: "st-1", text: "wait", images: 0, files: 1 }], []]);
  });

  it("closes the current Task before an auto-started queued follow-up begins", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({
      type: "task_state",
      state: "running",
      queued: 1,
    });
    h.resolveLoad(HISTORY_TASK);
    await p;

    // Server ordering for a queued follow-up: current run flips idle, then launchTask publishes
    // the queued user input before its running state. The first idle must seal Task 1 before that.
    h.controller.handleServer({ type: "task_state", state: "idle", queued: 1 });
    h.controller.handleRecord(at(userText("follow-up"), "2026-07-05T00:01:00.000Z"));
    h.controller.handleServer({ type: "task_state", state: "running", queued: 0 });
    h.controller.handleRecord(at(assistantText("follow-up answer"), "2026-07-05T00:01:03.000Z"));
    h.controller.handleRecord(
      at(tokenUsage(counts(1400), counts(400)), "2026-07-05T00:01:05.000Z"),
    );
    h.controller.handleServer({ type: "task_state", state: "idle", queued: 0 });

    const stats = h.controller.model.items.filter(
      (item) => item.kind === "task_stats",
    ) as TaskStatsItem[];
    expect(stats.map((item) => item.assistantText)).toEqual(["answer", "follow-up answer"]);
  });
});

describe("approval re-delivery (origin composite key + missing-card backfill)", () => {
  it("child-session approval re-delivery: builds the nested card from toolCall when none is found; repeated re-delivery builds no duplicate", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad([]);
    await p;
    const tc = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"rm -rf x"}', toolCallId: "t1" }),
      "c1",
    );
    const ev: ServerEvent = { type: "approval_request", toolCall: tc, origin: ["c1"] };
    h.controller.handleServer(ev);
    // The pending table is keyed by origin composite key.
    expect(h.controller.pendingApprovals.has(approvalKey(["c1"], "t1"))).toBe(true);
    expect(h.controller.pendingApprovals.has(approvalKey(undefined, "t1"))).toBe(false);
    // The nested card is backfilled (child-session messages aren't in the parent Trace;
    // without this mechanism, the approval button has nowhere to render).
    const card = findToolCard(h.controller.model, ["c1"], "t1");
    expect(card).not.toBeNull();
    expect((card as ToolCallItem).name).toBe("exec_command");
    // Repeated re-delivery (reconnect) doesn't create a duplicate card.
    h.controller.handleServer(ev);
    const sub = h.controller.model.subagents.get("c1")!;
    expect(sub.items.filter((i) => i.kind === "tool_call")).toHaveLength(1);
  });

  it("main-session approval re-delivery: no duplicate card when history already has one", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const tc = toolCall({ name: "write_file", arguments: "{}", toolCallId: "t2" });
    h.resolveLoad([at(tc, "2026-07-05T00:00:00.000Z")]);
    await p;
    h.controller.handleServer({ type: "approval_request", toolCall: tc });
    expect(h.controller.model.items.filter((i) => i.kind === "tool_call")).toHaveLength(1);
    expect(h.controller.pendingApprovals.has(approvalKey(undefined, "t2"))).toBe(true);
  });

  it("an approval a command-policy rule asked for keeps the rule, for the card to name", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad([]);
    await p;
    const tc = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"npm publish"}',
      toolCallId: "t3",
    });
    h.controller.handleServer({
      type: "approval_request",
      toolCall: tc,
      reason: { kind: "policy", rule: "package-publish" },
    });
    expect(h.controller.pendingApprovals.get(approvalKey(undefined, "t3"))?.reason).toEqual({
      kind: "policy",
      rule: "package-publish",
    });
  });

  it("a pending approval re-delivered after a reload shows the whole call it asks about, not the folded history copy", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" });
    const content = Array.from({ length: 800 }, (_, i) => `line ${i} ${"y".repeat(30)}`).join("\n");
    const call = at(
      toolCall({
        name: "write_file",
        arguments: JSON.stringify({ file_path: "/w/big.txt", content }),
        toolCallId: "w1",
      }),
      "2026-07-05T00:00:01.000Z",
    );
    // The window folds the file's content; the server re-sends the pending approval whole.
    const source = { agentId: "a1", sessionId: "s1", fileIndex: 1, ordinal: 1 };
    const { record: folded, elided } = elideHistoryRecord(call, source);
    expect(elided).toHaveLength(1);
    h.controller.handleServer({ type: "approval_request", toolCall: call });
    h.resolveLoad([HISTORY_TASK[0]!, folded], undefined, null, pageInfo());
    await p;
    const card = findToolCard(h.controller.model, [], "w1")!;
    expect(JSON.parse(card.argumentsText)).toEqual({ file_path: "/w/big.txt", content });
    expect(card.elidedCall).toBeUndefined();
  });

  it("approval_decision events remove the matching pending entry by origin composite key", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad([]);
    await p;
    const tc = withOrigin(toolCall({ name: "x", arguments: "{}", toolCallId: "t1" }), "c1");
    h.controller.handleServer({ type: "approval_request", toolCall: tc, origin: ["c1"] });
    expect(h.controller.pendingApprovals.size).toBe(1);
    h.controller.handleRecord(withOrigin(approvalDecision("allow", "t1"), "c1"));
    expect(h.controller.pendingApprovals.size).toBe(0);
  });

  it("keeps the question's id for its answer, and drops a question that is closed without one", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad([]);
    await p;
    const tc = withOrigin(toolCall({ name: "x", arguments: "{}", toolCallId: "t1" }), "c1");
    const origin = ["c1"];
    h.controller.handleServer({ type: "approval_request", id: "q1", toolCall: tc, origin });
    expect([...h.controller.pendingApprovals.values()].map((a) => a.id)).toEqual(["q1"]);
    h.controller.handleServer({ type: "approval_closed", id: "q1", toolCallId: "t1", origin });
    expect(h.controller.pendingApprovals.size).toBe(0);
  });

  it("approval_closed takes back the question of a stopped subagent, and no other under the same id", async () => {
    const tc = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" });
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad([]);
    await p;
    for (const origin of [["c1"], ["c2"]]) {
      h.controller.handleServer({ type: "approval_request", toolCall: tc, origin });
    }
    h.controller.handleServer({ type: "approval_closed", toolCallId: "t1", origin: ["c1"] });
    expect([...h.controller.pendingApprovals.keys()]).toEqual([approvalKey(["c2"], "t1")]);
  });

  it("an optimistic resolveApproval stamps this end's answer time, and the later approval_decision fills approvalAtMs without moving it", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const tc = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"pnpm dev"}',
      toolCallId: "t1",
    });
    h.resolveLoad([at(tc, "2026-07-05T00:00:00.000Z")]);
    await p;
    h.controller.handleServer({ type: "approval_request", id: "first", toolCall: tc });
    h.controller.resolveApproval(approvalKey(undefined, "t1"), "first");
    const card = findToolCard(h.controller.model, undefined, "t1") as ToolCallItem;
    // The injected clock: clicking removes the pending entry a broadcast before the decision
    // event, and the card carries the moment this end answered for that whole window.
    expect(card.localApprovalAtMs).toBe(1_000_000);
    expect(card.approvalAtMs).toBeUndefined();

    // The event arrives afterwards. approvalAtMs takes the server timestamp — noteApprovalWait
    // subtracts another server time from it, so it must never be handed a local clock — while
    // the local stamp stays put, which is what keeps an elapsed-time gate reading it
    // local-first from seeing its start time move and restarting.
    h.controller.handleRecord(at(approvalDecision("allow", "t1"), "2026-07-05T00:00:05.000Z"));
    expect(card.approvalAtMs).toBe(Date.parse("2026-07-05T00:00:05.000Z"));
    expect(card.localApprovalAtMs).toBe(1_000_000);
  });

  it("keeps a call that is asked again when the answer to its first question returns after it", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad([]);
    await p;
    const tc = toolCall({ name: "write_file", arguments: "{}", toolCallId: "t1" });
    const key = approvalKey(undefined, "t1");
    h.controller.handleServer({ type: "approval_request", id: "first", toolCall: tc });
    h.controller.markLocalDecision("t1");
    // The path leads elsewhere by now: the server asks again before it answers the press.
    const outside = [{ argument: "file_path", path: "/srv/notes.md", moved: true as const }];
    h.controller.handleServer({ type: "approval_request", id: "second", toolCall: tc, outside });
    h.controller.resolveApproval(key, "first");
    expect(h.controller.pendingApprovals.get(key)?.outside).toEqual(outside);
    // Whoever answers the second question, the first answer here no longer speaks for it.
    h.controller.handleRecord(approvalDecision("deny", "t1"));
    const card = findToolCard(h.controller.model, undefined, "t1") as ToolCallItem;
    expect(card.decisionSource).toBe("remote");
  });
});

describe("a record the stream delivers after the window that holds it was built", () => {
  const [question, answer] = HISTORY_TASK as [AmspRecord, AmspRecord];
  const load = async (records: AmspRecord[]) => {
    const h = createHarness();
    h.controller.handleServer({ type: "task_state", state: "running" });
    const done = h.controller.load();
    h.resolveLoad(records);
    await done;
    return h;
  };
  const kinds = (h: Harness) => h.controller.model.items.map((i) => i.kind);

  // The server writes a record before it publishes it, and a window can be read in between.
  it("is drawn once", async () => {
    const h = await load([question]);
    h.controller.handleRecord(question, "e1-1");
    h.controller.handleRecord(answer, "e1-2");
    expect(kinds(h)).toEqual(["user_text", "assistant_text"]);
  });

  it("is drawn once when a subagent's record comes first", async () => {
    const h = await load([question, answer]);
    h.controller.handleRecord(withOrigin(at(assistantText("child"), LATER), "c1"), "e1-1");
    h.controller.handleRecord(question, "e1-2");
    h.controller.handleRecord(answer, "e1-3");
    expect(kinds(h).filter((kind) => kind !== "subagent")).toEqual(["user_text", "assistant_text"]);
  });

  // The window can hold a message its run has not written yet; the run announces its start first.
  it("is drawn once when the run's own start is announced before it", async () => {
    const h = await load([...turns(2), question]);
    h.controller.handleRecord(at(taskBegin(), LATER), "e1-1");
    h.controller.handleRecord(question, "e1-2");
    h.controller.handleRecord(at(assistantText("answer"), LATER), "e1-3");
    expect(kinds(h).filter((kind) => kind === "user_text")).toHaveLength(3);
  });

  it("does not swallow the same words sent again", async () => {
    const h = await load([question]);
    h.controller.handleRecord(question, "e1-1");
    h.controller.handleRecord(at(userText("question"), LATER), "e1-2");
    expect(kinds(h)).toEqual(["user_text", "user_text"]);
  });
});

describe("a record the stream delivers after the window that holds it was built", () => {
  const [question, answer] = HISTORY_TASK as [AmspRecord, AmspRecord];
  const load = async (records: AmspRecord[]) => {
    const h = createHarness();
    h.controller.handleServer({ type: "task_state", state: "running" });
    const done = h.controller.load();
    h.resolveLoad(records);
    await done;
    return h;
  };
  const kinds = (h: Harness) => h.controller.model.items.map((i) => i.kind);

  // The server writes a record before it publishes it, and a window can be read in between.
  it("is drawn once", async () => {
    const h = await load([question]);
    h.controller.handleRecord(question, "e1-1");
    h.controller.handleRecord(answer, "e1-2");
    expect(kinds(h)).toEqual(["user_text", "assistant_text"]);
  });

  it("is drawn once when a subagent's record comes first", async () => {
    const h = await load([question, answer]);
    h.controller.handleRecord(withOrigin(at(assistantText("child"), LATER), "c1"), "e1-1");
    h.controller.handleRecord(question, "e1-2");
    h.controller.handleRecord(answer, "e1-3");
    expect(kinds(h).filter((kind) => kind !== "subagent")).toEqual(["user_text", "assistant_text"]);
  });

  // The window can hold a message its run has not written yet; the run announces its start first.
  it("is drawn once when the run's own start is announced before it", async () => {
    const h = await load([...turns(2), question]);
    h.controller.handleRecord(at(taskBegin(), LATER), "e1-1");
    h.controller.handleRecord(question, "e1-2");
    h.controller.handleRecord(at(assistantText("answer"), LATER), "e1-3");
    expect(kinds(h).filter((kind) => kind === "user_text")).toHaveLength(3);
  });

  it("does not swallow the same words sent again", async () => {
    const h = await load([question]);
    h.controller.handleRecord(question, "e1-1");
    h.controller.handleRecord(at(userText("question"), LATER), "e1-2");
    expect(kinds(h)).toEqual(["user_text", "user_text"]);
  });
});

describe("resync rebuild", () => {
  it("rebuild clears the pending-approval table; still-pending requests the server re-delivers afterwards rebuild naturally (#28)", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad([]);
    await p;
    const tc = toolCall({ name: "x", arguments: "{}", toolCallId: "t1" });
    h.controller.handleServer({ type: "approval_request", toolCall: tc });
    expect(h.controller.pendingApprovals.size).toBe(1);

    h.controller.handleServer({ type: "resync_required" });
    // Approvals already decided during the disconnect leave no residual button.
    expect(h.controller.pendingApprovals.size).toBe(0);
    // The server re-delivers the still-pending request on the same connection
    // (buffered during rebuild, rebuilt after replay).
    h.controller.handleServer({ type: "approval_request", toolCall: tc });
    h.resolveLoad([at(tc, "2026-07-05T00:00:00.000Z")]);
    await flush();
    expect(h.controller.pendingApprovals.size).toBe(1);
  });

  it.each([[[]], [["c1"]]])(
    "an approval kept through such a rebuild has its card, though the history lacks its call (origin %j)",
    async (origin) => {
      const h = createHarness();
      const p = h.controller.load();
      h.resolveLoad([]);
      await p;
      const tc = toolCall({ name: "x", arguments: "{}", toolCallId: "t1" });
      const asked: ServerEvent = { type: "approval_request", toolCall: tc, origin };
      h.controller.handleServer(asked);
      h.controller.handleServer({ type: "resync_required", filled: true });
      h.resolveLoad([]);
      await flush();
      expect(h.controller.pendingApprovals.size).toBe(1);
      expect(findToolCard(h.controller.model, origin, "t1")).not.toBeNull();
    },
  );

  it("rebuild keeps localDecisions: approvals clicked locally still show as manual after replay (#22)", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const tc = at(
      toolCall({ name: "x", arguments: "{}", toolCallId: "t1" }),
      "2026-07-05T00:00:00.000Z",
    );
    h.resolveLoad([tc]);
    await p;
    h.controller.markLocalDecision("t1");

    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad([tc, at(approvalDecision("allow", "t1"), "2026-07-05T00:00:01.000Z")]);
    await flush();
    const card = h.controller.model.items.find((i) => i.kind === "tool_call") as ToolCallItem;
    expect(card.decision).toBe("allow");
    expect(card.decisionSource).toBe("manual");
  });

  it("an answer that came too late is not kept as this person's", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const tc = at(
      toolCall({ name: "x", arguments: "{}", toolCallId: "t1" }),
      "2026-07-05T00:00:00.000Z",
    );
    h.resolveLoad([tc]);
    await p;
    h.controller.markLocalDecision("t1");
    // Somebody else's refusal lands first, and the server turns this end's answer away.
    h.controller.handleRecord(at(approvalDecision("deny", "t1"), "2026-07-05T00:00:01.000Z"));
    const card = () => h.controller.model.items.find((i) => i.kind === "tool_call") as ToolCallItem;
    expect(card().decisionSource).toBe("manual");
    h.controller.forgetLocalDecision([], "t1");
    expect(card().decisionSource).toBe("remote");

    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad([tc, at(approvalDecision("deny", "t1"), "2026-07-05T00:00:01.000Z")]);
    await flush();
    expect(card().decisionSource).toBe("remote");
  });

  it("resync during replay: the current round is voided and the remaining buffer moves to the new round, with no reordering or duplication (#21/#26)", async () => {
    const h = createHarness();
    const p = h.controller.load();
    // Buffer: old event A → resync_required → task_state:idle (server re-delivery order).
    h.controller.handleRecord(at(assistantText("old event A"), "2026-07-05T00:00:01.000Z"));
    h.controller.handleServer({ type: "resync_required" });
    h.controller.handleServer({ type: "task_state", state: "idle" });
    // First round of history returns: replaying up to resync_required invalidates this round.
    h.resolveLoad([at(userText("question"), "2026-07-05T00:00:00.000Z")]);
    await p;
    expect(h.loadCalls()).toBe(2);
    // The old replay must not reset phase back to live: events arriving during rebuild are still
    // buffered, not fed to a model. And with the atomic swap the OLD transcript stays visible until
    // the rebuild's history load returns — mid-rebuild the model still shows the pre-resync content
    // (the question + "old event A"), never a blank, and the live event is not yet in it (feeding it
    // here as a third item would fail this assertion).
    const live = at(assistantText("output during rebuild"), "2026-07-05T00:00:02.000Z");
    h.controller.handleRecord(live);
    expect(h.controller.model.items.map((i) => i.kind)).toEqual(["user_text", "assistant_text"]);
    // Second round of history (authoritative) returns: the transferred task_state and
    // buffered events replay in order.
    h.resolveLoad([
      at(userText("question"), "2026-07-05T00:00:00.000Z"),
      at(tokenUsage(counts(500), counts(500)), "2026-07-05T00:00:01.500Z"),
    ]);
    await flush();
    expect(h.controller.model.items.map((i) => i.kind)).toEqual([
      "user_text",
      "task_stats",
      "assistant_text",
    ]);
    expect(h.controller.model.items.filter((i) => i.kind === "user_text")).toHaveLength(1);
  });
});

describe("live-tail seeding (reload mid-stream)", () => {
  it("drops buffered partials at/before the cursor and seeds fragments; later partials continue on top", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" }, "e1-3");
    // Already covered by the fragment snapshot (seq <= cursor): must be dropped, or the
    // seeded prefix would double.
    h.controller.handleRecord(partialText("start", "Hel"), "e1-4");
    h.controller.handleRecord(partialText("delta", "lo"), "e1-5");
    // After the cursor: continues the seeded fragment.
    h.controller.handleRecord(partialText("delta", " world"), "e1-6");
    h.resolveLoad([at(userText("question"), "2026-07-05T00:00:00.000Z")], {
      cursor: "e1-5",
      fragments: [at(partialText("start", "Hello"), "2026-07-05T00:00:01.000Z")],
    });
    await p;
    const texts = h.controller.model.items.filter((i) => i.kind === "assistant_text");
    expect(texts).toHaveLength(1);
    expect((texts[0] as AssistantTextItem).text).toBe("Hello world");
    expect((texts[0] as AssistantTextItem).streaming).toBe(true);
  });

  it("tool-output fragment seeds onto the history-built card and keeps streaming", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" }, "e1-7");
    h.controller.handleRecord(
      partialToolCallOutput({ eventType: "delta", output: "line 2\n", toolCallId: "t1" }),
      "e1-9",
    );
    h.resolveLoad(
      [
        at(userText("run it"), "2026-07-05T00:00:00.000Z"),
        at(
          toolCall({ name: "exec_command", arguments: '{"cmd":"x"}', toolCallId: "t1" }),
          "2026-07-05T00:00:01.000Z",
        ),
      ],
      {
        cursor: "e1-8",
        fragments: [
          at(
            partialToolCallOutput({ eventType: "start", output: "line 1\n", toolCallId: "t1" }),
            "2026-07-05T00:00:02.000Z",
          ),
        ],
      },
    );
    await p;
    const cards = h.controller.model.items.filter((i) => i.kind === "tool_call");
    expect(cards).toHaveLength(1);
    const card = cards[0] as ToolCallItem;
    expect(card.output).toBe("line 1\nline 2\n");
    expect(card.outputStreaming).toBe(true);
    expect(card.outputComplete).toBe(false);
  });

  it("epoch mismatch: neither drops nor seeds (buffered partials replay as-is)", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleRecord(partialText("start", "He"), "old-4");
    h.controller.handleRecord(partialText("delta", "llo"), "old-5");
    h.resolveLoad([], {
      cursor: "new-9",
      fragments: [partialText("start", "Hello")],
    });
    await p;
    // The buffered start+delta applied normally; the fragment was NOT seeded (a seed on
    // top of the applied start would produce a second item).
    const texts = h.controller.model.items.filter((i) => i.kind === "assistant_text");
    expect(texts).toHaveLength(1);
    expect((texts[0] as AssistantTextItem).text).toBe("Hello");
  });

  it("complete messages at/before the cursor are never cursor-dropped: overlap dedup decides", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const inHistory = at(assistantText("done"), "2026-07-05T00:00:01.000Z");
    // Trace append still in flight at read time: the buffered copy is the only copy.
    const diskLagged = at(assistantText("lagged"), "2026-07-05T00:00:02.000Z");
    h.controller.handleRecord(inHistory, "e1-4");
    h.controller.handleRecord(diskLagged, "e1-5");
    h.resolveLoad([at(userText("q"), "2026-07-05T00:00:00.000Z"), inHistory], {
      cursor: "e1-6",
      fragments: [],
    });
    await p;
    const texts = h.controller.model.items.filter((i) => i.kind === "assistant_text");
    expect(texts.map((i) => (i as AssistantTextItem).text)).toEqual(["done", "lagged"]);
  });

  it("subagent fragments preserve origin and land on the nested model", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" }, "e1-2");
    h.resolveLoad([], {
      cursor: "e1-2",
      fragments: [withOrigin(partialText("start", "sub progress"), "c1")],
    });
    await p;
    const sub = h.controller.model.subagents.get("c1");
    expect(sub).toBeDefined();
    const texts = sub!.items.filter((i) => i.kind === "assistant_text");
    expect(texts).toHaveLength(1);
    expect((texts[0] as AssistantTextItem).text).toBe("sub progress");
    expect((texts[0] as AssistantTextItem).streaming).toBe(true);
  });
});

describe("windowed history: tail-first load + scroll-up backfill", () => {
  const OLD_TURN: AmspRecord[] = [
    at(userText("old question"), "2026-07-04T00:00:00.000Z"),
    at(assistantText("old answer"), "2026-07-04T00:00:02.000Z"),
    at(tokenUsage(counts(400), counts(400)), "2026-07-04T00:00:04.000Z"),
  ];
  it("the first read asks for the newest Tasks within the first-paint budget, then older windows follow until 20 Tasks are on screen", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    // One Task fits the budget: the first paint, with the fill behind it.
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 40 }));
    await p;
    h.resolveOlder(turns(5), pageInfo({ before: "2:4", earlierTurns: 35, units: 5 }));
    await flush();
    h.resolveOlder(turns(14, "03"), pageInfo({ before: "1:30", earlierTurns: 21, units: 14 }));
    await flush();
    // Each older window asks for what is still missing of the 20, and none once they are there.
    expect(h.queries()).toEqual([
      { ...FIRST_PAINT, fill: true },
      { kind: "before", cursor: "2:10", limit: 19 },
      { kind: "before", cursor: "2:4", limit: 14 },
    ]);
    expect(h.controller.older).toEqual({
      hasMore: true,
      loading: false,
      error: null,
      errorCause: null,
      beyondTail: false,
      rereads: 0,
      held: false,
    });
    // Then each scroll to the top asks for 20 more.
    const scroll = h.controller.loadOlder();
    h.resolveOlder(OLD_TURN, pageInfo({ earlierTurns: 0 }));
    await scroll;
    expect(h.queries()[3]).toEqual({ kind: "before", cursor: "1:30", limit: OLDER_UNITS });
    expect(h.controller.older.hasMore).toBe(false);
  });

  it("asks for no further window once the beginning is reached short of 20 Tasks", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
    await p;
    h.resolveOlder(OLD_TURN, pageInfo({ earlierTurns: 0 }));
    await flush();
    expect(h.loadCalls()).toBe(2);
    expect(h.controller.older.hasMore).toBe(false);
  });

  it("an older window lands above the transcript without touching it, so the reading position holds", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "1:8", earlierTurns: 1 }));
    await p;
    const before = [...h.controller.model.items];
    h.resolveOlder(OLD_TURN, pageInfo({ earlierTurns: 0 }));
    await flush();
    expect(h.controller.model.items).toEqual(before);
    expect(h.controller.model.items.map((i) => i.id)).toEqual(before.map((i) => i.id));
    expect(h.controller.prefixItems.length).toBeGreaterThan(0);
  });

  it("a page the server cut short of its limit still offers the history before it, on both ends", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    // One unit where twenty were asked for: the byte budget cut the tail, and its cursor says so.
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:40", earlierTurns: 30 }));
    await p;
    expect(h.controller.older.hasMore).toBe(true);
    // A backfill cut short the same way keeps the way back open at its own cursor.
    h.resolveOlder(OLD_TURN, pageInfo({ before: "2:12", earlierTurns: 29 }));
    await flush();
    expect(h.controller.older.hasMore).toBe(true);
    expect(h.controller.outlineOffset).toBe(29);
    expect(h.queries()[2]).toEqual({ kind: "before", cursor: "2:12", limit: 18 });
    h.resolveOlder(OLD_TURN, pageInfo({ earlierTurns: 0 }));
    await flush();
    expect(h.controller.older.hasMore).toBe(false);
  });

  it("a user image the page carries by reference and the stream's inline copy of it draw one picture", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const bytes = "data:image/png;base64,iVBORw0KGgo=";
    const ref = "/api/sessions/s1/trace-image?file=2&ordinal=8";
    const prompt = at(userText("what is this?"), "2026-07-05T00:00:00.000Z");
    const sent = at(imageUrlMessage(bytes), "2026-07-05T00:00:00.000Z");
    // The stream delivered the image while the page was being read: the buffered copy has its bytes.
    h.controller.handleRecord(prompt, "e1-1");
    h.controller.handleRecord(sent, "e1-2");
    h.controller.handleServer({ type: "task_state", state: "idle" });
    // The page's copies: positioned Trace records, the image's bytes replaced by its route URL.
    const pagePrompt = { ...prompt, tracePosition: { fileIndex: 2, ordinal: 7 } };
    const pageImage = {
      ...sent,
      payload: { ...sent.payload, image_url: ref },
      tracePosition: { fileIndex: 2, ordinal: 8 },
    };
    h.resolveLoad([pagePrompt, pageImage, ...HISTORY_TASK.slice(1)], undefined, null, pageInfo());
    await p;
    const images = h.controller.model.items.filter((i) => i.kind === "user_image");
    expect(images.map((i) => (i as UserImageItem).imageUrl)).toEqual([ref]);
    expect(h.controller.model.items.filter((i) => i.kind === "user_text")).toHaveLength(1);
  });

  it("a user image the stream carries by link and the page's reference to it draw one picture", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const link = `/api/sessions/s1/stream-image/${"cd".repeat(32)}`;
    const ref = "/api/sessions/s1/trace-image?file=2&ordinal=8";
    const prompt = at(userText("what is this?"), "2026-07-05T00:00:00.000Z");
    const sent = at(imageUrlMessage(link), "2026-07-05T00:00:00.000Z");
    // The stream delivered the photo by link while the page was being read.
    h.controller.handleRecord(prompt, "e1-1");
    h.controller.handleRecord(sent, "e1-2");
    h.controller.handleServer({ type: "task_state", state: "idle" });
    const pagePrompt = { ...prompt, tracePosition: { fileIndex: 2, ordinal: 7 } };
    const pageImage = {
      ...sent,
      payload: { ...sent.payload, image_url: ref },
      tracePosition: { fileIndex: 2, ordinal: 8 },
    };
    h.resolveLoad([pagePrompt, pageImage, ...HISTORY_TASK.slice(1)], undefined, null, pageInfo());
    await p;
    const images = h.controller.model.items.filter((i) => i.kind === "user_image");
    expect(images.map((i) => (i as UserImageItem).imageUrl)).toEqual([ref]);
  });

  it("initial load seeds the tail window's prior stats into the tracker", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(
      HISTORY_TASK,
      undefined,
      null,
      pageInfo({
        before: "2:10",
        earlierTurns: 7,
        prior: {
          subagentTokens: 500,
          elapsedMs: 60_000,
          apiMs: 25_000,
          toolMs: 20_000,
          sessionTokens: 900,
          contextTokens: 800,
        },
      }),
    );
    await p;
    expect(h.controller.outlineOffset).toBe(7);
    expect(h.controller.older.hasMore).toBe(true);
    // Header basis: prior elapsed + the loaded turn's own span (usage at +5s of a turn
    // starting at 0s); token cumulative = in-window session.total + prior subagent total.
    expect(h.controller.model.stats.sessionElapsedMs).toBe(60_000 + 5_000);
    // The breakdown reloads with its total, so a windowed load never shows a full elapsed time
    // beside components covering only the window.
    expect(h.controller.model.stats.sessionLlmMs).toBe(25_000);
    expect(h.controller.model.stats.sessionToolMs).toBe(20_000);
    const stats = h.controller.model.items.find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(stats.stats!.tokens).toBe(1000 + 500);
  });

  it("loads history by itself only up to its byte cap, then one window per request, and not held at the beginning", async () => {
    // A Task far larger than a page: every window from its middle counts no Task, so only the
    // bytes stop the backfill. Each window here weighs a little over 1 KB; the cap is 3 KB.
    const h = createHarness({ autoLoadBytes: 3_000 });
    const started = "2026-07-04T00:00:00.000Z";
    const middle = (before: string) =>
      pageInfo({ before, earlierTurns: 1, units: 0, taskStartedAt: started });
    const step = (text: string, ts: string) =>
      at(assistantText(text + " " + "x".repeat(1_000)), ts);
    const reads = () => h.queries().filter((q) => q.kind === "before").length;
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad([step("tail", "2026-07-04T01:00:00.000Z")], undefined, null, middle("1:40"));
    await p;
    await flush();
    h.resolveOlder([step("w3", "2026-07-04T00:45:00.000Z")], middle("1:30"));
    await flush();
    h.resolveOlder([step("w2", "2026-07-04T00:30:00.000Z")], middle("1:20"));
    await flush();
    // Three windows on screen weigh past 3 KB: the backfill stops with older history left.
    expect(reads()).toBe(2);
    expect(h.controller.older).toMatchObject({ hasMore: true, loading: false, held: true });

    // A request loads exactly the window before, and the page stays held.
    const more = h.controller.loadOlder();
    h.resolveOlder([step("w1", "2026-07-04T00:15:00.000Z")], middle("1:10"));
    await more;
    await flush();
    expect(reads()).toBe(3);
    expect(h.controller.older).toMatchObject({ hasMore: true, held: true });

    // The window that starts the Task is the beginning: nothing is held back any more.
    const first = h.controller.loadOlder();
    h.resolveOlder(
      [at(userText("go"), started), step("w0", "2026-07-04T00:00:01.000Z")],
      pageInfo({ earlierTurns: 0, units: 1 }),
    );
    await first;
    await flush();
    expect(h.controller.older).toMatchObject({ hasMore: false, held: false });
  });

  it("a Task split across two windows reads as one: the tail carries it on from its start, the window before draws no stats row", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    // The tail starts partway into the Task, at the request carrying the tool's output.
    h.resolveLoad(
      [
        at(requestBegin(), "2026-07-04T01:00:00.000Z"),
        at(assistantText("all done"), "2026-07-04T01:00:01.000Z"),
        at(requestEnd("completed"), "2026-07-04T01:00:02.000Z"),
        at(tokenUsage(counts(900), counts(900)), "2026-07-04T01:00:02.000Z"),
      ],
      undefined,
      null,
      pageInfo({
        before: "1:5",
        earlierTurns: 1,
        units: 0,
        taskStartedAt: "2026-07-04T00:00:00.000Z",
        prior: { ...pageInfo().prior, apiMs: 2_000 },
      }),
    );
    await p;
    // The Task's elapsed runs from when it began, the hour before the tail included.
    expect(h.controller.model.stats.sessionElapsedMs).toBe(3_600_000 + 2_000);
    // The window before ends partway into the same Task: it is left open, so no second row.
    h.resolveOlder(
      [
        at(userText("go"), "2026-07-04T00:00:00.000Z"),
        at(requestBegin(), "2026-07-04T00:00:01.000Z"),
        at(
          toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }),
          "2026-07-04T00:00:02.000Z",
        ),
        at(requestEnd("completed"), "2026-07-04T00:00:03.000Z"),
        at(
          toolCallOutput({ output: "ok", toolCallId: "c1", status: "completed" }),
          "2026-07-04T00:59:59.000Z",
        ),
      ],
      pageInfo({ earlierTurns: 0, units: 1 }),
    );
    await flush();
    expect(h.controller.prefixItems.map((i) => i.kind)).toEqual(["user_text", "tool_call"]);
    expect(h.controller.model.items.filter((i) => i.kind === "task_stats")).toHaveLength(1);
  });

  it("an older window is prepended: frozen items ahead of the live model, unique ids, closed stats row", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "1:8", earlierTurns: 1 }));
    await p;

    // Reaches the beginning: no cursor, offset drops to 0.
    h.resolveOlder(OLD_TURN, pageInfo({ earlierTurns: 0 }));
    await flush();

    // The prepended window renders BEFORE the live model, with its last Task closed
    // (finalizeHistory — a newer window follows, so the Task is complete by construction).
    expect(h.controller.prefixItems.map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
    ]);
    expect(h.controller.older).toEqual({
      hasMore: false,
      loading: false,
      error: null,
      errorCause: null,
      beyondTail: false,
      rereads: 0,
      held: false,
    });
    expect(h.controller.outlineOffset).toBe(0);
    // Ids stay unique across the concatenated view (negative prefix base vs. positive live ids).
    const ids = [...h.controller.prefixItems, ...h.controller.model.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(h.controller.prefixItems.every((i) => i.id < 0)).toBe(true);
    // Its cumulative stats column carries on into the live window's figures.
    const oldStats = h.controller.prefixItems.find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(oldStats.stats!.tokens).toBe(400);
  });

  it("a window is seeded with the model of the context it starts in: its first Tasks name it and a switch further down is marked, in the tail and in a backfilled window alike", async () => {
    const metaOn = (provider: string, modelId: string): AmspRecord =>
      sessionMeta({
        session_id: "s1",
        provider,
        model_id: modelId,
        model_context_window: 1000,
        system_prompt: "",
        agent_state: "/tmp/a",
        workspace: "/tmp/w",
        source: "user",
      });
    const A = { provider: "anthropic", modelId: "a-1" };
    const B = { provider: "openai", modelId: "b-2" };
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    // The tail starts partway into a context on a-1 — no meta of it in the window — and crosses
    // a switch: an ordinary manual compaction, then the next context's meta on b-2.
    h.resolveLoad(
      [
        ...HISTORY_TASK,
        at(
          compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 1 }),
          "2026-07-05T00:01:00.000Z",
        ),
        at(
          compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
          "2026-07-05T00:01:05.000Z",
        ),
        at(metaOn(B.provider, B.modelId), "2026-07-05T00:01:06.000Z"),
        at(userText("next question"), "2026-07-05T00:02:00.000Z"),
        at(assistantText("next answer"), "2026-07-05T00:02:03.000Z"),
        at(tokenUsage(counts(300), counts(300)), "2026-07-05T00:02:05.000Z"),
      ],
      undefined,
      null,
      pageInfo({ before: "1:8", earlierTurns: 1, contextModel: A }),
    );
    await p;
    const items = h.controller.model.items;
    const stats = items.filter((i) => i.kind === "task_stats") as TaskStatsItem[];
    expect(stats.map((s) => s.model)).toEqual([A, B]);
    expect(items.filter((i) => i.kind === "model_change")).toMatchObject([{ from: A, to: B }]);
    // The running context is the one the window ends in, under the Session the stream is of.
    expect(h.controller.model.contextModel).toEqual({ sessionId: "s1", ...B });

    // The window before starts in an earlier context of its own.
    const C = { provider: "zhipu", modelId: "c-0" };
    h.resolveOlder(OLD_TURN, pageInfo({ earlierTurns: 0, contextModel: C }));
    await flush();
    const oldStats = h.controller.prefixItems.find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(oldStats.model).toEqual(C);
  });

  it("loadOlder without more history, while loading, or before the initial load is a no-op", async () => {
    const h = createHarness();
    const early = h.controller.loadOlder(); // buffering phase: ignored
    await early;
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo()); // no before cursor: beginning already loaded
    await p;
    await h.controller.loadOlder();
    expect(h.loadCalls()).toBe(1);
  });

  it("counts the Tasks a window's page says it holds, not its prompts: a prompt with its images is one", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    const bytes = "data:image/png;base64,iVBORw0KGgo=";
    // One send: a text and two images, then the answer.
    h.resolveLoad(
      [
        at(userText("look at these"), "2026-07-05T00:00:00.000Z"),
        at(imageUrlMessage(bytes), "2026-07-05T00:00:00.000Z"),
        at(imageUrlMessage(bytes), "2026-07-05T00:00:00.000Z"),
        at(assistantText("seen"), "2026-07-05T00:00:03.000Z"),
      ],
      undefined,
      null,
      pageInfo({ before: "2:10", earlierTurns: 30, units: 1 }),
    );
    await p;
    expect(h.queries()[1]).toEqual({ kind: "before", cursor: "2:10", limit: 19 });
  });

  it("the first paint's backfill is one loading state from its first window to its last: the row never flips between windows", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 40 }));
    await p;
    expect(h.controller.older.loading).toBe(true);
    h.stream.progress(h.stream.next(isOlderRead), progressOf("window", 3_000, 9_000));
    h.resolveOlder(turns(5), pageInfo({ before: "2:4", earlierTurns: 35, units: 5 }));
    await flush();
    // Between its windows: still loading, and the row keeps its last reading.
    expect(h.controller.older.loading).toBe(true);
    expect(h.controller.transfer.older).toEqual(progressOf("window", 3_000, 9_000));
    // A scroll to the top meanwhile asks for nothing of its own.
    await h.controller.loadOlder();
    expect(h.queries().filter(isOlderRead)).toHaveLength(2);
    h.resolveOlder(turns(14, "03"), pageInfo({ before: "1:30", earlierTurns: 21, units: 14 }));
    await flush();
    expect(h.controller.older.loading).toBe(false);
    expect(h.controller.transfer.older).toBeNull();
  });

  it("reaching the beginning is said only after the reader scrolled up past the Tasks the conversation opened on", async () => {
    // Opened short of 20 Tasks: the backfill reaches the beginning, and nothing marks it.
    const short = createHarness();
    const p1 = short.controller.load();
    short.controller.handleServer({ type: "task_state", state: "idle" });
    short.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
    await p1;
    short.resolveOlder(OLD_TURN, pageInfo({ earlierTurns: 0 }));
    await flush();
    expect(short.controller.older).toMatchObject({ hasMore: false, beyondTail: false });

    // Opened on its 20 newest Tasks: the reader scrolls up to the rest, and the beginning says so.
    const long = createHarness();
    const p2 = long.controller.load();
    long.controller.handleServer({ type: "task_state", state: "idle" });
    long.resolveLoad(
      turns(20, "05"),
      undefined,
      null,
      pageInfo({ before: "2:10", earlierTurns: 1, units: 20 }),
    );
    await p2;
    expect(long.loadCalls()).toBe(1);
    const scroll = long.controller.loadOlder();
    long.resolveOlder(OLD_TURN, pageInfo({ earlierTurns: 0 }));
    await scroll;
    expect(long.controller.older).toMatchObject({ hasMore: false, beyondTail: true });
  });

  it("a subagent spawned in a backfilled Task keeps its history when it speaks again live", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
    await p;
    // The Task before spawned c1, whose records the backfilled window carries.
    h.resolveOlder(
      [
        at(userText("spawn"), "2026-07-04T00:00:00.000Z"),
        at(
          toolCall({ name: "run_subagent", arguments: '{"prompt":"go"}', toolCallId: "r1" }),
          "2026-07-04T00:00:01.000Z",
        ),
        withOrigin(at(userText("go"), "2026-07-04T00:00:02.000Z"), "c1"),
        withOrigin(at(assistantText("child history"), "2026-07-04T00:00:03.000Z"), "c1"),
      ],
      pageInfo({ earlierTurns: 0 }),
    );
    await flush();
    // c1 runs on in the background, and speaks.
    h.controller.handleRecord(
      withOrigin(at(assistantText("child live"), "2026-07-05T00:01:00.000Z"), "c1"),
      "e1-9",
    );
    // The panel's view: the earlier windows' children, the live model's winning a clash.
    const panel = new Map([...h.controller.prefixSubagents, ...h.controller.model.subagents]);
    const texts = panel
      .get("c1")!
      .items.filter((i) => i.kind === "assistant_text")
      .map((i) => (i as AssistantTextItem).text);
    expect(texts).toEqual(["child history", "child live"]);
  });

  /** The older Task that spawned background child c1, as a backfilled window carries it. */
  const SPAWN_TASK: AmspRecord[] = [
    at(userText("spawn"), "2026-07-04T00:00:00.000Z"),
    at(
      toolCall({ name: "run_subagent", arguments: '{"prompt":"go"}', toolCallId: "r1" }),
      "2026-07-04T00:00:01.000Z",
    ),
    withOrigin(at(userText("go"), "2026-07-04T00:00:02.000Z"), "c1"),
    withOrigin(at(assistantText("child history"), "2026-07-04T00:00:03.000Z"), "c1"),
  ];
  /** c1's replies as the subagents panel shows them: the earlier windows' children, the live model's winning. */
  const childReplies = (h: Harness) =>
    (
      new Map([...h.controller.prefixSubagents, ...h.controller.model.subagents]).get("c1")
        ?.items ?? []
    )
      .filter((i) => i.kind === "assistant_text")
      .map((i) => (i as AssistantTextItem).text);

  it("a child's approval re-sent before the window that spawned it lands keeps the child's history, and leaves no stray card", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    // The server re-sends c1's still-pending approval on subscribe.
    const tc = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "t9" }),
      "c1",
    );
    h.controller.handleServer({ type: "approval_request", toolCall: tc, origin: ["c1"] });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
    await p;
    h.resolveOlder(SPAWN_TASK, pageInfo({ earlierTurns: 0 }));
    await flush();
    expect(childReplies(h)).toEqual(["child history"]);
    expect(h.controller.model.items.filter((i) => i.kind === "subagent")).toHaveLength(0);
    // The approval still has its card, now on the child the window brought.
    expect(findToolCard(h.controller.model, ["c1"], "t9")).not.toBeNull();
  });

  it("a child that speaks while the window that spawned it is on its way keeps its history, its live words after it", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
    await p;
    h.controller.handleRecord(
      withOrigin(at(assistantText("child live"), "2026-07-05T00:01:00.000Z"), "c1"),
      "e1-9",
    );
    h.resolveOlder(SPAWN_TASK, pageInfo({ earlierTurns: 0 }));
    await flush();
    h.controller.handleRecord(
      withOrigin(at(assistantText("child live 2"), "2026-07-05T00:02:00.000Z"), "c1"),
      "e1-10",
    );
    expect(childReplies(h)).toEqual(["child history", "child live", "child live 2"]);
    expect(h.controller.model.items.filter((i) => i.kind === "subagent")).toHaveLength(0);
  });

  it("a child's live record the window also carries (cut after it was written) shows once", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
    await p;
    const live = withOrigin(at(assistantText("child live"), "2026-07-05T00:01:00.000Z"), "c1");
    h.controller.handleRecord(live, "e1-9");
    h.resolveOlder([...SPAWN_TASK, live], pageInfo({ earlierTurns: 0 }));
    await flush();
    expect(childReplies(h)).toEqual(["child history", "child live"]);
  });

  it("a child the running Task spawned, read again by a resync's bridge, shows each record once", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" });
    h.resolveLoad(
      [placed(HISTORY_TASK[0]!, "2:10"), placed(HISTORY_TASK[1]!, "2:11")],
      undefined,
      null,
      pageInfo({ before: "2:10", earlierTurns: 30 }),
    );
    await p;
    // The backfill fills up to 20 Tasks, with more history above.
    h.resolveOlder(
      [at(userText("older"), "2026-07-04T00:00:00.000Z")],
      pageInfo({ before: "1:0", earlierTurns: 11, units: 19 }),
    );
    await flush();
    const spawn = at(
      toolCall({ name: "run_subagent", arguments: '{"prompt":"go2"}', toolCallId: "r2" }),
      "2026-07-05T00:00:04.000Z",
    );
    const go2 = withOrigin(at(userText("go2"), "2026-07-05T00:00:05.000Z"), "c2");
    const says = withOrigin(at(assistantText("c2 says"), "2026-07-05T00:00:06.000Z"), "c2");
    h.controller.handleRecord(spawn, "e1-1");
    h.controller.handleRecord(go2, "e1-2");
    h.controller.handleRecord(says, "e1-3");
    // A long drop: the tail moved on, and the bridge reads the Task that spawned c2.
    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad(
      [placed(at(userText("new"), "2026-07-06T00:00:00.000Z"), "3:0")],
      undefined,
      null,
      pageInfo({ before: "3:0", earlierTurns: 31 }),
    );
    await flush();
    h.resolveOlder(
      [
        placed(at(userText("before"), "2026-07-04T23:00:00.000Z"), "2:5"),
        placed(HISTORY_TASK[0]!, "2:10"),
        placed(HISTORY_TASK[1]!, "2:11"),
        placed(spawn, "2:12"),
        go2,
        says,
      ],
      pageInfo({ before: "2:5", earlierTurns: 29, units: 2 }),
    );
    await flush();
    const c2 = new Map([...h.controller.prefixSubagents, ...h.controller.model.subagents]).get(
      "c2",
    );
    expect(
      (c2?.items ?? [])
        .filter((i) => i.kind === "assistant_text")
        .map((i) => (i as AssistantTextItem).text),
    ).toEqual(["c2 says"]);
  });

  it("a child that streams more than 2,000 records before its window lands still keeps its history", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
    await p;
    // One long streamed reply: thousands of deltas, then the reply whole.
    h.controller.handleRecord(withOrigin(partialText("start", "a"), "c1"), "e1-10");
    for (let i = 0; i < 2_500; i += 1) {
      h.controller.handleRecord(withOrigin(partialText("delta", "a"), "c1"), `e1-${11 + i}`);
    }
    h.controller.handleRecord(
      withOrigin(at(assistantText("long reply"), "2026-07-05T00:01:00.000Z"), "c1"),
      "e1-3000",
    );
    h.resolveOlder(SPAWN_TASK, pageInfo({ earlierTurns: 0 }));
    await flush();
    expect(childReplies(h)).toEqual(["child history", "long reply"]);
    expect(h.controller.model.items.filter((i) => i.kind === "subagent")).toHaveLength(0);
  });

  it("a child with more than 2,000 complete live records before its window lands keeps its history and its newest records", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
    await p;
    for (let i = 0; i < 2_001; i += 1) {
      h.controller.handleRecord(
        withOrigin(at(assistantText(`live ${i}`), "2026-07-05T00:01:00.000Z"), "c1"),
        `e1-${10 + i}`,
      );
    }
    h.resolveOlder(SPAWN_TASK, pageInfo({ earlierTurns: 0 }));
    await flush();
    const texts = childReplies(h);
    expect(texts[0]).toBe("child history");
    expect(texts.at(-1)).toBe("live 2000");
    expect(h.controller.model.items.filter((i) => i.kind === "subagent")).toHaveLength(0);
  });

  it("a child's output still streaming keeps its start when another of its calls completes before the window lands", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
    await p;
    const call = (id: string, ts: string) =>
      withOrigin(
        at(toolCall({ name: "exec_command", arguments: `{"cmd":"${id}"}`, toolCallId: id }), ts),
        "c1",
      );
    const callA = call("ta", "2026-07-05T00:00:10.000Z");
    const callB = call("tb", "2026-07-05T00:00:10.500Z");
    const outB = withOrigin(
      at(
        toolCallOutput({ output: "b done", toolCallId: "tb", status: "completed" }),
        "2026-07-05T00:00:12.000Z",
      ),
      "c1",
    );
    // The older Task's child runs two tools at once: a's output streams while b ends.
    h.controller.handleRecord(callA, "e1-1");
    h.controller.handleRecord(callB, "e1-2");
    h.controller.handleRecord(
      withOrigin(
        partialToolCallOutput({ eventType: "start", output: "AAA", toolCallId: "ta" }),
        "c1",
      ),
      "e1-3",
    );
    h.controller.handleRecord(outB, "e1-4");
    h.controller.handleRecord(
      withOrigin(
        partialToolCallOutput({ eventType: "delta", output: "BBB", toolCallId: "ta" }),
        "c1",
      ),
      "e1-5",
    );
    h.resolveOlder([...SPAWN_TASK, callA, callB, outB], pageInfo({ earlierTurns: 0 }));
    await flush();
    expect((findToolCard(h.controller.model, ["c1"], "ta") as ToolCallItem).output).toBe("AAABBB");
  });

  it("a run_subagent card of the running Task the older child was bound to by position is let go for its own child", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" });
    // The running Task has just spawned its own subagent: r2, allowed, no output yet.
    h.resolveLoad(
      [
        at(userText("now"), "2026-07-05T00:00:00.000Z"),
        at(
          toolCall({ name: "run_subagent", arguments: '{"prompt":"new"}', toolCallId: "r2" }),
          "2026-07-05T00:00:01.000Z",
        ),
        at(approvalDecision("allow", "r2"), "2026-07-05T00:00:01.500Z"),
      ],
      undefined,
      null,
      pageInfo({ before: "2:10", earlierTurns: 1 }),
    );
    await p;
    // The older Task's background child c1 speaks before r2's child does.
    h.controller.handleRecord(
      withOrigin(at(assistantText("c1 live"), "2026-07-05T00:00:02.000Z"), "c1"),
      "e1-9",
    );
    const r2 = findToolCard(h.controller.model, [], "r2") as ToolCallItem;
    // Even before the older window arrives, a mid-run record from c1 never hijacks r2.
    expect(r2.subagent).toBeUndefined();
    expect(h.controller.model.items.filter((i) => i.kind === "subagent")).toHaveLength(0);
    // r2's own child speaks before the older window lands: it binds to r2 immediately.
    h.controller.handleRecord(
      withOrigin(at(userText("new"), "2026-07-05T00:00:03.000Z"), "c9"),
      "e1-10",
    );
    expect(r2.subagentSessionId).toBe("c9");
    h.resolveOlder(SPAWN_TASK, pageInfo({ earlierTurns: 0 }));
    await flush();
    expect(r2.subagentSessionId).toBe("c9");
    expect(childReplies(h)).toEqual(["child history", "c1 live"]);
  });

  it("an older background child whose spawning Task lies past the 20-Task backfill never leaves a stray subagent row in the active Task", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" });
    // 20 newest Tasks are already on screen, with older Tasks (including Task 2 that spawned c1)
    // still before the cursor — backfill is complete without reaching Task 2.
    h.resolveLoad(
      turns(20, "05"),
      undefined,
      null,
      pageInfo({ before: "1:10", earlierTurns: 3, units: 20 }),
    );
    await p;
    expect(h.controller.older.hasMore).toBe(true);
    expect(h.loadCalls()).toBe(1);

    // c1 (spawned in Task 2, beyond the 20-Task tail) speaks live in the background.
    h.controller.handleRecord(
      withOrigin(
        at(assistantText("still working in background"), "2026-07-05T01:00:00.000Z"),
        "c1",
      ),
      "e1-50",
    );
    expect(h.controller.model.items.filter((i) => i.kind === "subagent")).toHaveLength(0);
    expect(childReplies(h)).toEqual(["still working in background"]);

    // When the user later scrolls up to the window that spawned c1, its history and live words merge.
    const scroll = h.controller.loadOlder();
    h.resolveOlder(SPAWN_TASK, pageInfo({ earlierTurns: 0 }));
    await scroll;
    expect(h.controller.model.items.filter((i) => i.kind === "subagent")).toHaveLength(0);
    expect(childReplies(h)).toEqual(["child history", "still working in background"]);
  });

  it("a failed backfill surfaces on older.error, stops the backfill, and can be retried", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "1:8", earlierTurns: 1 }));
    await p;
    h.rejectOlder(new Error("boom"));
    await flush();
    expect(h.controller.older).toEqual({
      hasMore: true,
      loading: false,
      error: "boom",
      // What failed, kept beside its words for judging whether it is a defect.
      errorCause: expect.objectContaining({ code: "test_failure" }),
      beyondTail: false,
      rereads: 0,
      held: false,
    });
    expect(h.controller.prefixItems).toHaveLength(0);
    expect(h.loadCalls()).toBe(2);
    const again = h.controller.loadOlder();
    h.resolveOlder(OLD_TURN, pageInfo());
    await again;
    expect(h.controller.older.error).toBeNull();
    expect(h.controller.prefixItems.length).toBeGreaterThan(0);
  });
});

describe("memory updates in paginated history", () => {
  const agentState = "/recorded/agents/memory-agent/agent_state";
  const page = pageInfo({ before: "1:8", earlierTurns: 1, agentState });
  const changes = (items: readonly ChatItem[]) =>
    items.flatMap((item) => (item.kind === "task_stats" ? (item.memoryChanges ?? []) : []));

  function memoryTurn(file: string, day = "05"): AmspRecord[] {
    const stamp = (message: AmspRecord, second: number) =>
      at(message, `2026-07-${day}T00:00:${String(second).padStart(2, "0")}.000Z`);
    return [
      stamp(userText("remember this"), 0),
      ...[file, file, "MEMORY.md"].flatMap((name, i) => [
        stamp(
          toolCall({
            name: "edit_file",
            arguments: JSON.stringify({ file_path: `${agentState}/memory/user/${name}` }),
            toolCallId: `${file}-${i}`,
          }),
          1 + i * 2,
        ),
        stamp(
          toolCallOutput({ output: "updated", toolCallId: `${file}-${i}`, status: "completed" }),
          2 + i * 2,
        ),
      ]),
      stamp(assistantText("remembered"), 7),
    ];
  }

  it.each(["idle", "running"] as const)(
    "a %s tail without session_meta shows one update for repeated topic edits",
    async (state) => {
      const h = createHarness();
      const pending = h.controller.load();
      h.controller.handleServer({ type: "task_state", state });
      const messages = memoryTurn("local-dev-instance.md");
      h.resolveLoad(state === "idle" ? messages : messages.slice(0, 1), undefined, null, page);
      await pending;
      if (state === "running") {
        for (const message of messages.slice(1)) h.controller.handleRecord(message);
        h.controller.handleServer({ type: "task_state", state: "idle" });
      }
      expect(changes(h.controller.model.items)).toMatchObject([
        { scope: "user", file: "local-dev-instance.md", op: "edit" },
      ]);
    },
  );

  it("an older page restores its own memory updates without mixing them into the tail", async () => {
    const h = createHarness();
    const pending = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(memoryTurn("recent.md"), undefined, null, page);
    await pending;

    h.resolveOlder(memoryTurn("older.md", "04"), pageInfo({ before: "1:2", agentState }));
    await flush();
    expect(changes(h.controller.prefixItems)).toMatchObject([
      { scope: "user", file: "older.md", op: "edit" },
    ]);
    expect(changes(h.controller.model.items)).toMatchObject([
      { scope: "user", file: "recent.md", op: "edit" },
    ]);
  });

  it("reconnecting preserves the tail's memory updates without duplicating them", async () => {
    const h = createHarness();
    const pending = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    const messages = memoryTurn("local-dev-instance.md");
    h.resolveLoad(messages, undefined, null, page);
    await pending;

    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad(messages, undefined, null, page);
    await flush();
    expect(changes(h.controller.model.items)).toMatchObject([
      { scope: "user", file: "local-dev-instance.md", op: "edit" },
    ]);
  });
});

describe("resync decision tree (windowed history)", () => {
  const tailPage = pageInfo({ before: "2:10", earlierTurns: 1 });

  /** Boots a controller with a tail window + one backfilled prefix window reaching the beginning. */
  async function withPrefix(): Promise<Harness> {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, tailPage);
    await p;
    h.resolveOlder([at(userText("old question"), "2026-07-04T00:00:00.000Z")], pageInfo());
    await flush();
    expect(h.controller.prefixItems.length).toBeGreaterThan(0);
    return h;
  }

  it("no prefix: resync refetches the tail exactly as the first paint read it, without a second fill", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ earlierTurns: 3 }));
    await p;
    h.controller.handleServer({ type: "resync_required" });
    // The first read's fill still runs behind the transcript: the refetch does not ask again.
    expect(h.queries()[1]).toEqual(FIRST_PAINT);
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ earlierTurns: 3 }));
    await flush();
    expect(h.loadCalls()).toBe(2);
    expect(h.controller.outlineOffset).toBe(3);
    expect(h.controller.model.items.some((i) => i.kind === "user_text")).toBe(true);
  });

  it("prefix + provable continuity (identical window-start cursor): splice — prefix retained, one fetch", async () => {
    const h = await withPrefix();
    h.controller.handleServer({ type: "resync_required" });
    // The refetched tail starts at the SAME cursor the current tail started at: no new
    // units since — the new window abuts the prefix exactly.
    h.resolveLoad(HISTORY_TASK, undefined, null, tailPage);
    await flush();
    expect(h.loadCalls()).toBe(3); // initial + backfill + one resync fetch
    expect(h.controller.prefixItems.length).toBeGreaterThan(0);
    expect(h.controller.older.hasMore).toBe(false); // backfill already reached the beginning
    expect(h.controller.model.items.some((i) => i.kind === "user_text")).toBe(true);
  });

  /** A Task after HISTORY_TASK, read once new units arrived. */
  const NEW_TASK: AmspRecord[] = [
    at(userText("new question"), "2026-07-06T00:00:00.000Z"),
    at(assistantText("new answer"), "2026-07-06T00:00:03.000Z"),
  ];
  const texts = (items: readonly ChatItem[]) =>
    items.filter((i) => i.kind === "user_text").map((i) => i.text);

  it("prefix + moved cursor (new units arrived): the windows between are read behind the old transcript and cut at the old start — nothing the reader had is dropped or read twice", async () => {
    const h = await withPrefix();
    const prefixBefore = [...h.controller.prefixItems];
    h.controller.handleServer({ type: "resync_required" });
    // The tail slid forward: it starts at 3:0 now, where the old one started at 2:10.
    h.resolveLoad(NEW_TASK, undefined, null, pageInfo({ before: "3:0", earlierTurns: 2 }));
    await flush();
    // The gap is read while the old transcript stays on screen.
    expect(h.queries().at(-1)).toEqual({ kind: "before", cursor: "3:0", limit: OLDER_UNITS });
    expect(texts(h.controller.model.items)).toEqual(["question"]);
    // It reaches back past the old start; the cut falls on the record at 2:10.
    h.resolveOlder(
      [
        placed(at(userText("old question"), "2026-07-04T00:00:00.000Z"), "1:0"),
        ...HISTORY_TASK.map((m, i) => placed(m, `2:${10 + i}`)),
      ],
      pageInfo({ earlierTurns: 0 }),
    );
    await flush();
    expect(h.queries().some((q) => q.kind === "full")).toBe(false);
    expect(h.controller.prefixItems.slice(0, prefixBefore.length)).toEqual(prefixBefore);
    expect(texts(h.controller.prefixItems)).toEqual(["old question", "question"]);
    expect(texts(h.controller.model.items)).toEqual(["new question"]);
    expect(h.controller.older).toMatchObject({ hasMore: false, loading: false });
    expect(h.loadCalls()).toBe(4); // initial + backfill + resync + the one window between
  });

  it("prefix + moved cursor whose cut cannot be proven: all of it is read again, down to where the old transcript starts, and only then takes its place", async () => {
    const h = await withPrefix();
    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad(NEW_TASK, undefined, null, pageInfo({ before: "3:0", earlierTurns: 9 }));
    await flush();
    // No record of the window sits at the old start (2:10).
    h.resolveOlder(HISTORY_TASK, pageInfo({ before: "2:5", earlierTurns: 8 }));
    await flush();
    expect(h.queries().at(-1)).toEqual({ kind: "before", cursor: "3:0", limit: OLDER_UNITS });
    h.resolveOlder(HISTORY_TASK, pageInfo({ before: "2:5", earlierTurns: 8 }));
    await flush();
    expect(h.queries().at(-1)).toEqual({ kind: "before", cursor: "2:5", limit: OLDER_UNITS });
    expect(texts(h.controller.model.items)).toEqual(["question"]);
    h.resolveOlder(older, pageInfo());
    await flush();
    expect(texts(h.controller.prefixItems)).toEqual(["old question", "question"]);
    expect(texts(h.controller.model.items)).toEqual(["new question"]);
    expect(h.controller.outlineOffset).toBe(0);
    expect(h.controller.older).toMatchObject({ hasMore: false, rereads: 1 });
  });

  /** The mark a Trace has in the place of a record the disk refused. */
  const mark = {
    timestamp: "2026-07-04T00:00:01.000Z",
    type: "event_msg",
    payload: { type: RECORD_UNSAVED },
  } as unknown as AmspRecord;
  const older = [at(userText("old question"), "2026-07-04T00:00:00.000Z")];
  const late = at(userText("late question"), mark.timestamp);

  it("told that missing records are in the Trace now: the earlier windows are read again, though the tail starts where it did", async () => {
    const h = await withPrefix();
    h.controller.handleServer({ type: "resync_required", filled: true });
    // Another resync before the tail is back is taken after it, and changes nothing about it.
    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad(HISTORY_TASK, undefined, null, tailPage);
    await flush();
    h.resolveOlder([...older, late], pageInfo());
    await flush();
    h.resolveLoad(HISTORY_TASK, undefined, null, tailPage);
    await flush();
    expect(texts(h.controller.prefixItems)).toEqual(["old question", "late question"]);
    expect(texts(h.controller.model.items)).toEqual(["question"]);

    // That was it: a later resync keeps them.
    const reads = h.loadCalls();
    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad(HISTORY_TASK, undefined, null, tailPage);
    await flush();
    expect(texts(h.controller.prefixItems)).toEqual(["old question", "late question"]);
    expect(h.loadCalls()).toBe(reads + 1);
  });

  it.each(["a tail", "an older window"])(
    "%s read while a record was missing: any resync reads the earlier windows again",
    async (where) => {
      const h = createHarness();
      const p = h.controller.load();
      h.controller.handleServer({ type: "task_state", state: "idle" });
      const tail = where === "a tail" ? [...HISTORY_TASK, mark] : HISTORY_TASK;
      h.resolveLoad(tail, undefined, null, tailPage);
      await p;
      h.resolveOlder(where === "a tail" ? older : [...older, mark], pageInfo());
      await flush();
      expect(texts(h.controller.prefixItems)).toEqual(["old question"]);
      // The page was offline while the record came in: nothing tells it so.
      h.controller.handleServer({ type: "resync_required" });
      h.resolveLoad(HISTORY_TASK, undefined, null, tailPage);
      await flush();
      h.resolveOlder([...older, late], pageInfo());
      await flush();
      expect(texts(h.controller.prefixItems)).toEqual(["old question", "late question"]);
    },
  );

  it.each(["2:10", "3:0"])(
    "another record at the old start than before (new start %s): the earlier windows are read again",
    async (start) => {
      const h = await withPrefix();
      h.controller.handleServer({ type: "resync_required" });
      const moved = pageInfo({ before: start, earlierTurns: 2 });
      h.resolveLoad(start === "2:10" ? [late, ...HISTORY_TASK] : NEW_TASK, undefined, null, moved);
      await flush();
      if (start === "3:0") {
        h.resolveOlder(
          [placed(late, "2:10"), ...HISTORY_TASK.map((m, i) => placed(m, `2:${11 + i}`))],
          pageInfo({ before: "2:5", earlierTurns: 1 }),
        );
        await flush();
      }
      expect(h.queries().at(-1)).toEqual({ kind: "before", cursor: start, limit: OLDER_UNITS });
      h.resolveOlder(older, pageInfo());
      await flush();
      expect(texts(h.controller.prefixItems)).toEqual(["old question"]);
      expect(h.controller.older.rereads).toBe(1);
    },
  );

  describe("a missing part that comes in while a long transcript is on screen", () => {
    const ids = (items: readonly ChatItem[]) =>
      new Map(items.flatMap((i) => (i.kind === "user_text" ? [[i.text, i.id] as const] : [])));
    /** Everything on screen, oldest first. */
    const all = (h: Harness) => [...h.controller.prefixItems, ...h.controller.model.items];
    /** Three Tasks of one day, their texts its own. */
    const day = (name: string): AmspRecord[] =>
      turns(3, name).map((m) => {
        const payload = m.payload as { text: string };
        return { ...m, payload: { ...payload, text: `${payload.text} of ${name}` } } as AmspRecord;
      });
    const [first, second, third] = [day("04"), day("05"), day("06")];

    /** The tail and two older windows; the second Task of the oldest is missing, or was. */
    async function read(h: Harness, whole: boolean): Promise<void> {
      h.resolveLoad(third, undefined, null, pageInfo({ before: "3:0", earlierTurns: 6 }));
      await flush();
      h.resolveOlder(second, pageInfo({ before: "2:0", earlierTurns: 3, units: 3 }));
      await flush();
      const oldest = whole ? first : [...first.slice(0, 2), mark, ...first.slice(4)];
      h.resolveOlder(oldest, pageInfo({ before: "1:4", earlierTurns: 0, units: 17 }));
      await flush();
    }

    it("reads down to where the transcript starts before anything on screen changes, and every item keeps its id", async () => {
      const h = createHarness();
      const p = h.controller.load();
      h.controller.handleServer({ type: "task_state", state: "idle" });
      await read(h, false);
      await p;
      const before = ids(all(h));
      const shown = all(h);
      expect(before.size).toBe(8);

      h.controller.handleServer({ type: "resync_required", filled: true });
      h.resolveLoad(third, undefined, null, pageInfo({ before: "3:0", earlierTurns: 6 }));
      await flush();
      h.resolveOlder(second, pageInfo({ before: "2:0", earlierTurns: 3, units: 3 }));
      await flush();
      expect(all(h)).toEqual(shown);
      expect(h.controller.older.rereads).toBe(0);
      h.resolveOlder(first, pageInfo({ before: "1:4", earlierTurns: 0, units: 17 }));
      await flush();

      const after = ids(all(h));
      expect(after.size).toBe(9);
      for (const [text, id] of before) expect([text, after.get(text)]).toEqual([text, id]);
      const order = all(h).map((i) => i.id);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(new Set(order).size).toBe(order.length);
      expect(h.controller.older).toMatchObject({ hasMore: true, loading: false, rereads: 1 });
      expect(h.controller.outlineOffset).toBe(0);
    });

    it("goes on numbering above and below without a clash", async () => {
      const h = createHarness();
      const p = h.controller.load();
      h.controller.handleServer({ type: "task_state", state: "idle" });
      await read(h, false);
      await p;
      h.controller.handleServer({ type: "resync_required", filled: true });
      await read(h, true);
      const before = all(h).length;

      void h.controller.loadOlder();
      h.resolveOlder(turns(2, "01"), pageInfo());
      await flush();
      for (const m of turns(1, "09")) h.controller.handleRecord(m);
      const now = all(h).map((i) => i.id);
      expect(now.length).toBeGreaterThanOrEqual(before + 6);
      expect(now).toEqual([...now].sort((a, b) => a - b));
      expect(new Set(now).size).toBe(now.length);
    });
  });

  it("a resync during the backfill closes the window in flight and the newest read owns the row: the backfill goes on from the kept windows", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 30 }));
    await p;
    h.resolveOlder(turns(3), pageInfo({ before: "2:4", earlierTurns: 27, units: 3 }));
    await flush();
    const inFlight = h.stream.next(isOlderRead);
    h.controller.handleServer({ type: "resync_required" });
    expect(inFlight.closed).toBe(true);
    // Same start: the kept windows stand, and the backfill picks up behind them.
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 30 }));
    await flush();
    expect(h.queries().at(-1)).toEqual({ kind: "before", cursor: "2:4", limit: 16 });
    expect(h.controller.older.loading).toBe(true);
    // The closed read's window, sent late anyway, lands nowhere.
    h.stream.window(inFlight, {
      messages: turns(3, "03") as HistoryMessage[],
      page: pageInfo({ units: 3 }),
    });
    await flush();
    expect(h.controller.older.loading).toBe(true);
    h.resolveOlder(turns(16, "03"), pageInfo({ before: "1:0", earlierTurns: 11, units: 16 }));
    await flush();
    expect(h.controller.older.loading).toBe(false);
    expect(texts(h.controller.prefixItems)).toHaveLength(19);
    // And a scroll to the top asks for more.
    void h.controller.loadOlder();
    expect(h.queries().at(-1)).toEqual({ kind: "before", cursor: "1:0", limit: OLDER_UNITS });
  });

  it("an older read from before a rebuild no longer reaches the row", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "2:10", earlierTurns: 30 }));
    await p;
    h.resolveOlder(turns(3), pageInfo({ before: "2:4", earlierTurns: 27, units: 3 }));
    await flush();
    const orphan = h.stream.next(isOlderRead);
    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad(NEW_TASK, undefined, null, pageInfo({ before: "3:0", earlierTurns: 31 }));
    await flush();
    h.stream.progress(orphan, progressOf("window", 5, 10));
    expect(h.controller.transfer.older).toBeNull();
  });

  it("prefix + tail reaching the beginning: prefix superseded without a second fetch", async () => {
    const h = await withPrefix();
    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad(
      [at(userText("old question"), "2026-07-04T00:00:00.000Z"), ...HISTORY_TASK],
      undefined,
      null,
      pageInfo({ earlierTurns: 0 }),
    );
    await flush();
    expect(h.loadCalls()).toBe(3);
    expect(h.controller.prefixItems).toHaveLength(0);
    expect(h.controller.model.items.filter((i) => i.kind === "user_text")).toHaveLength(2);
  });

  it("a response without a page envelope during resync resets the windowed state", async () => {
    const h = await withPrefix();
    h.controller.handleServer({ type: "resync_required" });
    // A window with no envelope holds the whole transcript: nothing older exists.
    h.resolveLoad([at(userText("old question"), "2026-07-04T00:00:00.000Z"), ...HISTORY_TASK]);
    await flush();
    expect(h.loadCalls()).toBe(3);
    expect(h.controller.prefixItems).toHaveLength(0);
    expect(h.controller.older.hasMore).toBe(false);
    expect(h.controller.outlineOffset).toBe(0);
  });
});

describe("history load failure and retry (#6)", () => {
  it("failure surfaces the error and stops loading; retry keeps the buffer (snapshot and initial events are not lost)", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.rejectLoad(new Error("network error"));
    await p;
    expect(h.errors[h.errors.length - 1]).toBe("network error");
    expect(h.loadings[h.loadings.length - 1]).toBe(false);

    const retryP = h.controller.retry();
    h.resolveLoad(HISTORY_TASK);
    await retryP;
    expect(h.errors[h.errors.length - 1]).toBeNull();
    // The idle snapshot in the buffer isn't lost: the history-closing stats row is produced.
    expect(h.controller.model.items.some((i) => i.kind === "task_stats")).toBe(true);
  });

  it("hands the page what a failed read threw, its code kept, and it offers a report", async () => {
    for (const code of ["internal", "machine_unreachable"]) {
      const h = createHarness();
      const p = h.controller.load();
      h.stream.fail(h.stream.next(isWindowRead), "the read failed", code);
      await p;
      expect(h.errors.at(-1)).not.toBeNull();
      expect((h.causes.at(-1) as { code?: unknown }).code).toBe(code);
      expect(isReportable(h.causes.at(-1))).toBe(true);
    }
  });

  it("retry without a failure is a no-op (history is not replayed twice)", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad(HISTORY_TASK);
    await p;
    await h.controller.retry();
    expect(h.loadCalls()).toBe(1);
  });

  it("retry after a FAILED resync rebuild rebuilds into a fresh model (no transcript duplication)", async () => {
    // A successful initial load leaves the transcript populated; a mid-stream resync whose refetch
    // then fails deliberately keeps that old transcript on screen (the atomic swap only replaces it
    // on success). Retry must therefore push the refetched history into a FRESH model — pushing it
    // onto the retained one would duplicate the whole conversation (regression guard).
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad([
      at(userText("q1"), "2026-07-05T00:00:00.000Z"),
      at(assistantText("a1"), "2026-07-05T00:00:01.000Z"),
    ]);
    await p;
    expect(h.controller.model.items.map((i) => i.kind)).toEqual(["user_text", "assistant_text"]);

    // Resync mid-session, but the rebuild's history refetch fails.
    h.controller.handleServer({ type: "resync_required" });
    h.rejectLoad(new Error("network error"));
    await flush();
    expect(h.controller.unread?.error).toBe("network error");
    // The old transcript is retained and stays the page: no failure and no loading is told.
    expect(h.errors.at(-1)).toBeNull();
    expect(h.loadings.at(-1)).toBe(false);
    expect(h.controller.model.items.map((i) => i.kind)).toEqual(["user_text", "assistant_text"]);

    // Retry succeeds: the identical history must land in a fresh model, not be appended onto the retained one.
    const retryP = h.controller.retry();
    h.resolveLoad([
      at(userText("q1"), "2026-07-05T00:00:00.000Z"),
      at(assistantText("a1"), "2026-07-05T00:00:01.000Z"),
    ]);
    await retryP;
    expect(h.controller.model.items.map((i) => i.kind)).toEqual(["user_text", "assistant_text"]);
    expect(h.controller.model.items.filter((i) => i.kind === "user_text")).toHaveLength(1);
  });
});

describe("a transcript on screen that can't be read again", () => {
  const code = (status: number) => ({ code: "internal", message: "no", status });
  /** The newest read of the window is answered with this status, before its stream began. */
  const refuse = async (h: ReturnType<typeof createHarness>, status = 500) => {
    const read = h.stream.next(isWindowRead);
    read.answered = true;
    read.handlers.onError(code(status));
    await settle();
  };
  const shown = async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer({ type: "task_state", state: "running" });
    h.resolveLoad(HISTORY_TASK);
    await p;
    return h;
  };
  const texts = (h: ReturnType<typeof createHarness>) =>
    h.controller.model.items.flatMap((item) => ("text" in item ? [item.text as string] : []));

  /** `flush` under the timers of a test. */
  const settle = () => vi.advanceTimersByTimeAsync(0);
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("stays, is asked for again at a growing distance, and has what came meanwhile once", async () => {
    const h = await shown();
    h.controller.handleRecord(partialText("start", "Hel"), "e1-4");
    h.controller.handleServer({ type: "resync_required" });
    const asked = h.loadCalls();
    await refuse(h);
    expect(h.controller.unread).toMatchObject({ asking: false });
    // The reply goes on; the server says a waiting approval once, after the resync alone.
    h.controller.handleRecord(partialText("delta", "lo"), "e1-5");
    const tc = toolCall({ name: "x", arguments: "{}", toolCallId: "t1" });
    h.controller.handleServer({ type: "approval_request", toolCall: tc });
    for (const wait of [5_000, 10_000]) {
      await vi.advanceTimersByTimeAsync(wait);
      expect(h.controller.unread).toMatchObject({ asking: true });
      await refuse(h);
    }
    expect(h.loadCalls()).toBe(asked + 2);
    expect(texts(h)).toEqual(["question", "answer", "Hel"]);
    expect(h.errors.filter((error) => error !== null)).toEqual([]);
    expect(h.loadings.at(-1)).toBe(false);

    await vi.advanceTimersByTimeAsync(30_000);
    const whole = at(assistantText("Hello"), LATER);
    h.resolveLoad([...HISTORY_TASK, whole]);
    await settle();
    h.controller.handleRecord(whole, "e1-6");
    expect(h.controller.unread).toBeNull();
    expect(texts(h)).toEqual(["question", "answer", "Hello"]);
    expect(h.controller.pendingApprovals.size).toBe(1);
    const settled = h.loadCalls();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(h.loadCalls()).toBe(settled);
  });

  const sent = at(userText("and this?"), LATER);
  const reply = at(assistantText("this too"), "2026-07-05T00:01:05.000Z");
  const unread = async () => {
    const h = await shown();
    h.controller.handleServer({ type: "task_state", state: "idle" });
    h.controller.handleServer({ type: "resync_required" });
    await refuse(h);
    return h;
  };
  /** Retry, and the whole conversation as the answer. */
  const readAgain = async (h: ReturnType<typeof createHarness>, records: AmspRecord[]) => {
    void h.controller.retry();
    h.resolveLoad(records);
    await settle();
    expect(h.controller.unread).toBeNull();
  };

  it("shows a message sent meanwhile and its answer at once, and each once after the read", async () => {
    const h = await unread();
    h.controller.handleServer({ type: "task_state", state: "running" });
    h.controller.handleRecord(sent, "e2-1");
    expect(texts(h)).toEqual(["question", "answer", "and this?"]);
    // The send asks for the messages again, in vain. The rest comes while a read is under way.
    void h.controller.retry();
    await refuse(h);
    void h.controller.retry();
    h.controller.handleRecord(partialText("start", "this"), "e2-2");
    h.controller.handleRecord(reply, "e2-3");
    h.controller.handleServer({ type: "task_state", state: "idle" });
    expect(texts(h)).toEqual(["question", "answer", "and this?", "this too"]);
    const messages = () =>
      h.controller.model.items.flatMap((item) =>
        "text" in item ? [`${item.id} ${item.text}`] : [],
      );
    const before = messages();
    const heard = h.states.length;

    // One Task lay in the gap.
    const missed = at(userText("from elsewhere"), "2026-07-05T00:00:30.000Z");
    h.resolveLoad([...HISTORY_TASK, missed, sent, reply]);
    await settle();
    expect(texts(h)).toEqual(["question", "answer", "from elsewhere", "and this?", "this too"]);
    expect(messages().filter((message) => before.includes(message))).toEqual(before);
    expect(h.states.length).toBe(heard);
    // The conversation goes on after it, in new rows.
    h.controller.handleRecord(at(userText("more"), "2026-07-05T00:02:00.000Z"), "e2-4");
    const all = h.controller.model.items.map(({ id }) => id);
    expect(new Set(all).size).toBe(all.length);
    expect(texts(h).at(-1)).toBe("more");
  });

  it("shows what came between the resync and the refusal, in order", async () => {
    const h = await shown();
    h.controller.handleServer({ type: "resync_required" });
    h.controller.handleRecord(sent, "e2-1");
    h.controller.handleRecord(reply, "e2-2");
    expect(texts(h)).toEqual(["question", "answer"]);
    await refuse(h);
    expect(texts(h)).toEqual(["question", "answer", "and this?", "this too"]);
    // The stream alone has these: the read began before they were written.
    await readAgain(h, HISTORY_TASK);
    expect(texts(h)).toEqual(["question", "answer", "and this?", "this too"]);
  });

  it("keeps a message that waits in the queue, and lets it go with its run, once", async () => {
    const h = await unread();
    const waiting = (...ids: string[]) =>
      ids.map((id) => ({ id, text: `words of ${id}`, images: 0, files: 0 }));
    const state = (state: SessionStatus, ...ids: string[]) =>
      h.controller.handleServer({ type: "task_state", state, pendingFollowUps: waiting(...ids) });
    const queue = () => h.controller.pendingFollowUps.map(({ id }) => id);
    state("running", "a", "b");
    expect(queue()).toEqual(["a", "b"]);
    state("idle", "a", "b");
    state("running", "b");
    h.controller.handleRecord(sent, "e2-1");
    expect(queue()).toEqual(["b"]);
    await readAgain(h, [...HISTORY_TASK, sent]);
    expect(queue()).toEqual(["b"]);
  });

  it("lets a queued note to the running Agent go with its delivery, once", async () => {
    const h = await unread();
    const waiting = ["a", "b"].map((id) => ({ id, text: id, images: 0, audio: 0, files: 0 }));
    const state = (...left: typeof waiting) =>
      h.controller.handleServer({ type: "task_state", state: "running", pendingSteering: left });
    const queue = () => h.controller.pendingSteering.map(({ id }) => id);
    state(...waiting);
    const note = at(userText("[user_steering]\na\n[/user_steering]"), LATER);
    h.controller.handleRecord(note, "e2-1");
    state(waiting[1]!);
    expect(queue()).toEqual(["b"]);
    const notes = () => h.controller.model.items.filter(({ kind }) => kind === "user_steering");
    expect(notes()).toHaveLength(1);
    await readAgain(h, [...HISTORY_TASK, note]);
    expect(queue()).toEqual(["b"]);
    expect(notes()).toHaveLength(1);
  });

  it("keeps what was sent on screen through another resync, its read refused too", async () => {
    const h = await unread();
    h.controller.handleRecord(sent, "e2-1");
    h.controller.handleServer({ type: "resync_required" });
    h.controller.handleRecord(reply, "e3-1");
    void h.controller.retry();
    // Read before the reply was written; the resync behind it asks for the next read.
    h.resolveLoad([...HISTORY_TASK, sent]);
    await settle();
    expect(texts(h)).toEqual(["question", "answer", "and this?", "this too"]);
    await refuse(h);
    expect(texts(h)).toEqual(["question", "answer", "and this?", "this too"]);
    await readAgain(h, [...HISTORY_TASK, sent, reply]);
    expect(texts(h)).toEqual(["question", "answer", "and this?", "this too"]);
  });

  describe("and a subagent of an older window", () => {
    const spawn = [
      at(userText("spawn"), "2026-07-04T00:00:00.000Z"),
      at(
        toolCall({ name: "run_subagent", arguments: '{"prompt":"go"}', toolCallId: "r1" }),
        "2026-07-04T00:00:01.000Z",
      ),
      withOrigin(at(userText("go"), "2026-07-04T00:00:02.000Z"), "c1"),
      withOrigin(at(assistantText("before"), "2026-07-04T00:00:03.000Z"), "c1"),
    ];
    const live = withOrigin(at(assistantText("meanwhile"), LATER), "c1");
    const tail = pageInfo({ before: "2:10", earlierTurns: 1 });
    const said = (h: ReturnType<typeof createHarness>) => {
      const { model, prefixSubagents } = h.controller;
      const child = model.subagents.get("c1") ?? prefixSubagents.get("c1");
      return (child?.items ?? []).flatMap((i) => (i.kind === "assistant_text" ? [i.text] : []));
    };
    const start = async () => {
      const h = createHarness();
      const p = h.controller.load();
      h.controller.handleServer({ type: "task_state", state: "running" });
      h.resolveLoad(HISTORY_TASK, undefined, null, tail);
      await p;
      return h;
    };

    it("says it once, when that window is on screen", async () => {
      const h = await start();
      h.resolveOlder(spawn, pageInfo());
      await settle();
      h.controller.handleServer({ type: "resync_required" });
      await refuse(h);
      h.controller.handleRecord(live, "e2-1");
      expect(said(h)).toEqual(["before", "meanwhile"]);
      void h.controller.retry();
      h.resolveLoad(HISTORY_TASK, undefined, null, tail);
      await settle();
      expect(h.controller.unread).toBeNull();
      expect(said(h)).toEqual(["before", "meanwhile"]);
    });

    it("goes on after the read with the reply it began meanwhile", async () => {
      const h = await start();
      h.resolveOlder(spawn, pageInfo());
      await settle();
      h.controller.handleServer({ type: "resync_required" });
      await refuse(h);
      h.controller.handleRecord(withOrigin(partialText("start", "Hel"), "c1"), "e2-1");
      expect(said(h)).toEqual(["before"]);
      void h.controller.retry();
      h.resolveLoad(HISTORY_TASK, undefined, null, tail);
      await settle();
      h.controller.handleRecord(withOrigin(partialText("delta", "lo"), "c1"), "e2-2");
      expect(said(h)).toEqual(["before", "Hello"]);
    });

    it("says it once, when that window comes with the read", async () => {
      const h = await start();
      h.controller.handleRecord(withOrigin(at(assistantText("first"), LATER), "c1"), "e1-1");
      h.controller.handleServer({ type: "resync_required", filled: true });
      await refuse(h);
      h.controller.handleRecord(live, "e2-1");
      expect(said(h)).toEqual(["first", "meanwhile"]);
      void h.controller.retry();
      h.resolveLoad([sent], undefined, null, pageInfo({ before: "3:0", earlierTurns: 2 }));
      await settle();
      h.resolveOlder([...spawn, ...HISTORY_TASK], pageInfo());
      await settle();
      expect(h.controller.unread).toBeNull();
      expect(said(h)).toEqual(["before", "first", "meanwhile"]);
    });
  });

  describe("and the Agent's questions", () => {
    const call = at(toolCall({ name: "x", arguments: "{}", toolCallId: "t1" }), LATER);
    const ask = (id: string): ServerEvent => ({ type: "approval_request", id, toolCall: call });
    const open = (h: ReturnType<typeof createHarness>) =>
      [...h.controller.pendingApprovals.values()].map(({ id }) => id);
    const cards = (h: ReturnType<typeof createHarness>) =>
      h.controller.model.items.filter(({ kind }) => kind === "tool_call");

    it("shows one asked meanwhile, which goes when another device answers it", async () => {
      const h = await unread();
      h.controller.handleServer({ type: "task_state", state: "running" });
      h.controller.handleServer(ask("q1"));
      expect([open(h), cards(h)]).toEqual([["q1"], [expect.anything()]]);
      const decision = at(approvalDecision("allow", "t1"), "2026-07-05T00:01:01.000Z");
      h.controller.handleRecord(decision, "e2-2");
      expect(open(h)).toEqual([]);
      await readAgain(h, [...HISTORY_TASK, call, decision]);
      expect([open(h), cards(h)]).toEqual([[], [expect.anything()]]);
    });

    it("shows a subagent's too, on the card of that subagent, once", async () => {
      const h = await unread();
      const said = withOrigin(at(assistantText("from the child"), LATER), "c1");
      h.controller.handleRecord(said, "e2-1");
      h.controller.handleServer({ ...ask("q1"), origin: ["c1"] } as ServerEvent);
      const child = () => h.controller.model.subagents.get("c1")!.items.map(({ kind }) => kind);
      expect([open(h), child()]).toEqual([["q1"], ["assistant_text", "tool_call"]]);
      await readAgain(h, HISTORY_TASK);
      expect([open(h), child()]).toEqual([["q1"], ["assistant_text", "tool_call"]]);
    });

    it("shows one asked while the read runs after what led to it, on one card", async () => {
      const h = await shown();
      const asked = ask("q1");
      h.controller.handleServer({ type: "resync_required" });
      h.controller.handleRecord(sent, "e2-1");
      h.controller.handleRecord((asked as { toolCall: AmspRecord }).toolCall, "e2-2");
      h.controller.handleServer(asked);
      const rows = () =>
        h.controller.model.items.map((i) => ("text" in i ? `${i.id} ${i.text}` : `${i.id}`));
      const before = rows();
      expect(cards(h)).toHaveLength(1);
      expect(texts(h)).toEqual(["question", "answer", "and this?"]);
      expect(h.controller.model.items.at(-1)?.kind).toBe("tool_call");
      await refuse(h);
      expect(rows()).toEqual(before);
      await readAgain(h, HISTORY_TASK);
      expect(cards(h)).toHaveLength(1);
      expect(texts(h)).toEqual(["question", "answer", "and this?"]);
      expect(h.controller.model.items.at(-1)?.kind).toBe("tool_call");
      expect(open(h)).toEqual(["q1"]);
    });

    it("doesn't ask again what was answered here", async () => {
      const h = await unread();
      h.controller.handleServer(ask("q1"));
      h.controller.resolveApproval(approvalKey(undefined, "t1"), "q1");
      // The read is faster than the decision.
      await readAgain(h, [...HISTORY_TASK, call]);
      expect(open(h)).toEqual([]);
    });

    it("has the ones that the server says after the resync, before the read ends", async () => {
      const h = await shown();
      h.controller.handleServer(ask("q1"));
      h.controller.handleServer({ type: "resync_required" });
      h.controller.handleServer({ type: "task_state", state: "running" });
      expect(open(h)).toEqual([]);
      h.controller.handleServer(ask("q1"));
      expect(open(h)).toEqual(["q1"]);
      await refuse(h);
      expect(open(h)).toEqual(["q1"]);
      await readAgain(h, [...HISTORY_TASK, call]);
      expect([open(h), cards(h)]).toEqual([["q1"], [expect.anything()]]);
    });

    it("keeps an open one when only the disk had been full", async () => {
      const h = await shown();
      h.controller.handleServer(ask("q1"));
      h.controller.handleServer({ type: "resync_required", filled: true });
      expect(open(h)).toEqual(["q1"]);
      await refuse(h);
      await readAgain(h, [...HISTORY_TASK, call]);
      expect([open(h), cards(h)]).toEqual([["q1"], [expect.anything()]]);
    });

    it("keeps the next run's when the run before it ends during a read", async () => {
      const h = await shown();
      h.controller.handleServer({ type: "resync_required" });
      h.controller.handleServer({ type: "task_state", state: "idle" });
      h.controller.handleServer({ type: "task_state", state: "running" });
      h.controller.handleServer(ask("q2"));
      h.resolveLoad([...HISTORY_TASK, call]);
      await settle();
      expect(open(h)).toEqual(["q2"]);
    });
  });

  it("is asked for at once by Retry, and not twice", async () => {
    const h = await shown();
    h.controller.handleServer({ type: "resync_required" });
    await refuse(h);
    const asked = h.loadCalls();
    void h.controller.retry();
    void h.controller.retry();
    expect(h.loadCalls()).toBe(asked + 1);
    expect(h.loadings.at(-1)).toBe(false);
    h.resolveLoad(HISTORY_TASK);
    await settle();
    expect(h.controller.unread).toBeNull();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.loadCalls()).toBe(asked + 1);
  });

  it("stays after a refusal too, which is not asked about again by itself", async () => {
    const h = await shown();
    h.controller.handleServer({ type: "resync_required" });
    await refuse(h, 404);
    const asked = h.loadCalls();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(h.loadCalls()).toBe(asked);
    expect(h.controller.unread).not.toBeNull();
    expect(texts(h)).toEqual(["question", "answer"]);
  });

  it("asks no more once the conversation is left", async () => {
    const h = await shown();
    h.controller.handleServer({ type: "resync_required" });
    await refuse(h);
    const asked = h.loadCalls();
    h.controller.dispose();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(h.loadCalls()).toBe(asked);
  });

  it("tells the page of a machine out of reach, which shows the copy read-only", async () => {
    const h = await shown();
    h.controller.handleServer({ type: "resync_required" });
    h.stream.fail(h.stream.next(isWindowRead), "gone", "machine_unreachable");
    await settle();
    expect(h.controller.unread).toBeNull();
    expect(h.errors.at(-1)).not.toBeNull();
  });

  describe("has each message that came meanwhile once", () => {
    const second = (n: number) => new Date(Date.parse(LATER) + n * 1_000).toISOString();
    const spoken = (h: ReturnType<typeof createHarness>) =>
      [...h.controller.prefixItems, ...h.controller.model.items].flatMap((item) =>
        "text" in item ? [item.text as string] : [],
      );

    it("when they are more than a window's overlap", async () => {
      const h = await shown();
      h.controller.handleServer({ type: "resync_required" });
      await refuse(h);
      const many = Array.from({ length: 180 }, (_, n) => at(assistantText(`step ${n}`), second(n)));
      many.forEach((msg, n) => h.controller.handleRecord(msg, `e2-${n + 1}`));
      void h.controller.retry();
      h.resolveLoad([...HISTORY_TASK, ...many]);
      await settle();
      expect(h.controller.unread).toBeNull();
      expect(spoken(h)).toEqual(["question", "answer", ...many.map((_, n) => `step ${n}`)]);
    });

    it("when the newest window starts after some of them", async () => {
      const h = createHarness();
      const p = h.controller.load();
      h.controller.handleServer({ type: "task_state", state: "idle" });
      const first = HISTORY_TASK.map((msg, n) => placed(msg, `2:${10 + n}`));
      h.resolveLoad(first, undefined, null, pageInfo({ before: "2:10", earlierTurns: 1 }));
      await p;
      h.resolveOlder([at(userText("old question"), "2026-07-04T00:00:00.000Z")], pageInfo());
      await settle();
      h.controller.handleServer({ type: "resync_required" });
      await refuse(h);

      const task = (name: string, n: number) => [
        at(userText(`question ${name}`), second(n)),
        at(assistantText(`answer ${name}`), second(n + 1)),
      ];
      const [one, two] = [task("one", 0), task("two", 2)];
      [...one, ...two].forEach((msg, n) => h.controller.handleRecord(msg, `e2-${n + 1}`));
      void h.controller.retry();
      const tail = two.map((msg, n) => placed(msg, `3:${n}`));
      h.resolveLoad(tail, undefined, null, pageInfo({ before: "3:0", earlierTurns: 3 }));
      await settle();
      const between = [...first, ...one.map((msg, n) => placed(msg, `2:${20 + n}`))];
      h.resolveOlder(between, pageInfo({ before: "2:10", earlierTurns: 1 }));
      await settle();
      expect(h.controller.unread).toBeNull();
      expect(spoken(h)).toEqual([
        "old question",
        "question",
        "answer",
        "question one",
        "answer one",
        "question two",
        "answer two",
      ]);
    });

    it.each(["the first read", "all of it read again"])(
      "when they are in windows before the newest, after a failure of %s",
      async (read) => {
        const h = createHarness();
        const p = h.controller.load();
        h.controller.handleServer({ type: "task_state", state: "idle" });
        const first = HISTORY_TASK.map((msg, n) => placed(msg, `2:${10 + n}`));
        const firstPage = pageInfo({ before: "2:10", earlierTurns: 1 });
        const older = [at(userText("old question"), "2026-07-04T00:00:00.000Z")];
        if (read === "the first read") {
          await refuse(h);
        } else {
          h.resolveLoad(first, undefined, null, firstPage);
          await p;
          h.resolveOlder(older, pageInfo());
          await settle();
          h.controller.handleServer({ type: "resync_required" });
          await refuse(h);
        }

        const names = ["one", "two", "three"];
        const tasks = names.map((name, n) => [
          at(taskBegin(), second(2 * n)),
          at(userText(`question ${name}`), second(2 * n)),
          at(assistantText(`answer ${name}`), second(2 * n + 1)),
        ]);
        tasks.flat().forEach((msg, n) => h.controller.handleRecord(msg, `e2-${n + 1}`));
        // One that came after the history was read.
        const last = at(userText("question four"), second(9));
        void h.controller.retry();
        h.controller.handleRecord(last, "e2-9");
        const tail = tasks[2]!.map((msg, n) => placed(msg, `4:${n}`));
        h.resolveLoad(tail, undefined, null, pageInfo({ before: "4:0", earlierTurns: 4 }));
        await settle();
        const between = tasks.slice(0, 2).flat();
        h.resolveOlder(
          [...first, ...between.map((msg, n) => placed(msg, `3:${n}`))],
          pageInfo({ before: "2:10", earlierTurns: 1 }),
        );
        await settle();
        if (read === "the first read") {
          h.resolveOlder(older, pageInfo());
          await settle();
        }
        expect(spoken(h)).toEqual([
          "old question",
          "question",
          "answer",
          ...names.flatMap((name) => [`question ${name}`, `answer ${name}`]),
          "question four",
        ]);
      },
    );
  });
});

describe("history over the stream", () => {
  const idle: ServerEvent = { type: "task_state", state: "idle" };

  it("a machine's read shows the window's progress until the window is on screen, then the fill's until it is filled", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const read = h.stream.reads[0]!;
    h.stream.progress(read, progressOf("window", 10_000, 40_000));
    expect(h.controller.transfer).toEqual({
      window: progressOf("window", 10_000, 40_000),
      older: null,
      fill: null,
    });
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo());
    await p;
    expect(h.controller.transfer.window).toBeNull();
    h.stream.progress(read, progressOf("fill", 1_000, 9_000_000));
    expect(h.controller.transfer.fill).toEqual(progressOf("fill", 1_000, 9_000_000));
    read.handlers.onFilled?.();
    expect(h.controller.transfer).toEqual({ window: null, older: null, fill: null });
    // A read with an end: closed by its reader, or the socket would read the window again.
    expect(read.closed).toBe(true);
  });

  it("an older window's progress shows as its own while it comes over", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "1:8", earlierTurns: 1 }));
    await p;
    const older = h.stream.next((q) => q.kind === "before");
    h.stream.progress(older, progressOf("window", 2_000, 90_000));
    expect(h.controller.transfer.older).toEqual(progressOf("window", 2_000, 90_000));
    h.resolveOlder(HISTORY_TASK, pageInfo());
    await flush();
    expect(h.controller.transfer.older).toBeNull();
  });

  it("leaving the conversation closes every read it opened, the fill included, and nothing sent afterwards lands", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer(idle);
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo({ before: "1:8", earlierTurns: 1 }));
    await p;
    expect(h.stream.reads.filter((r) => !r.closed)).toHaveLength(2); // the fill, and an older window
    h.controller.dispose();
    expect(h.stream.reads.every((r) => r.closed)).toBe(true);
    h.stream.window(h.stream.reads[1]!, {
      messages: [at(userText("late"), "2026-07-04T00:00:00.000Z")] as HistoryMessage[],
      page: pageInfo(),
    });
    await flush();
    expect(h.controller.prefixItems).toHaveLength(0);
  });

  /** Three Tasks, one of whose answers is longer than a frame. */
  const LONG_WINDOW: HistoryMessage[] = [
    at(userText("q1"), "2026-07-05T00:00:00.000Z"),
    at(assistantText("a".repeat(500)), "2026-07-05T00:00:01.000Z"),
    at(userText("q2"), "2026-07-05T00:01:00.000Z"),
    at(assistantText("a2"), "2026-07-05T00:01:01.000Z"),
    at(userText("q3"), "2026-07-05T00:02:00.000Z"),
    at(assistantText("a3"), "2026-07-05T00:02:01.000Z"),
  ];
  const userTexts = (h: Harness) =>
    h.controller.model.items.filter((i) => i.kind === "user_text").map((i) => i.text);

  it("a stream re-issued mid-window takes no frame twice: the server goes on from the last id, re-sending the frame in flight", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer(idle);
    const read = h.stream.reads[0]!;
    const events = windowEvents({ messages: LONG_WINDOW, page: pageInfo() }, { frameChars: 200 });
    expect(events.some((e) => e.name === "part")).toBe(true);
    const cut = 3;
    deliver(read.handlers, events.slice(0, cut));
    deliver(read.handlers, events.slice(cut - 1));
    await p;
    expect(userTexts(h)).toEqual(["q1", "q2", "q3"]);
    const long = h.controller.model.items.find((i) => i.kind === "assistant_text");
    expect(long?.kind === "assistant_text" && long.text).toBe("a".repeat(500));
  });

  it("a window rebuilt under a new id after a drop replaces the one in part: every record lands once", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer(idle);
    const read = h.stream.reads[0]!;
    const content = { messages: LONG_WINDOW, page: pageInfo() };
    deliver(read.handlers, windowEvents(content, { windowId: "w1", frameChars: 200 }).slice(0, 4));
    deliver(read.handlers, windowEvents(content, { windowId: "w2", frameChars: 200 }));
    await p;
    expect(userTexts(h)).toEqual(["q1", "q2", "q3"]);
  });

  it("a stream that lost frames is read again from scratch, and one that keeps losing them fails", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const events = windowEvents({ messages: LONG_WINDOW, page: pageInfo() }, { frameChars: 200 });
    // The frame right after the page never arrived: what follows starts past what is held.
    const lost = [events[0]!, ...events.slice(2)];
    deliver(h.stream.reads[0]!.handlers, lost);
    expect(h.stream.reads[0]!.closed).toBe(true);
    expect(h.stream.reads).toHaveLength(2);
    deliver(h.stream.reads[1]!.handlers, lost);
    deliver(h.stream.reads[2]!.handlers, lost);
    await p;
    expect(h.stream.reads).toHaveLength(3);
    expect(h.stream.reads.every((r) => r.closed)).toBe(true);
    expect(h.errors.at(-1)).toEqual(expect.any(String));
    expect(h.controller.model.items).toHaveLength(0);
  });

  it("a stream that closes a window it never began is read again, not left open", () => {
    const h = createHarness();
    void h.controller.load();
    const first = h.stream.reads[0]!;
    first.handlers.onDone?.("w9");
    expect(first.closed).toBe(true);
    expect(h.stream.reads).toHaveLength(2);
  });

  it("a live copy of a history record that came folded is dropped as a duplicate, not drawn twice", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const thought = at(thinkingMessage("weighing it ".repeat(4_000)), "2026-07-05T00:00:01.000Z");
    // The live copy, whole, arrived while the window was read; the window's copy is folded.
    h.controller.handleRecord(thought, "e1-2");
    h.controller.handleServer(idle);
    const source = { agentId: "a1", sessionId: "s1", fileIndex: 1, ordinal: 1 };
    const folded = elideHistoryRecord(thought, source).record;
    h.resolveLoad(
      [HISTORY_TASK[0]!, folded, ...HISTORY_TASK.slice(1)],
      undefined,
      null,
      pageInfo(),
    );
    await p;
    expect(h.controller.model.items.filter((i) => i.kind === "thinking")).toHaveLength(1);
  });

  it("a live tool output whose image the window carries by reference is a duplicate of its history copy", async () => {
    const h = createHarness();
    const p = h.controller.load();
    const big = `data:image/png;base64,${"A".repeat(40_000)}`;
    const call = at(
      toolCall({ name: "screenshot", arguments: "{}", toolCallId: "t1" }),
      "2026-07-05T00:00:01.000Z",
    );
    const live = at(
      toolCallOutput({ output: "ok", toolCallId: "t1", status: "completed", images: [big] }),
      "2026-07-05T00:00:02.000Z",
    );
    // The stream delivered the output, its picture inline, while the window was read.
    h.controller.handleRecord(call, "e1-1");
    h.controller.handleRecord(live, "e1-2");
    h.controller.handleServer(idle);
    const ref = "/api/sessions/s1/trace-image?file=1&ordinal=2";
    const pageCopy = placed({ ...live, payload: { ...live.payload, images: [ref] } }, "1:2");
    h.resolveLoad(
      [HISTORY_TASK[0]!, call, pageCopy, ...HISTORY_TASK.slice(1)],
      undefined,
      null,
      pageInfo(),
    );
    await p;
    expect(findToolCard(h.controller.model, [], "t1")?.images).toEqual([ref]);
  });

  it("a child's live tool output is a duplicate of its window copy, whose large image the window folded away", () => {
    // A child's record has no Trace position, so its image cannot be carried by reference: the
    // window folds a large one to nothing, while the stream carries its bytes.
    const live = withOrigin(
      at(
        toolCallOutput({
          output: "shot",
          toolCallId: "t1",
          status: "completed",
          images: [`data:image/png;base64,${"A".repeat(40_000)}`],
        }),
        "2026-07-05T00:00:02.000Z",
      ),
      "c1",
    );
    const source = { agentId: "a1", sessionId: "c1", fileIndex: 1, ordinal: 4 };
    const { record: windowCopy, elided } = elideHistoryRecord(live, source);
    expect(elided.map((e) => e.path)).toEqual(["payload.images.0"]);
    expect(isDuplicate(buildDedupIndex([windowCopy]), live)).toBe(true);
  });

  it("Retry now opens the window read again while the server waits for the machine", () => {
    const h = createHarness();
    void h.controller.load();
    const first = h.stream.reads[0]!;
    h.stream.progress(
      first,
      progressOf("window", 0, 0, {
        reason: "retrying",
        attempt: 2,
        maxAttempts: 5,
        nextAt: 1_006_000,
      }),
    );
    h.controller.retryNow();
    expect(first.closed).toBe(true);
    expect(h.stream.reads).toHaveLength(2);
    expect(h.stream.reads[1]!.query).toEqual(first.query);
  });

  /** A window whose one tool output came folded: a preview and the entry naming the whole. */
  async function foldedCard(whole: string): Promise<{ h: Harness; card: ToolCallItem }> {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer(idle);
    const call = at(
      toolCall({ name: "exec_command", arguments: '{"cmd":"cat big.log"}', toolCallId: "c1" }),
      "2026-07-05T00:00:01.000Z",
    );
    const output = at(
      toolCallOutput({ output: "headtail", toolCallId: "c1", status: "completed" }),
      "2026-07-05T00:00:02.000Z",
    );
    const elided = [
      { path: "payload.output", bytes: whole.length, lines: 1, head: 4, ref: "ref-out" },
    ];
    const folded: HistoryMessage = { ...output, elided };
    h.resolveLoad([HISTORY_TASK[0]!, call, folded], undefined, null, pageInfo());
    await p;
    return { h, card: findToolCard(h.controller.model, [], "c1")! };
  }

  it("unfolding an item fetches its folded value by its ref and shows the whole once it has arrived", async () => {
    const whole = "the whole output ".repeat(2_000);
    const { h, card } = await foldedCard(whole);
    expect(card.output).toBe("headtail");
    h.controller.loadBodies(card);
    h.controller.loadBodies(card); // a second unfold while fetching asks nothing more
    expect(h.stream.bodies.map((b) => b.ref)).toEqual(["ref-out"]);
    const body = h.stream.bodies[0]!;
    body.handlers.onProgress?.(progressOf("window", 8_000, whole.length));
    expect(card.bodyLoad).toEqual({ doneBytes: 8_000, totalBytes: whole.length, error: null });
    body.handlers.onRecords?.({ windowId: "b", offset: 0, text: whole.slice(0, 100) }, "part");
    body.handlers.onRecords?.({ windowId: "b", offset: 100, text: whole.slice(100) }, "part");
    body.handlers.onDone?.(null);
    expect(card.output).toBe(whole);
    expect(card.bodyLoad).toBeUndefined();
    expect(card.elidedOutput).toBeUndefined();
  });

  it("a resync while a folded value comes over hands the fetch to the rebuilt item: no second fetch, and the item ends whole", async () => {
    const whole = "the whole output ".repeat(2_000);
    const { h, card } = await foldedCard(whole);
    h.controller.loadBodies(card);
    h.controller.handleServer({ type: "resync_required" });
    const output = at(
      toolCallOutput({ output: "headtail", toolCallId: "c1", status: "completed" }),
      "2026-07-05T00:00:02.000Z",
    );
    const elided = [
      { path: "payload.output", bytes: whole.length, lines: 1, head: 4, ref: "ref-out" },
    ];
    h.resolveLoad(
      [
        HISTORY_TASK[0]!,
        at(
          toolCall({ name: "exec_command", arguments: '{"cmd":"cat big.log"}', toolCallId: "c1" }),
          "2026-07-05T00:00:01.000Z",
        ),
        { ...output, elided } as HistoryMessage,
      ],
      undefined,
      null,
      pageInfo(),
    );
    await flush();
    const rebuilt = findToolCard(h.controller.model, [], "c1")!;
    expect(rebuilt).not.toBe(card);
    // Opened again on the rebuilt card: it joins the fetch running, it does not start another.
    h.controller.loadBodies(rebuilt);
    expect(h.stream.bodies).toHaveLength(1);
    const body = h.stream.bodies[0]!.handlers;
    body.onRecords?.({ windowId: "b", offset: 0, text: whole }, "part");
    body.onDone?.(null);
    expect(rebuilt.output).toBe(whole);
    expect(rebuilt.bodyLoad).toBeUndefined();

    // A later resync builds the item folded again: it takes the whole value back as it is built.
    h.controller.handleServer({ type: "resync_required" });
    h.resolveLoad(
      [
        HISTORY_TASK[0]!,
        at(
          toolCall({ name: "exec_command", arguments: '{"cmd":"cat big.log"}', toolCallId: "c1" }),
          "2026-07-05T00:00:01.000Z",
        ),
        { ...output, elided } as HistoryMessage,
      ],
      undefined,
      null,
      pageInfo(),
    );
    await flush();
    expect(findToolCard(h.controller.model, [], "c1")!.output).toBe(whole);
    expect(h.stream.bodies).toHaveLength(1);
  });

  it("a folded value's progress never runs back when its stream is sent again from the start", async () => {
    const whole = "x".repeat(40_000);
    const { h, card } = await foldedCard(whole);
    h.controller.loadBodies(card);
    const body = h.stream.bodies[0]!.handlers;
    const seen: number[] = [];
    for (const done of [0, 30_000, 0, 10_000]) {
      body.onProgress?.(progressOf("heavy", done, whole.length));
      seen.push(card.bodyLoad!.doneBytes);
    }
    expect(seen).toEqual([0, 30_000, 30_000, 30_000]);
  });

  it("once the window is on screen, a re-issue that builds the window again does not show as the fill", async () => {
    const h = createHarness();
    const p = h.controller.load();
    h.controller.handleServer(idle);
    const read = h.stream.reads[0]!;
    h.resolveLoad(HISTORY_TASK, undefined, null, pageInfo());
    await p;
    h.stream.progress(read, progressOf("fill", 1_000_000, 3_000_000));
    // The stream dropped for longer than the server holds a window: it builds the window again.
    h.stream.progress(read, progressOf("window", 10_000, 60_000));
    expect(h.controller.transfer.fill).toEqual(progressOf("fill", 1_000_000, 3_000_000));
  });

  it("a failed fetch of a folded value is said on the item and starts over on the next unfold", async () => {
    const { h, card } = await foldedCard("x".repeat(20_000));
    h.controller.loadBodies(card);
    h.stream.bodies[0]!.handlers.onError({ code: "test_failure", message: "gone" });
    expect(card.bodyLoad?.error).toBe("gone");
    expect(card.output).toBe("headtail");
    h.controller.loadBodies(card);
    expect(h.stream.bodies).toHaveLength(2);
    expect(card.bodyLoad?.error).toBeNull();
  });
});
