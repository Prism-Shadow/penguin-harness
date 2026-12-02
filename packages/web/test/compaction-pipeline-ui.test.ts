/**
 * Web stream-model and CompactionBanner folding tests for configurable compaction pipelines.
 *
 * - Given a completed zero-LLM or `restore_state` compaction followed by its shard-head
 *   `[context_summary]` record (`sender: "harness"`):
 *   When `StreamAccumulator` processes the stream and `CompactionBanner` renders the item,
 *   Then `[context_summary]` folds into `CompactionItem.openingDetail` with zero chat bubbles,
 *   `compactionResultVisible` is true, and no warning/error mark is rendered.
 * - Given a shard-head `[context_summary]` carrying a recovery-degradation notice
 *   (`[1 retained shard segment(s) unavailable during recovery]` or
 *   `[closure checkpoint unavailable during import]`):
 *   When `StreamAccumulator` processes the stream,
 *   Then the item surfaces `errorCode: "unknown"` with the degradation notice rather than
 *   masquerading as a healthy opening.
 * - Given `context_exceeds_target` on model switch refusal:
 *   Then both `en` and `zh` dictionaries provide localized user-facing copy.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compactionBegin, compactionEnd, userText } from "@prismshadow/amsp/records";
import { CompactionBanner } from "@prismshadow/penguin-library-session/web/chat/compaction-banner";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import {
  compactionDegraded,
  compactionResultVisible,
  compactionSummaryText,
} from "../src/lib/amsp/compaction-summary";
import { createStreamModel, pushMessages } from "../src/lib/amsp/stream-model";
import type { CompactionItem } from "../src/lib/amsp/stream-model";

const renderCtx: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: false,
};

describe("Web compaction banner folding for zero-LLM, restore_state, and degraded recovery", () => {
  beforeEach(() => setActiveStrings(en));
  afterEach(() => setActiveStrings(zh));

  it("folds healthy zero-LLM + restore_state [context_summary] into openingDetail with zero chat bubbles and zero warning mark", () => {
    const model = createStreamModel();
    pushMessages(model, [
      compactionBegin({ reason: "context", mode: "summarize", context: 12_000, turns: 4 }),
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      userText(
        [
          "[context_summary]",
          "The newest 2 turns remain directly in your active context window.",
          "",
          "Earlier turns were compacted by the configured zero-LLM pipeline.",
          "",
          "## Restored workspace files",
          "### src/index.ts",
          "export const ready = true;",
          "",
          "Retained context slice: sess_1_001.jsonl#turns=2-3/4",
          "Trace file of the compacted context (JSONL, one record per line): /tmp/sess_1_001.jsonl",
          "[/context_summary]",
        ].join("\n"),
        "harness",
      ),
    ]);

    const items = model.items;
    // Zero user chat bubbles emitted for the harness opening!
    expect(items).toHaveLength(1);
    const comp = items[0] as CompactionItem;
    expect(comp.kind).toBe("compaction");
    expect(compactionDegraded(comp)).toBe(false);
    expect(comp.openingDetail?.text).toContain("Restored workspace files");
    expect(compactionResultVisible(comp)).toBe(true);
    const renderedSummary = compactionSummaryText(comp);
    expect(renderedSummary).toContain("export const ready = true;");
    expect(renderedSummary).not.toContain("Retained context slice:");

    const html = renderToStaticMarkup(
      createElement(CompactionBanner, { item: comp, ctx: renderCtx }),
    );
    expect(html).toContain("Compacted");
    expect(html).toContain('data-state="done"');
    // No warning/degraded role="img" status mark on healthy zero-LLM opening!
    expect(html).not.toContain('role="img"');
  });

  it("marks [context_summary] degraded when retained shard segments were unavailable during recovery", () => {
    const model = createStreamModel();
    pushMessages(model, [
      compactionBegin({ reason: "context", mode: "summarize", context: 12_000, turns: 4 }),
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      userText(
        [
          "[context_summary]",
          "[1 retained shard segment(s) unavailable during recovery]",
          "",
          "Earlier summary text.",
          "[/context_summary]",
        ].join("\n"),
        "harness",
      ),
    ]);

    const items = model.items;
    expect(items).toHaveLength(1);
    const comp = items[0] as CompactionItem;
    expect(compactionDegraded(comp)).toBe(true);
    expect(comp.handover?.text).toContain("retained shard segment(s) unavailable during recovery");
    expect(compactionResultVisible(comp)).toBe(false);
  });

  it("provides bilingual en/zh localization for context_exceeds_target", () => {
    expect(en.errors.byCode.context_exceeds_target).toBeTruthy();
    expect(zh.errors.byCode.context_exceeds_target).toBeTruthy();
  });
});
