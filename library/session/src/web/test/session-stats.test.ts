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
 * - The token breakdown names cached input, uncached input and output, each with its Tokens and
 *   its share of the total they make up.
 * - In the bar the elapsed time has one width up to ten minutes, and one more for each digit its
 *   minutes gain; in the card it is the bare text.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { kitStrings } from "@prismshadow/penguin-kit";
import {
  TokenPartsRows,
  type UsageParts,
  createTaskStatsTracker,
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
  const stats = createTaskStatsTracker();
  stats.sessionElapsedMs = 26_456_000;
  stats.sessionLlmMs = api.llmMs;
  stats.sessionToolMs = api.toolMs;
  return { stats, taskOpen: false, taskStartLocalMs: 0 };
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
      elapsed: createElement(SessionElapsed, source),
      elapsedSplit: sessionElapsedSplit(source),
    }),
  );
  return elementsOf(readMarkup(html)).filter(
    (e) => e.attrs["data-slot"] === "description-list-item",
  );
}

/** A row's label and its value, as read: the term, then the details. */
const rowText = (row: MarkupElement): string =>
  elementsOf(row)
    .filter((e) => e.tag === "dt" || e.tag === "dd")
    .map(seenText)
    .join(" ");

/** The accessible names of the "?" marks a bullet carries. */
const hintsIn = (li: MarkupElement): string[] =>
  elementsOf(li)
    .filter((e) => e.tag === "button")
    .map((e) => e.attrs["aria-label"] ?? "");

/** The last element in a row's value: the "?", when it has one, closes the line. */
const lastElementOf = (li: MarkupElement): MarkupElement | undefined =>
  elementsOf(li)
    .find((e) => e.tag === "dd")
    ?.children.filter((c): c is MarkupElement => typeof c !== "string")
    .at(-1);

const moreInfo = (subject: string) => kitStrings.en.moreInfoAbout.replace("{subject}", subject);

describe("the details card's statistics", () => {
  it('ends each total — Total Tokens, Cost, Elapsed — with a "?" of its own', () => {
    const [tokens, cost, elapsed] = list({ usage: USAGE });

    expect(hintsIn(tokens!)).toEqual([moreInfo(S.chat.statTotalTokens)]);
    expect(hintsIn(cost!)).toEqual([moreInfo(S.common.cost)]);
    expect(hintsIn(elapsed!)).toEqual([moreInfo(S.chat.statElapsed)]);
    for (const li of [tokens!, cost!, elapsed!]) expect(lastElementOf(li)?.tag).toBe("button");
  });

  it('keeps the cache hit rate inline in the Total Tokens line, before its "?"', () => {
    const [tokens] = list({ usage: USAGE });

    expect(rowText(tokens!)).toBe(
      `${S.chat.statTotalTokens} 21.4M${S.chat.statParenOpen}${S.chat.statCacheHit("97%")}${S.chat.statParenClose}`,
    );
  });

  it("shows the bare token total before a usage fetch has applied", () => {
    const [tokens] = list({ usage: null });

    expect(rowText(tokens!)).toBe(`${S.chat.statTotalTokens} 21.4M`);
    expect(hintsIn(tokens!)).toEqual([]);
  });

  it("shows the bare elapsed time for a session with no API or tool time yet", () => {
    const [, elapsed] = list({ usage: null, cost: false, elapsed: { llmMs: 0, toolMs: 0 } });

    expect(rowText(elapsed!)).toBe(`${S.chat.statElapsed} 440m56s`);
    expect(hintsIn(elapsed!)).toEqual([]);
  });
});

it("keeps the elapsed time's place in the bar while it ticks", () => {
  const width = (minutes: number, seconds: number) => {
    const source = ranSession({ llmMs: 0, toolMs: 0 });
    source.stats.sessionElapsedMs = (minutes * 60 + seconds) * 1000;
    const html = renderToStaticMarkup(createElement(SessionElapsed, { ...source, room: true }));
    return /min-width:([\d.]+)ch/.exec(html)?.[1];
  };
  expect([width(0, 0.4), width(0, 58), width(9, 59)]).toEqual(["5.4", "5.4", "5.4"]);
  expect([width(10, 9), width(99, 59)]).toEqual(["6.4", "6.4"]);
  expect(width(440, 56)).toBe("7.4");
  const inCard = createElement(SessionElapsed, ranSession({ llmMs: 0, toolMs: 0 }));
  expect(renderToStaticMarkup(inCard)).toBe("440m56s");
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
