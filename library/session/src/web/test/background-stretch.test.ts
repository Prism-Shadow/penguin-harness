// @vitest-environment jsdom
/**
 * Background work in the transcript (features/chat/background-stretch.ts, session-stretch.tsx,
 * message-stream.tsx), from the records of a conversation to what is on screen:
 *
 * - Given reports and steps the harness started and no word of the agent among them, one closed
 *   line stands for them, saying how many steps finished and how many were stopped; opened, every
 *   row is there as it is without the line. One row alone stays as it is.
 * - A launch is not a step of its own: the report of what it launched is. With nothing finished
 *   yet, the line says how many tasks were started.
 * - Whatever the reader is meant to see stands outside the line and splits it: the agent's words,
 *   a failed report, a step that waits for his approval, an error, a stopped run.
 * - The steps of a Task the reader started are never folded, nor is what the harness adds right
 *   behind his message, nor a goal's rounds, by the messages the goal plugin itself writes.
 * - While work goes on, the same line counts up; what the reader opened stays open when rows join
 *   it at the end, and when an older page joins it at the start.
 * - Folded, it leaves a jump target for every message in it.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  abortEvent,
  assistantText,
  requestBegin,
  requestEnd,
  sessionMeta,
  taskBegin,
  taskEnd,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp";
import type { AmspRecord } from "@prismshadow/amsp";
import { buildBackgroundTaskDoneMessage } from "@prismshadow/amsp/markers";
import { MemoryRouter } from "react-router";
import { MessageItems } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import {
  LocaleProvider,
  ThemeProvider,
  approvalKey,
  createStreamModel,
  en,
  finalizeHistory,
  pushMessages,
  setActiveStrings,
  zh,
  type ChatItem,
} from "@prismshadow/penguin-web/internal";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

/** The goal plugin's own messages; it ships plain scripts, so they are loaded by path. */
const GOAL_LIB = "../../../../../plugins/goal/hooks/lib.mjs";
const { roundMessage, wrapUpMessage } = (await import(GOAL_LIB)) as Record<
  "roundMessage" | "wrapUpMessage",
  (goal: object, file: string) => string
>;

const meta = () =>
  sessionMeta({
    session_id: "s1",
    provider: "deepseek",
    model_id: "deepseek-flash",
    model_context_window: 131072,
    system_prompt: "",
    agent_state: "/a",
    workspace: "/w",
    source: "user",
  });

let calls = 0;
beforeEach(() => {
  calls = 0;
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
  setActiveStrings(en);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(async () => {
  await unmountAll();
  setActiveStrings(zh);
});

/** One command the agent ran, and what came back. */
const step = (args: object = { cmd: "ls" }, output = "notes.md"): AmspRecord[] => {
  const toolCallId = `call_${++calls}`;
  return [
    requestBegin(),
    toolCall({ name: "exec_command", arguments: JSON.stringify(args), toolCallId }),
    requestEnd("completed"),
    toolCallOutput({ output, toolCallId, status: "completed" }),
  ];
};
const says = (text: string): AmspRecord[] => [
  requestBegin(),
  assistantText(text),
  requestEnd("completed"),
];
const report = (status: "completed" | "failed" | "stopped" = "completed") =>
  userText(
    buildBackgroundTaskDoneMessage({ id: "3f2a", kind: "subagent", status, detail: "" }, "Notes."),
    "harness",
  );
const task = (...records: (AmspRecord | AmspRecord[])[]): AmspRecord[] => [
  taskBegin(),
  ...records.flat(),
  taskEnd(),
];
/** The reader asks, the agent answers. */
const asked = () => task(userText("Check the logs"), step(), says("On it."));

function history(...records: AmspRecord[][]): ChatItem[] {
  const model = createStreamModel();
  pushMessages(model, [meta(), ...records.flat()]);
  finalizeHistory(model);
  return model.items;
}

const transcript = (items: ChatItem[], over: Partial<StreamRenderContext> = {}) =>
  h(
    MemoryRouter,
    null,
    h(
      LocaleProvider,
      null,
      h(
        ThemeProvider,
        null,
        h(MessageItems, {
          items,
          ctx: {
            origin: [],
            pendingApprovals: new Map(),
            onApprove: async () => {},
            taskRunning: false,
            ...over,
          },
        }),
      ),
    ),
  );

/** The lines on screen, each with its words, its button and whether it is open. */
const lines = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-stretch]")).map((element) => {
    const head = element.querySelector<HTMLElement>("[data-slot='head']")!;
    return {
      element,
      head,
      title: head.querySelector("[data-slot='label']")!.textContent,
      open: head.getAttribute("aria-expanded") === "true",
    };
  });
const titles = () => lines().map((line) => line.title);
const page = () => document.body.textContent ?? "";
const REPORT = en.chat.backgroundDone("subagent", "completed");

describe("background work in the transcript", () => {
  it("folds a run of the harness's own rows into one closed line, and opens to every row", async () => {
    await mount(
      transcript(
        history(
          asked(),
          task(report(), step()),
          task(report(), step(), step()),
          task(report("stopped")),
        ),
      ),
    );
    expect(titles()).toEqual(["Background work: 5 steps finished, 1 step stopped"]);
    const [line] = lines();
    expect(line!.open).toBe(false);
    expect(page()).not.toContain(REPORT);
    expect(page()).toContain("On it.");

    await click(line!.head);
    const opened = line!.element.textContent!;
    expect(opened.split(REPORT)).toHaveLength(3);
    expect(opened).toContain(en.chat.backgroundDone("subagent", "stopped"));
    expect(opened.split(en.chat.workDone)).toHaveLength(3);
  });

  it("says it in Chinese", async () => {
    stubLocalStorage(memoryStorage({ "penguin.lang": "zh" }));
    setActiveStrings(zh);
    await mount(transcript(history(asked(), task(report()), task(report("stopped")))));
    expect(titles()).toEqual(["后台工作：已完成 1 步，已停止 1 步"]);
  });

  it("leaves a single row as it is", async () => {
    await mount(transcript(history(asked(), task(report(), says("Three pages are slow.")))));
    expect(titles()).toEqual([]);
    expect(page()).toContain(REPORT);
  });

  it("does not count a launch, whose report is the step", async () => {
    await mount(
      transcript(
        history(
          asked(),
          task(report(), step({ cmd: "sleep 9", run_in_background: true })),
          task(report()),
        ),
      ),
    );
    expect(titles()).toEqual(["Background work: 2 steps finished"]);
  });

  it("says what was started while nothing has finished", async () => {
    const launch = () => step({ cmd: "sleep 9", run_in_background: true });
    await mount(
      transcript(
        history(
          asked(),
          task(userText("Check each page.", "harness"), launch()),
          task(userText("Check them again.", "harness"), launch()),
        ),
      ),
    );
    expect(titles()).toEqual(["Background work: 2 tasks started"]);
  });

  it("keeps the agent's words outside, between two lines", async () => {
    await mount(
      transcript(
        history(asked(), task(report(), step(), says("Half way.")), task(report()), task(report())),
      ),
    );
    expect(titles()).toHaveLength(2);
    expect(lines().some((line) => line.element.textContent!.includes("Half way."))).toBe(false);
    expect(page()).toContain("Half way.");
  });

  it.each([
    ["a failed report", () => task(report("failed")), en.chat.backgroundDone("subagent", "failed")],
    ["a stopped run", () => task(report(), step(), abortEvent()), en.chat.workStopped],
  ])("keeps %s outside", async (_, failed, words) => {
    await mount(
      transcript(
        history(asked(), task(report()), task(report()), failed(), task(report()), task(report())),
      ),
    );
    expect(titles()).toHaveLength(2);
    expect(page()).toContain(words);
  });

  it("brings a step out while it waits for approval, and takes it back after", async () => {
    const model = createStreamModel();
    pushMessages(model, [
      meta(),
      ...asked(),
      ...task(report()),
      ...task(report()),
      taskBegin(),
      report(),
      requestBegin(),
      toolCall({ name: "exec_command", arguments: '{"cmd":"make"}', toolCallId: "ask" }),
      requestEnd("completed"),
    ]);
    const pending: StreamRenderContext["pendingApprovals"] = new Map([
      [
        approvalKey([], "ask"),
        {
          toolCall: toolCall({
            name: "exec_command",
            arguments: '{"cmd":"make"}',
            toolCallId: "ask",
          }),
          origin: [],
        },
      ],
    ]);
    const view = await mount(
      transcript([...model.items], { taskRunning: true, pendingApprovals: pending }),
    );
    expect(titles()).toEqual(["Background work: 3 steps finished"]);
    expect(page()).toContain(en.chat.approve);
    expect(lines()[0]!.element.textContent).not.toContain(en.chat.approve);

    pushMessages(model, [
      toolCallOutput({ output: "ok", toolCallId: "ask", status: "completed" }),
      taskEnd(),
    ]);
    await view.rerender(transcript([...model.items]));
    expect(titles()).toEqual(["Background work: 4 steps finished"]);
    expect(page()).not.toContain(en.chat.approve);
  });

  it("never folds what the reader started, with what the harness added to his message", async () => {
    await mount(
      transcript(
        history(
          task(userText("Check"), userText("Keep it short.", "harness"), step(), says("All good.")),
        ),
      ),
    );
    expect(titles()).toEqual([]);
    expect(page()).toContain(en.chat.harnessInjected);
    expect(page().split(en.chat.workDone)).toHaveLength(2);
  });

  it("never folds a round of a goal, which is work the reader asked for", async () => {
    const goal = { objective: "Speed up the shop", status: "active", budget: -1 };
    const file = "/data/scratchpad/s1/GOAL.json";
    await mount(
      transcript(
        history(
          asked(),
          task(userText(roundMessage(goal, file), "harness"), step()),
          task(userText(roundMessage(goal, file), "harness"), step(), step()),
          task(userText(wrapUpMessage(goal, file), "harness"), step(), says("Two pages left.")),
        ),
      ),
    );
    expect(titles()).toEqual([]);
    expect(page().split(en.chat.workDone)).toHaveLength(5);
  });

  it("counts up in one line and leaves it open as rows join it at either end", async () => {
    const model = createStreamModel();
    pushMessages(model, [meta(), ...asked(), ...task(report()), ...task(report())]);
    const view = await mount(transcript([...model.items]));
    const line = lines()[0]!;
    await click(line.head);
    pushMessages(model, [taskBegin(), report(), ...step()]);
    await view.rerender(transcript([...model.items], { taskRunning: true }));
    expect(lines()[0]!.element).toBe(line.element);
    expect(titles()).toEqual(["Background work: 4 steps finished"]);
    expect(lines()[0]!.open).toBe(true);

    const older = history(asked(), task(report()), task(report())).map((item) => ({
      ...item,
      id: item.id - 1000,
    }));
    const rest = model.items.slice(
      model.items.findIndex((item) => item.kind === "user_text" && item.sender),
    );
    await view.rerender(transcript([...older, ...rest], { taskRunning: true }));
    expect(lines()).toHaveLength(1);
    expect(lines()[0]!.element).toBe(line.element);
    expect(titles()).toEqual(["Background work: 6 steps finished"]);
    expect(lines()[0]!.open).toBe(true);
  });

  it("starts open when the reader had its first row open", async () => {
    const model = createStreamModel();
    pushMessages(model, [meta(), ...asked(), ...task(report())]);
    const view = await mount(transcript([...model.items]));
    const row = Array.from(document.querySelectorAll<HTMLElement>("[aria-expanded]")).find((head) =>
      head.textContent!.includes(REPORT),
    )!;
    await click(row);
    expect(page()).toContain("Notes.");
    pushMessages(model, task(report()));
    await view.rerender(transcript([...model.items]));
    expect(lines()[0]!.open).toBe(true);
    expect(page()).toContain("Notes.");
  });

  it("leaves a jump target for each message folded into it", async () => {
    const items = history(asked(), task(report()), task(report()));
    await mount(transcript(items));
    const targets = Array.from(document.querySelectorAll("[data-outline-anchor]")).map((element) =>
      Number(element.getAttribute("data-outline-anchor")),
    );
    expect(targets).toEqual(
      items.filter((item) => item.kind === "user_text").map((item) => item.id),
    );
  });
});
