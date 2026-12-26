// @vitest-environment jsdom
/**
 * A running reply, record by record, in two transcripts of the same conversation. One is drawn as
 * the page draws it, its rows left alone where nothing changed; the other draws every row each
 * time. After every record both say the same: no last word, output, state or footer is missing.
 *
 * - A long reply with thinking, steps, an approval, output that streams, and the reply's end.
 * - A reply stopped in the middle of its text and of a step, then the next message.
 * - A request that is sent again, a message steered into the run, servers being connected, a
 *   compaction, and a step whose child answers later.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement as h, useState } from "react";
import { MemoryRouter } from "react-router";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  compactionBegin,
  compactionEnd,
  mcpConnectBegin,
  mcpConnectEnd,
  partialText,
  partialThinking,
  partialToolCall,
  partialToolCallOutput,
  requestBegin,
  requestEnd,
  thinkingMessage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
  type AmspRecord,
} from "@prismshadow/amsp";
import { userSteeringText } from "@prismshadow/amsp/markers";
import {
  MessageItems,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { createStreamModel, notifyTaskIdle, pushMessage } from "../src/lib/amsp/stream-model";
import { LocaleProvider } from "../src/state/locale";
import { ThemeProvider } from "../src/state/theme";
import { mount, unmountAll } from "./helpers/dom";
import { memoryStorage, stubLocalStorage } from "./helpers/storage";

beforeEach(() => {
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

type Step = AmspRecord | "idle";

/** Plays the records into both transcripts; gives the text of the one the page draws. */
async function play(steps: readonly Step[]): Promise<string> {
  const model = createStreamModel();
  let ctx: StreamRenderContext = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: true,
  };
  const draws: (() => void)[] = [];
  const Rows = ({ all }: { all: boolean }) => {
    const [, set] = useState(0);
    draws[all ? 1 : 0] = () => set((n) => n + 1);
    return h(MessageItems, { items: [...model.items], ctx: all ? { ...ctx } : ctx });
  };
  const { container } = await mount(
    h(
      MemoryRouter,
      null,
      h(
        LocaleProvider,
        null,
        h(
          ThemeProvider,
          null,
          h("section", null, h(Rows, { all: false })),
          h("section", null, h(Rows, { all: true })),
        ),
      ),
    ),
  );
  const [page, whole] = [...container.querySelectorAll("section")] as [HTMLElement, HTMLElement];
  // What a row looks like without the ids that no two elements share.
  const drawn = (el: HTMLElement) =>
    el.innerHTML.replace(/ (id|for|aria-[a-z]+by|aria-controls)="[^"]*"/g, "");
  let at = Date.now() - 60_000;
  for (const [i, step] of steps.entries()) {
    if (step === "idle") {
      notifyTaskIdle(model);
      ctx = { ...ctx, taskRunning: false };
    } else {
      if (!ctx.taskRunning) ctx = { ...ctx, taskRunning: true };
      pushMessage(model, { ...step, timestamp: new Date((at += 700)).toISOString() });
    }
    await act(async () => draws.forEach((draw) => draw()));
    const name = step === "idle" ? "idle" : (step.payload as { type: string }).type;
    await vi.waitFor(() => expect(drawn(page), `after ${i}, ${name}`).toBe(drawn(whole)), 5000);
  }
  return page.textContent ?? "";
}

const words = (text: string) => partialText("delta", text);
const step = (id: string, output: string, status: "completed" | "fatal" = "completed"): Step[] => [
  partialToolCall({ eventType: "start", name: "exec_command", toolCallId: id }),
  partialToolCall({ eventType: "delta", name: "", arguments: '{"cmd":"ls"}', toolCallId: id }),
  partialToolCall({ eventType: "stop", name: "", toolCallId: id }),
  toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: id }),
  approvalDecision("allow", id),
  partialToolCallOutput({ eventType: "start", toolCallId: id }),
  partialToolCallOutput({ eventType: "delta", output, toolCallId: id }),
  partialToolCallOutput({ eventType: "stop", toolCallId: id }),
  toolCallOutput({ output, toolCallId: id, status }),
];

it("a long reply with steps is drawn whole to its last word", async () => {
  const text = await play([
    userText("go"),
    requestBegin(),
    partialThinking("start"),
    partialThinking("delta", "weighing"),
    partialThinking("stop"),
    thinkingMessage("weighing it"),
    partialText("start"),
    words("First I look"),
    partialText("stop"),
    assistantText("First I look around."),
    ...step("a", "a.txt"),
    ...step("b", "no such file", "fatal"),
    requestEnd("completed"),
    requestBegin(),
    partialText("start"),
    words("There are"),
    words(" two files."),
    partialText("stop"),
    assistantText("There are two files. And these are the last words."),
    requestEnd("completed"),
    "idle",
  ]);
  expect(text).toContain("And these are the last words.");
});

it("a reply that is stopped keeps what it said, and the next one follows", async () => {
  const text = await play([
    userText("go"),
    requestBegin(),
    partialText("start"),
    words("Half of a"),
    partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "a" }),
    partialToolCall({ eventType: "delta", name: "", arguments: '{"cmd":"l', toolCallId: "a" }),
    abortEvent("user_abort"),
    "idle",
    userText("go on, differently"),
    requestBegin(),
    partialText("start"),
    words("Then"),
    assistantText("Then this way."),
    requestEnd("completed"),
    "idle",
  ]);
  expect(text).toContain("Half of a");
  expect(text).toContain("Then this way.");
});

it("what else happens in a run shows its end too", async () => {
  await play([
    userText("go"),
    mcpConnectBegin(["files"]),
    mcpConnectEnd({
      status: "completed",
      results: [
        { server: "files", transport: "stdio", status: "completed", tools: 3, duration_ms: 700 },
      ],
    }),
    requestBegin(),
    requestEnd("retryable", { attempt: 1, retryInMs: 1000 }),
    requestBegin(),
    assistantText("Here again."),
    toolCall({ name: "run_subagent", arguments: '{"prompt":"look"}', toolCallId: "s" }),
    approvalDecision("allow", "s"),
    withOrigin(userText("look"), "child"),
    withOrigin(assistantText("I looked."), "child"),
    toolCallOutput({ output: "I looked.", toolCallId: "s", status: "completed" }),
    withOrigin(assistantText("And once more."), "child"),
    requestEnd("completed"),
    userText(userSteeringText("look at this too")),
    compactionBegin({ reason: "threshold", mode: "summary", context: 100, turns: 2 } as never),
    partialText("start"),
    words("So far"),
    compactionEnd({ reason: "threshold", mode: "summary", status: "completed" } as never),
    requestBegin(),
    assistantText("Done."),
    requestEnd("completed"),
    "idle",
  ]);
});
