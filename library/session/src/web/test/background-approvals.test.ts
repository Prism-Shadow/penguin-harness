// @vitest-environment jsdom
/**
 * Where a call that waits for the person can be answered, when a hook's background agent made it:
 * - Given such an agent, the conversation itself shows the whole call with both answers, and the
 *   answer goes to that agent.
 * - Given a subagent of the conversation, or the conversation's own call, it does not show there:
 *   the subagents panel and the transcript have it.
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { toolCall } from "@prismshadow/amsp";
import {
  LocaleProvider,
  ThemeProvider,
  approvalKey,
  type ChatItem,
} from "@prismshadow/penguin-web/internal";
import { backgroundApprovals } from "@prismshadow/penguin-library-session/web/chat/background-approvals";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
});

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const waits = (toolCallId: string, origin?: string[]) => ({
  toolCall: toolCall({
    name: "write_file",
    arguments: JSON.stringify({ file_path: "/agent/hooks/dates/say.mjs", content: "// dates" }),
    toolCallId,
  }),
  ...(origin ? { origin } : {}),
});

const said: ChatItem[] = [
  { kind: "assistant_text", id: 1, text: "Done.", streaming: false } as ChatItem,
];

describe("a call that waits in the background", () => {
  const look = waits("look", ["session-of-the-look"]);
  const all = [waits("own"), waits("child", ["sub"]), waits("deep", ["sub", "deeper"]), look];
  const found = backgroundApprovals(all, [{ sessionId: "sub" }]);

  it("is the conversation's to show only when none of its subagents made it", () => {
    expect(found).toEqual([look]);
  });

  it("stands in the conversation whole, and the answer goes to the agent that asked", async () => {
    const onApprove = vi.fn(async () => {});
    const ctx = {
      pendingApprovals: new Map(
        all.map((a) => [approvalKey(a.origin, a.toolCall.payload.tool_call_id), a]),
      ),
      backgroundApprovals: found,
      onApprove,
      origin: [],
      taskRunning: false,
    };
    const stream = createElement(MessageStream, { items: said, version: 1, ctx });
    const { container } = await mount(
      createElement(
        LocaleProvider,
        null,
        createElement(ThemeProvider, null, createElement(MemoryRouter, null, stream)),
      ),
    );
    expect(container.textContent).toContain("/agent/hooks/dates/say.mjs");
    expect(container.textContent).toContain("// dates");
    const answers = [...container.querySelectorAll("button")];
    expect(answers.filter((b) => b.textContent === "Deny")).toHaveLength(1);
    await click(answers.find((b) => b.textContent === "Allow")!);
    expect(onApprove).toHaveBeenCalledWith("look", "allow", ["session-of-the-look"]);
  });
});
