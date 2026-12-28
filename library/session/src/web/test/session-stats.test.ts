/**
 * The chat details card's statistics (features/chat/session-stats.tsx), which follow the Trace
 * view's overview: each total carries its breakdown behind a "?" right of it. Rendered to static
 * markup and read back (test/helpers/markup.ts); a closed "?" draws only its trigger, so the
 * token breakdown it opens is rendered on its own.
 *
 * - Given a priced session that has run, Total Tokens, Cost and Elapsed each end with a "?" of
 *   their own, and nothing else in the list carries one.
 * - Total Tokens keeps the cache hit rate inline, in parentheses before its "?".
 * - Before a usage fetch has applied, Total Tokens is the bare total: no rate, no "?".
 * - Given a session that has not run (no API or tool time yet), Elapsed is the bare time.
 * - Given subagents that worked while the conversation was idle, what Elapsed opens names that
 *   time and its share; given none, it names the model API and tool time alone.
 * - The token breakdown names cached input, uncached input and output, each with its Tokens and
 *   its share of the total they make up.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_UI_STRINGS } from "@prismshadow/penguin-ui";
import {
  TokenPartsRows,
  type UsageParts,
  createStreamModel,
  S,
} from "@prismshadow/penguin-web/internal";
import {
  SessionElapsed,
  SessionStatsList,
  sessionElapsedSplit,
} from "@prismshadow/penguin-library-session/web/chat/session-stats";
import {
  elementsOf,
  readMarkup,
  seenText,
  type MarkupElement,
} from "@prismshadow/penguin-web/test-helpers/markup";

/** 21.4M Tokens, 97% of the input read from the cache. */
const USAGE: UsageParts = { cacheRead: 20_700_000, cacheWrite: 600_000, output: 100_000 };

/** A settled session: 440m56s elapsed, with the model API and tool time measured inside it. */
function ranSession(api: { llmMs: number; toolMs: number }) {
  const model = createStreamModel();
  model.stats.sessionElapsedMs = 26_456_000;
  model.stats.workSpans = [[1_000_000, 27_456_000]];
  model.stats.sessionLlmMs = api.llmMs;
  model.stats.sessionToolMs = api.toolMs;
  return model;
}

function list(opts: {
  usage: UsageParts | null;
  cost?: boolean;
  elapsed?: { llmMs: number; toolMs: number };
}): MarkupElement[] {
  const source = ranSession(opts.elapsed ?? { llmMs: 9_000_000, toolMs: 14_000_000 });
  const html = renderToStaticMarkup(
    createElement(SessionStatsList, {
      tokens: "21.4M",
      usage: opts.usage,
      cost:
        opts.cost === false
          ? null
          : {
              text: "$3.20",
              uncosted: false,
              parts: { cacheRead: 1.2, cacheWrite: 1.5, output: 0.5 },
            },
      currency: "USD",
      elapsed: createElement(SessionElapsed, { model: source }),
      elapsedSplit: sessionElapsedSplit(source),
    }),
  );
  return elementsOf(readMarkup(html)).filter((e) => e.tag === "li");
}

/** The accessible names of the "?" marks a bullet carries. */
const hintsIn = (li: MarkupElement): string[] =>
  elementsOf(li)
    .filter((e) => e.tag === "button")
    .map((e) => e.attrs["aria-label"] ?? "");

/** The last element in a bullet: the "?", when it has one, closes the line. */
const lastElementOf = (li: MarkupElement): MarkupElement | undefined =>
  li.children.filter((c): c is MarkupElement => typeof c !== "string").at(-1);

describe("the details card's statistics", () => {
  it('ends each total — Total Tokens, Cost, Elapsed — with a "?" of its own', () => {
    const [tokens, cost, elapsed] = list({ usage: USAGE });

    expect(hintsIn(tokens!)).toEqual([DEFAULT_UI_STRINGS.moreInfoAbout(S.chat.statTotalTokens)]);
    expect(hintsIn(cost!)).toEqual([DEFAULT_UI_STRINGS.moreInfoAbout(S.common.cost)]);
    expect(hintsIn(elapsed!)).toEqual([DEFAULT_UI_STRINGS.moreInfoAbout(S.chat.statElapsed)]);
    for (const li of [tokens!, cost!, elapsed!]) expect(lastElementOf(li)?.tag).toBe("button");
  });

  it('keeps the cache hit rate inline in the Total Tokens line, before its "?"', () => {
    const [tokens] = list({ usage: USAGE });

    expect(seenText(tokens!)).toBe(
      `${S.chat.statTotalTokens} 21.4M${S.chat.statParenOpen}${S.chat.statCacheHit("97%")}${S.chat.statParenClose}`,
    );
  });

  it("shows the bare token total before a usage fetch has applied", () => {
    const [tokens] = list({ usage: null });

    expect(seenText(tokens!)).toBe(`${S.chat.statTotalTokens} 21.4M`);
    expect(hintsIn(tokens!)).toEqual([]);
  });

  it("shows the bare elapsed time for a session with no API or tool time yet", () => {
    const [, elapsed] = list({ usage: null, cost: false, elapsed: { llmMs: 0, toolMs: 0 } });

    expect(seenText(elapsed!)).toBe(`${S.chat.statElapsed} 440m56s`);
    expect(hintsIn(elapsed!)).toEqual([]);
  });
});

describe("the elapsed breakdown", () => {
  const cellsOf = (source: ReturnType<typeof ranSession>): string[] =>
    elementsOf(
      readMarkup(renderToStaticMarkup(createElement("div", null, sessionElapsedSplit(source)))),
    )
      .filter((e) => e.tag === "dt" || e.tag === "dd")
      .map(seenText);

  it("names the time only subagents worked, when there was any", () => {
    const source = ranSession({ llmMs: 13_228_000, toolMs: 0 });
    expect(cellsOf(source)).toEqual([
      S.chat.statApiTime,
      "220m28s",
      "(50%)",
      S.chat.statToolTime,
      "0ms",
      "(0%)",
    ]);

    // Idle for 1000 s, then a subagent alone for as long again as the conversation worked.
    source.stats.priorWork.spans = [[28_456_000, 54_912_000]];
    const cells = cellsOf(source);
    expect(cells.slice(-3)).toEqual([S.chat.statSubagentsOnly, "440m56s", "(50%)"]);
    expect(cells[2]).toBe("(25%)");
  });
});

describe("the token breakdown", () => {
  it("names the three parts with each one's Tokens and share of the total", () => {
    const html = renderToStaticMarkup(createElement(TokenPartsRows, { parts: USAGE }));
    const cells = elementsOf(readMarkup(html))
      .filter((e) => e.tag === "dt" || e.tag === "dd")
      .map(seenText);

    expect(cells).toEqual([
      S.chat.usagePartCacheRead,
      "20.7M",
      "(97%)",
      S.chat.usagePartCacheWrite,
      "600k",
      "(3%)",
      S.chat.usagePartOutput,
      "100k",
      "(0%)",
    ]);
  });
});
