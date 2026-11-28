// @vitest-environment jsdom
/**
 * The rows of a compaction row's body (features/chat/compaction-banner.tsx), read off the page
 * the way a reader sees them, from records through the chat's own stream model.
 *
 * - Given a compaction that thought, wrote hand-off files and is writing its summary, each tool
 *   call is a row of its own under the head, between the thinking and the result and at their
 *   level: no row holds another.
 * - Given a call that waits for an approval, its row shows the buttons, with no section to
 *   open first.
 */
import { createElement as h } from "react";
import {
  approvalDecision,
  compactionBegin,
  partialText,
  partialThinking,
  requestBegin,
  requestEnd,
  toolCall,
  toolCallOutput,
} from "@prismshadow/amsp";
import type { AmspRecord, ToolCallPayload } from "@prismshadow/amsp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompactionBanner } from "../src/features/chat/compaction-banner";
import type { StreamRenderContext } from "../src/features/chat/message-stream";
import {
  approvalKey,
  createStreamModel,
  pushMessage,
  type CompactionItem,
} from "../src/lib/amsp/stream-model";
import { S } from "../src/lib/strings";
import { ThemeProvider } from "../src/state/theme";
import { hasButton, mount, unmountAll } from "./helpers/dom";
import { memoryStorage, stubLocalStorage } from "./helpers/storage";

const context: StreamRenderContext = {
  origin: [],
  pendingApprovals: new Map(),
  onApprove: async () => {},
  taskRunning: true,
};

const write = (toolCallId: string, file: string): AmspRecord<ToolCallPayload> =>
  toolCall({
    name: "write_file",
    arguments: JSON.stringify({ file_path: `/s/handoff/${file}`, content: "…" }),
    toolCallId,
  });

/** The compaction row the chat builds from `records`. */
function bannerOf(records: AmspRecord[]): CompactionItem {
  const model = createStreamModel();
  for (const record of records) pushMessage(model, record);
  return model.items[0] as CompactionItem;
}

const banner = (item: CompactionItem, ctx = context) =>
  h(ThemeProvider, null, h(CompactionBanner, { item, ctx }));

/** The rows hanging off the head, in order. */
const rows = () => Array.from(document.querySelectorAll('[data-depth="1"]'));

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(unmountAll);

describe("a compaction row's body", () => {
  it("lists each tool call as a row of its own, between the thinking and the result and at their level", async () => {
    const item = bannerOf([
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
      requestBegin(),
      partialThinking("start"),
      partialThinking("delta", "what the next context needs"),
      partialThinking("stop"),
      write("h1", "plan.md"),
      write("h2", "findings.md"),
      requestEnd("completed"),
      approvalDecision("allow", "h1"),
      toolCallOutput({ output: "Wrote plan.md", toolCallId: "h1", status: "completed" }),
      approvalDecision("allow", "h2"),
      toolCallOutput({ output: "Wrote findings.md", toolCallId: "h2", status: "completed" }),
      requestBegin(),
      partialText("start"),
      partialText("delta", "[summary]see the two hand-off files"),
    ]);

    await mount(banner(item));

    const shown = rows();
    expect(shown).toHaveLength(4);
    expect(shown[0]!.textContent).toContain(S.chat.thinking);
    expect(shown[1]!.textContent).toContain("plan.md");
    expect(shown[2]!.textContent).toContain("findings.md");
    expect(shown[3]!.textContent).toContain(S.chat.compactionResult);
    // Siblings: no row is inside another.
    for (const row of shown) expect(row.parentElement!.closest('[data-depth="1"]')).toBeNull();
  });

  it("shows the buttons of a call that waits for an approval on that call's own row", async () => {
    const call = write("h1", "plan.md");
    const item = bannerOf([
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
      requestBegin(),
      call,
      requestEnd("completed"),
    ]);
    const waiting: StreamRenderContext = {
      ...context,
      pendingApprovals: new Map([[approvalKey([], "h1"), { toolCall: call }]]),
    };

    await mount(banner(item, waiting));

    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.textContent).toContain("plan.md");
    expect(hasButton(S.chat.approve)).toBe(true);
    expect(hasButton(S.chat.deny)).toBe(true);
  });
});
