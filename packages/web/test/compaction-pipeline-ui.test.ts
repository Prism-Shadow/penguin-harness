/**
 * Web stream-model, CompactionBanner folding, and auto-threshold helper tests for PRFC-0046.
 *
 * - Given a completed zero-LLM or `restore_state` compaction followed by its shard-head
 *   `[context_summary]` record (`sender: "harness"`):
 *   When `StreamAccumulator` processes the stream and `CompactionBanner` renders the item,
 *   Then `[context_summary]` folds into `CompactionItem.openingDetail` with zero chat bubbles,
 *   `compactionResultVisible` is true, and no warning/error mark is rendered.
 * - Given `max_context_length: "auto"` on a model with a declared context window:
 *   When `contextFillBasis` and `modelWindowBelowCompactionLimit` evaluate it,
 *   Then the automatic model-aware threshold is used and no small-window warning is raised.
 * - Given `context_exceeds_target` on model switch refusal:
 *   Then both `en` and `zh` dictionaries provide localized user-facing copy.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCarriedUserRequestBlock } from "@prismshadow/amsp/markers";
import { assistantText, compactionBegin, compactionEnd, userText } from "@prismshadow/amsp/records";
import { CompactionBanner } from "@prismshadow/penguin-library-session/web/chat/compaction-banner";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import {
  compactionDegraded,
  compactionResultVisible,
  compactionSummaryText,
} from "../src/lib/amsp/compaction-summary";
import { handoverNoteText } from "../src/lib/amsp/context-opening";
import { createStreamModel, pushMessages } from "../src/lib/amsp/stream-model";
import type { CompactionItem } from "../src/lib/amsp/stream-model";
import {
  configuredCompactionLimit,
  contextFillBasis,
  modelWindowBelowCompactionLimit,
} from "../src/lib/context";

const renderCtx: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: false,
};

describe("Web compaction banner folding and PRFC-0046 auto-threshold helpers", () => {
  beforeEach(() => setActiveStrings(en));
  afterEach(() => setActiveStrings(zh));

  it("folds healthy prune-only + restore_state [context_summary] into openingDetail with zero chat bubbles and zero warning mark", () => {
    const model = createStreamModel();
    pushMessages(model, [
      compactionBegin({ reason: "context", mode: "summarize", context: 12_000, turns: 4 }),
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      userText(
        [
          "[context_summary]",
          "Earlier tool outputs were pruned without running an LLM summary.",
          "",
          "## Restored workspace files",
          "### src/index.ts",
          "export const ready = true;",
          "",
          "Trace file of the compacted context (JSONL, one record per line): /tmp/sess_1_001.jsonl",
          "[/context_summary]",
        ].join("\n"),
        "harness",
      ),
    ]);

    const items = model.items;
    expect(items).toHaveLength(1);
    const comp = items[0] as CompactionItem;
    expect(comp.kind).toBe("compaction");
    expect(compactionDegraded(comp)).toBe(false);
    expect(comp.openingDetail?.text).toContain("Restored workspace files");
    expect(compactionResultVisible(comp)).toBe(true);
    const renderedSummary = compactionSummaryText(comp);
    expect(renderedSummary).toContain("export const ready = true;");
    expect(renderedSummary).not.toContain("Trace file of the compacted context");

    const html = renderToStaticMarkup(
      createElement(CompactionBanner, { item: comp, ctx: renderCtx }),
    );
    expect(html).toContain("Compacted");
    expect(html).toContain('data-state="done"');
    expect(html).not.toContain('role="img"');
  });

  it("shows a hand-over's note without the messages it carries on: the chat has them already", () => {
    const carried = buildCarriedUserRequestBlock([{ text: "never touch billing.ts" }]);
    const note = `[context_summary]\nread the Trace file\n\n${carried}\n[/context_summary]`;
    expect(handoverNoteText(note)).toBe("read the Trace file");
  });

  it.each([
    [en, "anthropic/mini, set to write the summaries, could not write this one (401)."],
    [zh, "设置的摘要模型 anthropic/mini 没能写出摘要（401）"],
  ])("marks a compaction whose summarize_model failed, and says why", (strings, line) => {
    setActiveStrings(strings);
    const model = createStreamModel();
    pushMessages(model, [
      compactionBegin({ reason: "context", mode: "summarize", context: 12_000, turns: 4 }),
      assistantText("[summary]the summary[/summary]"),
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        summarizeModelFailure: { provider: "anthropic", model_id: "mini", error_message: "401" },
      }),
    ]);
    const item = model.items[0] as CompactionItem;
    expect(compactionDegraded(item)).toBe(false);
    const html = renderToStaticMarkup(createElement(CompactionBanner, { item, ctx: renderCtx }));
    expect(html).toContain('role="img"');
    expect(html).toContain(line);
  });

  it("resolves 'auto' compaction limits via model-aware derivation without triggering small-window warnings", () => {
    expect(configuredCompactionLimit("auto")).toBe("auto");
    const autoBasis = contextFillBasis("auto", 200_000);
    expect(autoBasis).toBeGreaterThan(0);
    expect(autoBasis).toBeLessThan(200_000);
    expect(modelWindowBelowCompactionLimit(128_000, "auto")).toBe(false);
    expect(modelWindowBelowCompactionLimit(128_000, 256_000)).toBe(true);
  });

  it("provides bilingual en/zh localization for context_exceeds_target", () => {
    expect(en.errors.byCode.context_exceeds_target).toBeTruthy();
    expect(zh.errors.byCode.context_exceeds_target).toBeTruthy();
  });
});
