/**
 * The home page's cases: a row of cards, each with a film of the real app.
 *
 * - Given two cards in view, when neither has played, then the first one plays alone; when it
 *   rests, the next one has its turn; a card out of view never plays.
 * - Given the visitor starts a film, then that one plays, also one that has rested, and also with
 *   reduced motion, where nothing starts by itself; out of view it waits.
 * - Given either language, when the section is rendered, then every case is a card with its words,
 *   a picture that says what it shows, and a button that plays that case; no film is loaded yet.
 *   Without the films it shows their last pictures and no button.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteLocaleProvider, SiteThemeProvider } from "@prismshadow/penguin-ui/site";
import { describe, expect, it, vi } from "vitest";
import { Cases, CASES } from "../src/sections/cases/index";
import { whoseTurn } from "../src/sections/cases/turn";

/** The films there are: all of them, or none in a build that did not fetch them. */
const fetched = vi.hoisted(() => ({ films: true }));
vi.mock("../src/sections/cases/films", () => ({
  takeOf: (name: string) => ({
    name,
    still: `/${name}.webp`,
    end: `/${name}-end.webp`,
    sources: fetched.films ? [{ src: `/${name}.mp4`, type: "video/mp4" }] : [],
  }),
}));

const IDS = ["a", "b", "c"] as const;

describe("whose turn it is", () => {
  it("tells the cards in view one after the other", () => {
    const inView = { a: { inView: true }, b: { inView: true } };
    expect(whoseTurn(IDS, inView, null, true)).toBe("a");
    expect(whoseTurn(IDS, { ...inView, a: { inView: true, rested: true } }, null, true)).toBe("b");
    expect(whoseTurn(IDS, { c: { inView: false } }, null, true)).toBeNull();
  });

  it("follows the visitor, with reduced motion too, while the card is in view", () => {
    const rested = { b: { inView: true, rested: true } };
    expect(whoseTurn(IDS, { a: { inView: true }, ...rested }, "b", true)).toBe("b");
    expect(whoseTurn(IDS, { a: { inView: true } }, null, false)).toBeNull();
    expect(whoseTurn(IDS, rested, "b", false)).toBe("b");
    expect(whoseTurn(IDS, { b: { inView: false } }, "b", true)).toBeNull();
  });
});

describe.each(["zh", "en"] as const)("the section in %s", (locale) => {
  const cards = (films: boolean) => {
    fetched.films = films;
    vi.stubGlobal("localStorage", { getItem: () => locale });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    const html = renderToStaticMarkup(
      createElement(SiteLocaleProvider, {
        onLocale: () => {},
        children: createElement(SiteThemeProvider, null, createElement(Cases)),
      }),
    );
    vi.unstubAllGlobals();
    expect(html).not.toContain("<video");
    return html.split("<article").slice(1);
  };

  it("has a card for every case, with its first picture and a button that plays it", () => {
    const all = cards(true);
    expect(all).toHaveLength(CASES.length);
    all.forEach((card, i) => {
      const name = /<h3>([^<]+)<\/h3>/.exec(card)![1]!;
      const picture = /<img[^>]*>/.exec(card)![0];
      expect(card.slice(card.indexOf("<button"))).toContain(name);
      expect(picture).toContain(`/${CASES[i]}-card-${locale}-light.webp`);
      expect(picture).toMatch(/alt="[^"]{20,}"/);
    });
  });

  it("shows what came of each case, and no button, when the films are not there", () => {
    cards(false).forEach((card, i) => {
      expect(card).toContain(`/${CASES[i]}-card-${locale}-light-end.webp`);
      expect(card).not.toContain("<button");
    });
  });
});
