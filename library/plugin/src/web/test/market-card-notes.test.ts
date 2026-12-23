// @vitest-environment jsdom
/**
 * A market cover card's words with a hover note: its state (why it cannot run here) and its meta
 * line. The card's title stretches over the whole card, so both have to lie over it: under it the
 * pointer never reaches the word and its note never shows. A press on one still opens the card.
 */
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MarketPluginCard } from "../plugin-market-card";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

it("a word with a hover note lies over the card's title, and a press on it opens the card", async () => {
  const onOpen = vi.fn();
  await mount(
    createElement(MarketPluginCard, {
      layout: "cover",
      title: "Step Notes",
      description: "Keeps notes of a run's steps.",
      cover: null,
      icon: null,
      onOpen,
      detailsLabel: "step-notes",
      action: { quiet: "Installed" },
      meta: "Office",
      metaHint: "This machine cannot run all of it",
      state: { label: "Incompatible", tone: "warning", hint: "Needs a newer version" },
    }),
  );
  const word = (text: string) =>
    [...document.querySelectorAll<HTMLElement>("span")].find(
      (el) => el.textContent === text && el.classList.contains("relative"),
    );
  const title = document.querySelector('[data-slot="entity-card-title"]')!;
  for (const text of ["Office", "Incompatible"]) {
    onOpen.mockClear();
    // Over the title's cover: positioned, and after it in the card.
    expect(word(text), text).toBeDefined();
    expect(
      title.compareDocumentPosition(word(text)!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await click(word(text)!);
    expect(onOpen, text).toHaveBeenCalledTimes(1);
    expect(document.activeElement, text).toBe(title);
    (title as HTMLElement).blur();
  }
});
