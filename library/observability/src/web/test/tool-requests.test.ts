/**
 * The Cost Center's "Tool requests" section.
 *
 * Given the range's tool requests by purpose:
 * - When the section renders, it opens with the range's tool requests in all — their count and
 *   their cost — before the rows, and an unpriced row marks the overview's cost too.
 * - When a purpose is one the app knows (the multimodal-tools operations), its row names it in the
 *   viewer's language instead of the raw operation id, and the raw purpose stays in the tooltip.
 * - When a purpose is unknown, the row falls back to its operation id.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { UsageToolRow } from "@prismshadow/penguin-server/api";
import {
  ToolRequests,
  toolPurposeLabel,
  toolTotals,
} from "@prismshadow/penguin-library-observability/web/usage/tool-requests";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";

afterEach(() => setActiveStrings(zh));

const S2T = "@penguinharness/multimodal-tools:s2t";
const T2I = "@penguinharness/multimodal-tools:t2i";

const row = (purpose: string, requests: number, cost: number | null, hasUncosted = false) =>
  ({ purpose, requests, cost, hasUncosted }) satisfies UsageToolRow;

const render = (tools: UsageToolRow[], currency: "USD" | "CNY" = "USD") =>
  renderToStaticMarkup(createElement(ToolRequests, { tools, currency }));

/** The visible text of the markup, tags dropped, runs of whitespace collapsed. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/\s+/g, " ")
    .trim();

describe("the tool requests overview", () => {
  it("adds up the range's tool requests and their cost ahead of the per-purpose rows", () => {
    const tools = [row(T2I, 3, 0.12), row(S2T, 2, 0.0004)];
    const totals = toolTotals(tools);
    expect(totals.requests).toBe(5);
    expect(totals.cost).toBeCloseTo(0.1204, 10);
    expect(totals.hasUncosted).toBe(false);

    // The overview's two figures come before the table's header row.
    const shown = text(render(tools));
    const overview = shown.slice(0, shown.indexOf(zh.usage.toolColumn)).trim();
    expect(overview).toBe(`${zh.usage.requests} 5 ${zh.common.cost} $0.120`);
  });

  it("keeps the cost of the priced rows when some ran unpriced, and marks the overview", () => {
    const tools = [row(T2I, 1, 0.05), row(S2T, 4, null, true)];
    expect(toolTotals(tools)).toEqual({ requests: 5, cost: 0.05, hasUncosted: true });
    const html = render(tools);
    // One asterisk on the unpriced row, one on the overview's cost.
    expect(html.match(/<sup[^>]*>\*<\/sup>/g)).toHaveLength(2);
  });

  it("shows a dash, not a zero, when none of the tool requests is priced", () => {
    expect(toolTotals([row(S2T, 2, null, true)]).cost).toBeNull();
    expect(text(render([row(S2T, 2, null, true)]))).toContain("—");
  });

  it("reads a sub-tenth-of-a-cent total in the chosen currency without false precision", () => {
    expect(text(render([row(S2T, 2, 0.0000973)], "CNY"))).toContain("<¥0.001");
  });
});

describe("a tool request's name", () => {
  it("names a known operation in the viewer's language rather than by its id", () => {
    const zhName = toolPurposeLabel(S2T).operation;
    setActiveStrings(en);
    const enName = toolPurposeLabel(S2T).operation;
    expect(zhName).not.toBe("s2t");
    expect(enName).not.toBe("s2t");
    expect(zhName).not.toBe(enName);
    expect(toolPurposeLabel(S2T).source).toBe("multimodal-tools");
  });

  it("keeps the raw purpose in the row's tooltip for debugging", () => {
    expect(render([row(S2T, 1, 0.01)])).toContain(`data-tooltip="${S2T}"`);
  });

  it("falls back to the operation id for a purpose the app does not know", () => {
    expect(toolPurposeLabel("@acme/tools:summarize")).toEqual({
      operation: "summarize",
      source: "tools",
    });
    expect(toolPurposeLabel("bare")).toEqual({ operation: "bare", source: "" });
  });
});
