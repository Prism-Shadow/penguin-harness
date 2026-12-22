// @vitest-environment jsdom
/**
 * A run with refused tool calls, folded in the transcript (work-group.tsx, step-group.tsx), from
 * the records of the stream:
 *
 * - Given every call of the run was refused, the line says "Denied" and never "Done": manual when
 *   the answer was given here, policy for a command-policy rule, and nothing more than "Denied"
 *   for a record that does not say who (a reload, another window).
 * - It says so both while the Task goes on and once it is over.
 * - Given calls refused in different ways, the line names none of them.
 * - Given only some calls were refused, the run is done and the refused are counted after its steps.
 * - Given every call was refused and the run was then stopped, or still goes on, the line says that,
 *   and counts the refused after its steps.
 * - A call cut short while it ran is no refusal.
 */
import { createElement as h } from "react";
import {
  abortEvent,
  approvalDecision,
  requestEnd,
  textMessage,
  toolCall,
  toolCallOutput,
} from "@prismshadow/amsp";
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
  status?: "completed" | "aborted";
}

/** The steps the stream makes of these calls, as a live run or a reload would, its Task `over`. */
function transcript(calls: Call[], over: boolean | "stopped"): ChatItem[] {
  const model = createStreamModel();
  pushMessage(model, textMessage("user", "go"));
  calls.forEach(({ decision, here, status }, i) => {
    const toolCallId = `c${i}`;
    pushMessage(model, toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId }));
    if (here) model.localDecisions.add(toolCallId);
    pushMessage(model, approvalDecision(decision, toolCallId));
    pushMessage(
      model,
      toolCallOutput({
        output: "out",
        toolCallId,
        status: status ?? (decision === "allow" ? "completed" : "aborted"),
      }),
    );
  });
  if (over) {
    pushMessage(model, over === "stopped" ? abortEvent() : requestEnd("completed"));
    finalizeHistory(model);
  }
  return model.items.filter((item) => item.kind === "tool_call");
}

async function line(
  calls: Call[],
  over: boolean | "stopped" = true,
): Promise<(string | null | undefined)[]> {
  const items = transcript(calls, over);
  await mount(h(ThemeProvider, null, h(SessionWorkGroup, { items, ctx: CTX, isLast: false })));
  const head = document.querySelector("button[data-group-header]")!;
  return ["[data-step-summary]", "[data-step-count]"].map(
    (q) => head.querySelector(q)?.textContent,
  );
}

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

const DENIED = S.chat.decisionDeny;

describe("a folded run with refused calls", () => {
  it.each([
    [{ decision: "deny", here: true }, `${DENIED} · ${S.chat.decisionManual}`],
    [{ decision: "deny" }, DENIED],
    [{ decision: "forbidden" }, `${DENIED} · ${S.chat.decisionPolicy}`],
  ] as const)("says that it was refused, and by whom where that is known", async (call, words) => {
    expect(await line([call])).toEqual([words, S.chat.workGroupSteps(1)]);
  });

  it("says so while the Task goes on to another run", async () => {
    expect((await line([{ decision: "deny" }], false))[0]).toBe(DENIED);
  });

  it("names nobody for calls refused in different ways", async () => {
    const calls: Call[] = [{ decision: "forbidden" }, { decision: "deny", here: true }];
    expect((await line(calls))[0]).toBe(DENIED);
  });

  it("is done when some calls ran, and counts the refused after its steps", async () => {
    const calls: Call[] = [{ decision: "allow" }, { decision: "deny" }, { decision: "forbidden" }];
    expect(await line(calls)).toEqual([S.chat.workDone, S.chat.workGroupSteps(3, 2)]);
  });

  it("still counts them where the title says that the run was stopped", async () => {
    const calls: Call[] = [{ decision: "deny" }];
    expect(await line(calls, "stopped")).toEqual([S.chat.workStopped, S.chat.workGroupSteps(1, 1)]);
  });

  it("does not take a call cut short while it ran for a refusal", async () => {
    const calls: Call[] = [{ decision: "allow", status: "aborted" }];
    expect(await line(calls)).toEqual([S.chat.workDone, S.chat.workGroupSteps(1)]);
  });
});
