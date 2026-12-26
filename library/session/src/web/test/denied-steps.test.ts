// @vitest-environment jsdom
/**
 * A tool call that was refused or failed, in the transcript (work-group.tsx, step-group.tsx,
 * tool-call-card.tsx), from the records of the stream:
 *
 * - Given the only call of a run was refused, the folded group says "Denied" and never "Done":
 *   by you when the answer was given here, by a rule for the command policy, and nothing more
 *   than "Denied" for a record that does not say who (a reload, another window).
 * - Given some calls of a run were refused, the folded group counts them beside its steps.
 * - It says so both while the Task goes on and once it is over.
 * - Given two calls refused by different deciders, the group names neither.
 * - Given the only call of a run failed, which is how one out of time is recorded, the folded
 *   group says "Failed" and never "Done"; beside calls that did their work, or refused ones, it is
 *   counted like them.
 * - Given a command ended with a code of its own, or a signal, its row says which, and the folded
 *   group says it beside its steps, or how many such commands it holds. It still says "Done", but
 *   neither the row nor a group of such commands alone has a tick.
 * - A refused call's row says the same in words once the group is open, with no time: it never ran.
 * - A row tells a screen reader its state once, in the app's language, never in the record's word.
 * - An approved call says who approved it only when that is known, and a call cut short while it
 *   ran is no refusal.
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
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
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
const meta = () => document.querySelector('[data-slot="tool-meta"]')?.textContent;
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
  it.each([
    ["by you, when it was answered here", { decision: "deny", here: true }, "deniedByYou"],
    ["and no more, when the record does not say who", { decision: "deny" }, "denied"],
    ["by a rule, for the command policy", { decision: "forbidden" }, "deniedByRule"],
  ] as const)("reads as denied %s, folded and open", async (_, call, word) => {
    await show([call]);
    expect(head().getAttribute("aria-expanded")).toBe("false");
    expect(title()).toBe(S.chat[word]);
    expect(beside()).toBeUndefined();
    await click(head());
    const row = document.querySelector('[data-slot="rows"] [data-slot="tool"]')!;
    expect(row.getAttribute("data-state")).toBe("output-denied");
    expect(row.querySelector('[data-slot="tool-meta"]')!.textContent).toBe(S.chat[word]);
    expect(head().querySelector("[data-step-elapsed]")).toBeNull();
  });

  it("reads as denied while the Task goes on to another run", async () => {
    await show([{ decision: "deny" }], false);
    expect(title()).toBe(S.chat.denied);
  });

  it("is counted beside the steps of a run that did something", async () => {
    await show([{ decision: "allow" }, { decision: "deny" }, { decision: "deny", here: true }]);
    expect(title()).toBe(S.chat.workDone);
    expect(beside()).toBe(S.chat.workGroupUndone(0, 2));
  });

  it("names nobody for a run whose calls were refused by different deciders", async () => {
    await show([{ decision: "forbidden" }, { decision: "deny", here: true }]);
    expect(title()).toBe(S.chat.denied);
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

  it("does not hide a refusal beside it", async () => {
    await show([{ decision: "allow", status: "fatal" }, { decision: "deny" }]);
    expect(title()).toBe(S.chat.workStepsFailed);
    expect(beside()).toBe(S.chat.workGroupUndone(1, 1));
  });
});

describe("a command that ended with a code of its own", () => {
  it.each([
    ["no\n[exit code: 3]", S.chat.exitCode("3")],
    ["[terminated by signal SIGKILL]", "SIGKILL"],
  ])("says so on its row, and is no failed step", async (output, words) => {
    await show([{ decision: "allow", output }]);
    expect(title()).toBe(S.chat.workDone);
    expect(beside()).toBe(S.chat.workGroupUndone(0, 0, [words]));
    expect(head().querySelector(".lucide-circle-check")).toBeNull();
    await click(head());
    expect(meta()).toContain(words);
    expect(document.querySelector("[data-slot=tool]")!.getAttribute("data-state")).toBe(
      "output-exited",
    );
  });

  it("is counted when there are several, beside what failed", async () => {
    const no: Call = { decision: "allow", output: "[exit code: 1]" };
    await show([no, { decision: "allow", status: "fatal" }, { decision: "allow" }, no]);
    expect(title()).toBe(S.chat.workDone);
    expect(beside()).toBe(S.chat.workGroupUndone(1, 0, ["", ""]));
    expect(beside()).toContain("2");
  });

  it("says nothing of a code its text only mentions", async () => {
    await show([{ decision: "allow", output: "it says [exit code: 3] in its text" }]);
    expect(beside()).toBeUndefined();
    await click(head());
    expect(meta() ?? "").not.toContain(S.chat.exitCode("3"));
  });
});

describe("a step that was not refused", () => {
  it.each(["fatal", "aborted"] as const)(
    "names its state once when it ended %s",
    async (status) => {
      await show([{ decision: "allow", status }]);
      await click(head());
      const row = document.querySelector('[data-slot="rows"] [data-slot="tool"]')!;
      expect(row.textContent).not.toContain(status);
      expect(row.querySelectorAll('[data-slot="tool-header"] .sr-only').length).toBe(1);
    },
  );

  it.each([
    [{ decision: "allow" }, "approved"],
    [{ decision: "allow", here: true }, "approvedByYou"],
  ] as const)("says who approved it only when that is known", async (call, word) => {
    await show([call]);
    expect(title()).toBe(S.chat.workDone);
    await click(head());
    const row = document.querySelector('[data-slot="rows"] [data-slot="tool"]')!;
    expect([...row.querySelectorAll(".sr-only")].map((words) => words.textContent)).toContain(
      S.chat[word],
    );
  });

  it("is not called denied when it was cut short while it ran", async () => {
    await show([{ decision: "allow", status: "aborted" }]);
    expect(title()).toBe(S.chat.workDone);
    expect(beside()).toBeUndefined();
  });
});
