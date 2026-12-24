/**
 * The chat header's elapsed time (packages/web/src/lib/amsp/session-work.ts), read off the
 * records as they stream and off every window the server cuts from the same Traces: the figure
 * is one, wherever the page begins.
 *
 * - Given subagents that ran side by side, past their parent's Task, one level down and again
 *   later, then the time is the union of all of it: overlaps once, idle time not at all.
 * - Given that conversation watched live, or reloaded with any number of Tasks on the page, then
 *   it shows the same time, and the same part of it as subagents' alone.
 * - Given a subagent still at work, whether its spawn is on the page or before it, then the time
 *   goes on from the server's clock, and settles where a reload puts it once the subagent ends.
 * - Given a subagent the page names without its records (too large), then its time counts too.
 * - Given a subagent sent on after an earlier Trace file was summed up, then the sum follows it.
 * - Given a subagent a server exit cut short before any request ended, then its time ends with
 *   its last message, not where the next server wrote the Task's end.
 * - Given work stopped in the middle of a command, the conversation's or a subagent's, then its
 *   time runs up to the stop, so it does not fall back to the request that asked for the command.
 * - Given a stopped Task that is retried later, then the time between the two is not counted.
 * - Given Traces without Task records (older versions), then the time is the same, and nothing
 *   is still running.
 */
import { appendFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  abortEvent,
  assistantText,
  requestBegin,
  requestEnd,
  sessionMeta,
  subagentEvent,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import {
  createStreamModel,
  finalizeHistory,
  pushMessage,
  pushMessages,
  seedHistoryWindow,
  type StreamModel,
} from "../../../packages/web/src/lib/amsp/stream-model.js";
import { sessionWork, sessionWorking } from "../../../packages/web/src/lib/amsp/session-work.js";
import { messagesPageInfo } from "../src/session-history.js";
import { MESSAGES_PAGE_MAX_BYTES } from "../src/trace-service.js";
import { makeTempRoot, makeTraceHarness, removeTempRoot, writeTraceFile } from "./helpers.js";

const P = "project-w";
const A = "agent-w";
const DAY = "2026-07-20";
const MAIN = "session-2026-07-20-10-00-00-aaaa0001";
const FIRST = "session-2026-07-20-10-00-02-bbbb0002";
const SECOND = "session-2026-07-20-10-00-04-cccc0003";
const DEEPER = "session-2026-07-20-10-00-15-dddd0004";

/** Seconds into the conversation, as epoch ms. */
const sec = (s: number): number => Date.parse("2026-07-20T10:00:00.000Z") + s * 1000;
const at = (s: number, msg: AmspRecord): AmspRecord => ({
  ...msg,
  timestamp: new Date(sec(s)).toISOString(),
});
const count = (total: number) => ({ cache_read: 0, cache_write: 0, output: total, total });

/** A Task from `from` to `to`, `inside` being what its Session records meanwhile; `to` null: still running. */
function task(from: number, to: number | null, inside: AmspRecord[] = [], reply = "a") {
  return [
    at(from, taskBegin()),
    at(from, userText(`prompt at ${from}`)),
    at(from + 0.5, requestBegin()),
    ...inside,
    ...(to === null
      ? []
      : [
          at(to, assistantText(reply)),
          at(to, requestEnd("completed")),
          at(to, tokenUsage(count(10), count(10))),
          at(to + 0.1, taskEnd()),
        ]),
  ];
}

/** A Task from `from`, stopped at `stop` in the middle of the command its request asked for by `asked`. */
function cutShort(from: number, asked: number, stop: number): AmspRecord[] {
  return [
    ...task(from, null),
    at(asked, toolCall({ name: "exec_command", arguments: "{}", toolCallId: `call-${from}` })),
    at(asked, requestEnd("completed")),
    at(stop, toolCallOutput({ output: "line 1", toolCallId: `call-${from}`, status: "aborted" })),
    at(stop, abortEvent("user_abort")),
    at(stop + 0.1, taskEnd()),
  ];
}

function opening(sessionId: string, s: number): AmspRecord {
  return at(
    s,
    sessionMeta({
      session_id: sessionId,
      model_id: "m1",
      provider: "custom",
      model_context_window: 1000,
      system_prompt: "sp",
      agent_state: "/tmp/a",
      workspace: "/tmp/w",
      source: "user",
    }),
  );
}

type Traces = Record<string, AmspRecord[][]>;

/**
 * Work 0–80, 200–230 and 300–305: 115 s, 30 of them the conversation's own Tasks.
 * FIRST and SECOND run beside each other and past the first Task; DEEPER, FIRST's own, past
 * the second; FIRST is sent on in the third.
 */
function conversation(): Traces {
  return {
    [MAIN]: [
      [
        opening(MAIN, 0),
        ...task(0, 10, [at(2, subagentEvent(FIRST)), at(4, subagentEvent(SECOND))]),
        ...task(70, 75),
      ],
      [opening(MAIN, 199), ...task(200, 210), ...task(300, 305)],
    ],
    [FIRST]: [
      [opening(FIRST, 2), ...task(3, 60, [at(15, subagentEvent(DEEPER))]), ...task(205, 230)],
    ],
    [SECOND]: [[opening(SECOND, 4), ...task(5, 50)]],
    [DEEPER]: [[opening(DEEPER, 15), ...task(20, 80)]],
  };
}

const CHAINS: Record<string, string[]> = {
  [MAIN]: [],
  [FIRST]: [FIRST],
  [SECOND]: [SECOND],
  [DEEPER]: [FIRST, DEEPER],
};

/** The records as the page receives them live, up to `until`: every Session's, by time. */
function live(traces: Traces, until: number): StreamModel {
  const model = createStreamModel();
  const records = Object.entries(traces).flatMap(([sessionId, files]) =>
    files.flat().map((msg) => ({
      msg: CHAINS[sessionId]!.length > 0 ? { ...msg, origin: CHAINS[sessionId]! } : msg,
      ms: Date.parse(msg.timestamp),
    })),
  );
  // Array.sort is stable, so each Session's records keep their order.
  for (const { msg, ms } of records.sort((a, b) => a.ms - b.ms)) {
    const type = (msg.payload as { type?: string }).type;
    if (ms > sec(until) || type === "subagent") continue;
    pushMessage(model, msg, ms);
    if (type === "task_end" && msg.origin === undefined) finalizeHistory(model);
  }
  return model;
}

describe("the chat header's elapsed time across history windows", () => {
  let root: string;
  let harness: ReturnType<typeof makeTraceHarness>;

  beforeEach(async () => {
    root = await makeTempRoot();
    harness = makeTraceHarness(root);
  });
  afterEach(async () => {
    harness.close();
    await removeTempRoot(root);
  });

  async function write(traces: Traces): Promise<void> {
    for (const [sessionId, files] of Object.entries(traces)) {
      for (const [i, records] of files.entries()) {
        await writeTraceFile(root, P, A, DAY, sessionId, i + 1, records);
      }
    }
  }

  /** The page reloaded at `now` with the newest `tasks` Tasks on it. */
  async function reload(tasks: number, now: number, idle = true): Promise<StreamModel> {
    const page = await harness.service.readMessagesPage(P, A, MAIN, { kind: "tail", limit: tasks });
    const model = createStreamModel();
    seedHistoryWindow(model, messagesPageInfo(page), MAIN, sec(now));
    pushMessages(model, page.messages, sec(now), sec(now));
    if (idle) finalizeHistory(model);
    return model;
  }

  const timeOf = (model: StreamModel, now: number) => {
    const { totalMs, subagentsOnlyMs } = sessionWork(model, sec(now));
    return { total: totalMs / 1000, subagentsOnly: subagentsOnlyMs / 1000 };
  };

  it("is the union of the conversation's and its subagents' Tasks, live and on every reload", async () => {
    const traces = conversation();
    await write(traces);

    expect(timeOf(live(traces, 400), 400)).toEqual({ total: 115, subagentsOnly: 85 });
    for (const tasks of [1, 2, 3, 4]) {
      const page = await reload(tasks, 400);
      expect(sessionWorking(page)).toBe(false);
      expect(timeOf(page, 400), `${tasks} Tasks on the page`).toEqual({
        total: 115,
        subagentsOnly: 85,
      });
    }
  });

  it("goes on while a subagent works alone, and settles where a reload puts it", async () => {
    const running = conversation();
    running[SECOND]![0]!.push(...task(304, null));
    await write(running);

    const watched = live(running, 400);
    const pages = [await reload(1, 400), await reload(3, 400), await reload(4, 400)];
    for (const page of [watched, ...pages]) {
      expect(sessionWorking(page)).toBe(true);
      expect(timeOf(page, 400).total).toBe(210);
      expect(timeOf(page, 407).total).toBe(217);
    }

    const ending = [at(409, requestEnd("completed")), at(410, taskEnd())];
    running[SECOND]![0]!.push(...ending);
    await write(running);
    pages.push(await reload(1, 500), await reload(4, 500));
    for (const page of [watched, ...pages.slice(0, 3)]) {
      for (const msg of ending) {
        pushMessage(page, { ...msg, origin: [SECOND] }, Date.parse(msg.timestamp));
      }
    }
    for (const page of [watched, ...pages]) {
      expect(sessionWorking(page)).toBe(false);
      expect(timeOf(page, 500).total).toBe(219);
    }
  });

  it("counts a subagent sent on from before the page as its Task begins", async () => {
    await write(conversation());
    const page = await reload(1, 400);

    for (const msg of task(450, null)) {
      pushMessage(page, { ...msg, origin: [SECOND] }, Date.parse(msg.timestamp));
    }

    expect(sessionWorking(page)).toBe(true);
    expect(timeOf(page, 460).total).toBe(125);
  });

  it("counts a subagent too large for the page", async () => {
    const traces = conversation();
    const large = "x".repeat(MESSAGES_PAGE_MAX_BYTES + 1);
    traces[SECOND] = [[opening(SECOND, 4), ...task(5, 150, [], large)]];
    await write(traces);

    for (const tasks of [1, 2, 3, 4]) {
      expect(timeOf(await reload(tasks, 400), 400).total, `${tasks} Tasks`).toBe(185);
    }
  });

  it("follows a subagent sent on after the Trace file that names it was summed up", async () => {
    await write(conversation());
    expect(timeOf(await reload(1, 400), 400).total).toBe(115);

    const more = task(450, 460).map((msg) => JSON.stringify(msg) + "\n");
    const file = `${root}/projects/${P}/agents/${A}/traces/${DAY}/${SECOND}_001.jsonl`;
    await appendFile(file, more.join(""));

    expect(timeOf(await reload(1, 500), 500).total).toBe(125);
  });

  it("ends a subagent cut short by a server exit with its last message", async () => {
    const traces = conversation();
    traces[SECOND]![0]!.push(
      ...task(310, null),
      at(320, thinkingMessage("half a thought")),
      at(90_000, abortEvent("server_shutdown")),
      at(90_000, taskEnd()),
    );
    await write(traces);

    for (const tasks of [1, 4]) {
      expect(timeOf(await reload(tasks, 99_000), 99_000).total, `${tasks} Tasks`).toBe(125);
    }
  });

  it("counts work stopped in the middle of a command up to the stop", async () => {
    const traces = conversation();
    traces[MAIN]![1]!.push(...cutShort(420, 421, 450), ...task(470, 475));
    traces[SECOND]![0]!.push(...cutShort(500, 501, 540));
    await write(traces);

    expect(timeOf(live(traces, 449), 449).total).toBe(115 + 29);
    expect(timeOf(live(traces, 451), 460).total).toBe(115 + 30);
    expect(timeOf(live(traces, 539), 539).total).toBe(115 + 30 + 5 + 39);
    expect(timeOf(live(traces, 600), 600).total).toBe(115 + 30 + 5 + 40);
    for (const tasks of [1, 2, 3, 6]) {
      const page = await reload(tasks, 600);
      expect(sessionWorking(page)).toBe(false);
      expect(timeOf(page, 600).total, `${tasks} Tasks`).toBe(115 + 30 + 5 + 40);
    }
  });

  it("leaves out the time between a stop and the Retry", async () => {
    const traces = conversation();
    const retry = task(480, 485).filter(
      (msg) => (msg.payload as { role?: string }).role !== "user",
    );
    traces[MAIN]![1]!.push(...cutShort(420, 421, 450), ...retry, ...task(500, 505));
    await write(traces);

    const total = 115 + 30 + 4.5 + 5;
    expect(timeOf(live(traces, 600), 600).total).toBe(total);
    for (const tasks of [1, 2, 3, 6]) {
      expect(timeOf(await reload(tasks, 600), 600).total, `${tasks} Tasks`).toBe(total);
    }
  });

  it("reads Traces without Task records the same, with nothing left running", async () => {
    const traces = conversation();
    for (const files of Object.values(traces)) {
      for (const [i, records] of files.entries()) {
        files[i] = records.filter((msg) => !/^task_/.test((msg.payload as { type: string }).type));
      }
    }
    await write(traces);

    for (const tasks of [1, 2, 3, 4]) {
      const page = await reload(tasks, 400);
      expect(sessionWorking(page)).toBe(false);
      expect(timeOf(page, 400).total, `${tasks} Tasks`).toBe(115);
    }
  });
});
