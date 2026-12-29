// @vitest-environment jsdom
/**
 * A tool call that was refused or failed, in the transcript (work-group.tsx, step-group.tsx,
 * tool-call-card.tsx), from the records of the stream.
 */
import { createElement as h } from "react";
import { approvalDecision, requestEnd, toolCall, toolCallOutput } from "@prismshadow/amsp";
import type { ApprovalDecision } from "@prismshadow/amsp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  S,
  ThemeProvider,
  createStreamModel,
  finalizeHistory,
  pushMessage,
  type ChatItem,
} from "@prismshadow/penguin-web/internal";
import { SessionWorkGroup } from "@prismshadow/penguin-library-session/web/chat/work-group";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const CTX: StreamRenderContext = {
  origin: [],
  pendingApprovals: new Map(),
  onApprove: async () => {},
  taskRunning: false,
};

interface Call {
  decision: ApprovalDecision;
  /** Answered in this window. */
  here?: boolean;
  /** The output's status; a refusal's is `aborted`. */
  status?: "completed" | "aborted" | "fatal";
  output?: string;
}

/** The items the stream makes of these calls, as a live run or a reload would, its Task `over`. */
function transcript(calls: Call[], over: boolean): ChatItem[] {
  const model = createStreamModel();
  calls.forEach(({ decision, here, status, output }, i) => {
    const toolCallId = `c${i}`;
    pushMessage(model, toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId }));
    if (here) model.localDecisions.add(toolCallId);
    pushMessage(model, approvalDecision(decision, toolCallId));
    pushMessage(
      model,
      toolCallOutput({
        output: output ?? "out",
        toolCallId,
        status: status ?? (decision === "allow" ? "completed" : "aborted"),
      }),
    );
  });
  if (over) {
    pushMessage(model, requestEnd("completed"));
    finalizeHistory(model);
  }
  return model.items;
}

const show = (calls: Call[], over = true) =>
  mount(
    h(
      ThemeProvider,
      null,
      h(SessionWorkGroup, { items: transcript(calls, over), ctx: CTX, isLast: false }),
    ),
  );
const head = () => document.querySelector<HTMLButtonElement>("button[data-group-header]")!;
const title = () => head().querySelector("[data-step-summary]")!.textContent;
const beside = () => head().querySelector("[data-step-undone]")?.textContent;

beforeEach(() => {
  stubLocalStorage(memoryStorage());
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

describe("a refused step", () => {
  it("reads as denied while the Task goes on to another run", async () => {
    await show([{ decision: "deny" }], false);
    expect(title()).toBe(S.chat.denied);
  });

  it("is counted beside the steps of a run that did something", async () => {
    await show([{ decision: "allow" }, { decision: "deny" }, { decision: "deny", here: true }]);
    expect(title()).toBe(S.chat.workDone);
    expect(beside()).toBe(S.chat.workGroupUndone(0, 2));
  });
});

describe("a step that failed", () => {
  it("reads as failed, not as done", async () => {
    await show([{ decision: "allow", status: "fatal" }]);
    expect(title()).toBe(S.chat.workStepsFailed);
    expect(head().closest("[data-state]")?.getAttribute("data-state")).toBe("error");
    expect(beside()).toBeUndefined();
  });

  it("is counted beside the steps of a run that did something, with the refused ones", async () => {
    const failed: Call = { decision: "allow", status: "fatal" };
    await show([{ decision: "allow" }, failed, failed, { decision: "deny" }]);
    expect(title()).toBe(S.chat.workDone);
    expect(beside()).toBe(S.chat.workGroupUndone(2, 1));
  });
});

describe("a step that was not refused", () => {
  it("is not called denied when it was cut short while it ran", async () => {
    await show([{ decision: "allow", status: "aborted" }]);
    expect(title()).toBe(S.chat.workDone);
    expect(beside()).toBeUndefined();
  });
});
