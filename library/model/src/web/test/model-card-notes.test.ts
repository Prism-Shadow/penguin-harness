// @vitest-environment jsdom
/**
 * A model card's words with a hover note (in use for what, the prices in full, where the key comes
 * from, what a reading measures, the Tokens spent). The card's title stretches over the whole
 * card, so each of them has to lie over it: under it the pointer never reaches the word and its
 * note never shows. A press on one still opens the card, once.
 */
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  ModelCard,
  type RowState,
} from "@prismshadow/penguin-library-model/web/models/models-page";
import { S } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

const ROW: RowState = {
  provider: "custom",
  modelId: "atlas-1",
  original: null,
  vision: false,
  contextWindow: "128000",
  maxTokens: "",
  fastMode: false,
  thinkingLevels: null,
  clientType: "openai-chat",
  cacheRead: "1",
  cacheWrite: "2",
  output: "3",
  baseUrl: "",
  originalBaseUrl: "",
  apiKeyInput: "",
  clearApiKey: false,
};

it("a word with a hover note lies over the card's title, and a press on it opens the card", async () => {
  const onOpen = vi.fn();
  await mount(
    createElement(ModelCard, {
      row: ROW,
      group: { provider: "custom", apiKeyMasked: "sk-1…9" } as never,
      currency: "USD",
      isDefault: false,
      isVisionModel: false,
      hourTick: 0,
      usedTokens: 1200,
      speed: { ok: true, ttftMs: 200, tps: 40 } as never,
      inUse: ["Speech recognition"],
      onOpen,
    }),
  );
  const noted = [
    ...document.querySelectorAll<HTMLElement>(
      '[data-model] :is([data-slot="tooltip-trigger"], [data-slot="badge"])',
    ),
  ];
  const words = noted.map((el) => el.textContent);
  expect(words.join(" | ")).toContain(S.models.inUse);
  expect(words.join(" | ")).toContain("sk-1…9");
  // In use, the Tokens spent, the price, the key and the two readings.
  expect(noted).toHaveLength(6);
  const title = document.querySelector('[data-model] [data-slot="entity-card-title"]')!;
  for (const el of noted) {
    onOpen.mockClear();
    // Over the title's cover: positioned, and after it in the card.
    expect(el.classList.contains("relative"), el.textContent!).toBe(true);
    expect(title.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await click(el);
    expect(onOpen, el.textContent!).toHaveBeenCalledTimes(1);
    expect(document.activeElement, el.textContent!).toBe(title);
    (title as HTMLElement).blur();
  }
});
