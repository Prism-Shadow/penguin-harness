/**
 * The home page's cases, and the three workbenches whose work is done in the page.
 *
 * - Given either language, when the section is rendered, then there is a tab with a name for every
 *   case, the first is chosen, and its picture says what it shows; no workbench is fetched yet.
 * - Given the rounds of the test report, when its tests are run, then each correction puts right what
 *   it was made for and breaks nothing, and the exports that run at once fail only now and then.
 * - Given the company's files, when one of the offered questions is asked, then the answer comes from
 *   the page that treats it; what the files do not treat gets no answer.
 * - Given the requests, when the Agent has filled in what a message says, then only the one without a
 *   price lacks something, and a large sum goes to finance as well.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteLocaleProvider, SiteThemeProvider } from "@prismshadow/penguin-ui/site";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  amountOf,
  approversOf,
  EMPTY,
  missing,
  nextField,
  REQUESTS,
} from "../src/cases/approval/requests";
import type { Fix } from "../src/cases/orders/orders";
import { ROUNDS, runCell, RUNS, TESTS } from "../src/cases/orders/tests";
import { BASES } from "../src/cases/wiki/docs";
import { Index } from "../src/cases/wiki/search";
import { Cases } from "../src/sections/cases";

const LANGS = ["zh", "en"] as const;
afterEach(() => vi.unstubAllGlobals());

describe.each(LANGS)("the section in %s", (locale) => {
  it("offers five workbenches by name and shows the first one's picture", () => {
    vi.stubGlobal("localStorage", { getItem: () => locale });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    const html = renderToStaticMarkup(
      createElement(SiteLocaleProvider, {
        onLocale: () => {},
        children: createElement(SiteThemeProvider, null, createElement(Cases)),
      }),
    );
    const tabs = html.match(/<button[^>]*role="tab"[^]*?<\/button>/g)!;
    expect(tabs).toHaveLength(5);
    for (const tab of tabs) expect(tab.replace(/<[^>]+>/g, "")).not.toBe("");
    expect(tabs.map((tab) => tab.includes('aria-selected="true"'))).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    const panel = html.slice(html.indexOf('role="tabpanel"'));
    expect(panel).toMatch(/<img[^>]*alt="[^"]{15,}"/);
  });
});

describe.each(LANGS)("the test report in %s", (lang) => {
  const failures = (round: number, fixes: readonly Fix[] = ROUNDS[round]!) =>
    TESTS.map(
      ({ id }) => runCell(id, new Set(fixes), round, lang).filter((outcome) => outcome).length,
    );

  it("has each failure put right by its own correction, and nothing broken by it", () => {
    ROUNDS.forEach((fixes, round) => {
      failures(round).forEach((failed, i) => {
        const { id, fix } = TESTS[i]!;
        expect(failed > 0, `${id} in round ${round + 1}`).toBe(
          fix !== undefined && !fixes.includes(fix),
        );
      });
    });
  });

  it("shows two exports at once as what fails only now and then", () => {
    const together = TESTS.findIndex(({ id }) => id === "together");
    const failed = failures(0)[together]!;
    expect(failed).toBeGreaterThan(0);
    expect(failed).toBeLessThan(RUNS);
  });

  it("fails again when a correction is taken back", () => {
    const last = ROUNDS.length - 1;
    for (const fix of ROUNDS[last]!) {
      const again = failures(
        last,
        ROUNDS[last]!.filter((one) => one !== fix),
      );
      expect(again.map((failed) => failed > 0)).toEqual(TESTS.map((test) => test.fix === fix));
    }
  });
});

describe.each(LANGS)("the company's files in %s", (lang) => {
  const base = BASES[lang];
  const index = new Index(base);

  it("answer each offered question from the page that treats it", () => {
    const pages = base.questions.map((question) => index.answer(question)[0]?.doc.id);
    expect(pages).toEqual(["travel", "leave", "start", "gear"]);
  });

  it("find what is asked for in other words than theirs", () => {
    const asked = lang === "zh" ? "可以在家办公吗" : "Can I work from home?";
    const { doc, part } = index.search(asked)[0]!;
    expect([doc.id, doc.parts[part]!.head]).toEqual([
      "hours",
      lang === "zh" ? "远程办公" : "Remote days",
    ]);
  });

  it("lead every sentence of an answer back to its place", () => {
    for (const hit of index.answer(base.questions[0]!)) {
      const { text, steps = [] } = hit.doc.parts[hit.part]!;
      expect([...text, ...steps][hit.line]).toBe(hit.text);
    }
  });

  it("do not answer what they say nothing of", () => {
    expect(index.answer(lang === "zh" ? "食堂今天吃什么？" : "What is for lunch?")).toEqual([]);
  });
});

describe.each(LANGS)("the purchases in %s", (lang) => {
  const filled = REQUESTS[lang].map((request) => {
    let form = EMPTY;
    for (let field = nextField(form, request); field; field = nextField(form, request))
      form = { ...form, [field]: request.values[field]!.value };
    return form;
  });

  it("are filled in from what the messages say, and nothing is guessed", () => {
    expect(filled.map(missing)).toEqual([[], [], ["amount"], []]);
    for (const { message, values } of REQUESTS[lang])
      for (const { read } of Object.values(values)) expect(message).toContain(read);
  });

  it("go to the manager, and to finance as well when they are large", () => {
    const approvers = filled.map(({ amount }) => approversOf(amountOf(amount), lang));
    expect(approvers).toEqual([["manager"], ["manager", "finance"], [], ["manager"]]);
  });
});
