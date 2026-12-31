/**
 * What a compaction row shows (lib/amsp/compaction-summary.ts, and the row's title in
 * features/chat/compaction-banner.tsx). The section timings are stream-model.test.ts's.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CompactionBanner } from "@prismshadow/penguin-library-session/web/chat/compaction-banner";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import {
  setActiveStrings,
  zh,
  en,
  compactionResultVisible,
  compactionSummaryText,
  type CompactionItem,
} from "@prismshadow/penguin-web/internal";

/** A string as React writes it into an attribute value in static markup. */
const attribute = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");

/** An attribute value from static markup, read back as the text it holds. */
const unattribute = (value: string): string =>
  value
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");

describe("compactionSummaryText", () => {
  it("strips the summary tags so the body reads as prose", () => {
    expect(compactionSummaryText({ summaryText: "[summary]the plan[/summary]" })).toBe("the plan");
  });
});

describe("compactionResultVisible (the result section waits for the thinking to finish)", () => {
  it("is shown on a completed row, and never on one that failed with its drafts discarded", () => {
    expect(compactionResultVisible({ running: false, status: "completed" })).toBe(true);
    expect(compactionResultVisible({ running: false, status: "fatal" })).toBe(false);
    expect(compactionResultVisible({ running: false, status: "aborted" })).toBe(false);
  });
});

describe.each([
  ["zh", zh],
  ["en", en],
] as const)("a compaction row's title (%s)", (_locale, dict) => {
  beforeEach(() => setActiveStrings(dict));
  afterEach(() => setActiveStrings(zh));

  /** The main Session's render context, with nothing pending. */
  const ctx: StreamRenderContext = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: false,
  };

  /** A settled summarize row as the reducer leaves it. */
  const settled = (fields: Partial<CompactionItem>) =>
    renderToStaticMarkup(
      createElement(CompactionBanner, {
        item: {
          kind: "compaction",
          id: 1,
          reason: "context",
          mode: "summarize",
          running: false,
          ...fields,
        },
        ctx,
      }),
    );

  /**
   * The degraded mark's accessible name, one entry per line, (its tooltip, drawn on hover, says the
   * same); null when the row carries no such mark.
   */
  const markLines = (html: string): string[] | null => {
    const found = /role="img" aria-label="([^"]*)"/.exec(html);
    if (found === null) return null;
    return unattribute(found[1]!).split("\n");
  };
  /** How many times a text appears in the markup. */
  const count = (html: string, text: string): number => html.split(attribute(text)).length - 1;

  it("a completion without a full summary names the cause first on its mark, then what was done; short of room it also says what to correct", () => {
    const refusal = "400 prompt is too long: 140000 tokens > 131072 maximum";
    const truncated = "the response stopped at the output limit (finish_reason: length)";
    const unusable = "the response contained no usable summary";
    const keyRefused = "401 invalid x-api-key";
    const odd = "something nobody has words for";
    const rows = {
      refused: settled({ status: "completed", errorCode: "rejected", errorMessage: refusal }),
      truncated: settled({
        status: "completed",
        errorCode: "output_truncated",
        errorMessage: truncated,
      }),
      unusable: settled({ status: "completed", errorCode: "malformed", errorMessage: unusable }),
      keyRefused: settled({ status: "completed", errorCode: "auth", errorMessage: keyRefused }),
      odd: settled({ status: "completed", errorCode: "brand_new_code", errorMessage: odd }),
    };
    const lines = Object.fromEntries(
      Object.entries(rows).map(([name, html]) => [name, markLines(html)!]),
    ) as Record<keyof typeof rows, string[]>;
    const said = {
      refused: refusal,
      truncated,
      unusable,
      keyRefused,
      odd,
    } as const;
    for (const name of Object.keys(rows) as (keyof typeof rows)[]) {
      const html = rows[name];
      // Still a completion, titled as one.
      expect(html).toContain(dict.chat.compactionDone("summarize"));
      // The error's own words lead, on the first line, and nowhere else: not in a reason line
      // under the title, and not again further down the mark.
      expect(lines[name][0]!.endsWith(said[name])).toBe(true);
      expect(lines[name].slice(1).some((line) => line.includes(said[name]))).toBe(false);
      expect(count(html, said[name])).toBe(1);
      // Then what was done, the same whatever the cause.
      expect(lines[name][1]).toBe(lines.unusable[1]);
    }
    // The cause in words comes before them, with the HTTP status their words name.
    expect(lines.refused[0]!.length).toBeGreaterThan(refusal.length);
    expect(lines.refused[0]).toContain("HTTP 400");
    expect(lines.keyRefused[0]).toContain("HTTP 401");
    expect(lines.truncated[0]!.length).toBeGreaterThan(truncated.length);
    expect(lines.unusable[0]!.length).toBeGreaterThan(unusable.length);
    // A code with no words for it shows the error's words alone.
    expect(lines.odd[0]).toBe(odd);
    // Short of room — a refusal, or a summary cut off at the output limit — a third line says
    // what to correct; no other cause has one.
    expect(lines.refused).toHaveLength(3);
    expect(lines.truncated).toHaveLength(3);
    expect(lines.truncated[2]).toBe(lines.refused[2]);
    for (const name of ["unusable", "keyRefused", "odd"] as const) {
      expect(lines[name]).toHaveLength(2);
    }
    // A full summary's mark stays the plain settled glyph, with nothing to name.
    expect(markLines(settled({ status: "completed", summaryText: "[summary]x" }))).toBeNull();
  });

  it("keeps a failed row for a compaction whose next context could not be opened, and an old Trace's abandoned ones read as before", () => {
    const fatal = settled({ status: "fatal", errorMessage: "no client" });
    expect(fatal).toContain(dict.chat.compactionTitle("summarize"));
    expect(fatal).not.toContain(dict.chat.compactionDone("summarize"));
    expect(fatal).toContain(dict.chat.compactionFailed("fatal", "no client"));
    for (const legacy of ["retryable", "failed"] as const) {
      // `failed` is an old Trace's spelling, outside today's StopReason.
      const html = settled({
        status: legacy as CompactionItem["status"],
        errorMessage: "no client",
      });
      expect(html).toContain(dict.chat.compactionFailed(legacy, "no client"));
      expect(html).not.toContain(dict.chat.compactionFailed("fatal", "no client"));
    }
  });
});
