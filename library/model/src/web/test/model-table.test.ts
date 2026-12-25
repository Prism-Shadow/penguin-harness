// @vitest-environment jsdom
/**
 * A model row's words with a hover note (in use for what, the prices in full, a key of its own,
 * what a reading measures, the Tokens spent). The name's button stretches over the whole row, so
 * each of them has to lie over it: under it the pointer never reaches the word and its note never
 * shows. A press on one still opens the row, once.
 */
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ModelTable } from "@prismshadow/penguin-library-model/web/models/model-table";
import type { RowState } from "@prismshadow/penguin-library-model/web/models/models-page";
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

const facts = (patch = {}) => ({
  isDefault: false,
  isVisionModel: false,
  inUse: [],
  serves: [],
  ...patch,
});

const table = (rows: RowState[], factsOf: () => ReturnType<typeof facts>, onOpen = vi.fn()) =>
  createElement(ModelTable, {
    rows,
    group: { provider: "custom", apiKeyMasked: "sk-1…9" } as never,
    factsOf,
    currency: "USD",
    hourTick: 0,
    onOpen,
  });

it("a word with a hover note lies over the row's button, and a press on it opens the row", async () => {
  const onOpen = vi.fn();
  await mount(
    table(
      [ROW],
      () =>
        facts({
          usedTokens: 1200,
          speed: { ok: true, ttftMs: 200, tps: 40 },
          inUse: ["Speech recognition"],
        }),
      onOpen,
    ),
  );
  const noted = [
    ...document.querySelectorAll<HTMLElement>('[data-model] [data-slot="tooltip-trigger"]'),
  ];
  expect(noted.map((el) => el.textContent).join(" | ")).toContain(S.models.inUse);
  // In use and, for a narrow table, how much stands there; the Tokens spent, the two readings, and
  // the two prices.
  expect(noted).toHaveLength(7);
  const name = document.querySelector<HTMLElement>('[data-model] [data-slot="table-row-button"]')!;
  for (const el of noted) {
    onOpen.mockClear();
    // Over the button's cover: positioned, and after it in the row.
    expect(el.classList.contains("relative"), el.textContent!).toBe(true);
    expect(name.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await click(el);
    expect(onOpen, el.textContent!).toHaveBeenCalledTimes(1);
    expect(document.activeElement, el.textContent!).toBe(name);
    name.blur();
  }
});

it("has a column of Tokens or of readings only when a model has one", async () => {
  await mount(table([ROW, { ...ROW, modelId: "atlas-2" }], () => facts()));
  const heads = [...document.querySelectorAll("th")].map((th) => th.textContent);
  expect(heads).not.toContain(S.models.columns.used);
  expect(heads).not.toContain(S.models.columns.speed);
});

it("speaks of a key only where it is not the provider's", async () => {
  await mount(
    table(
      [
        ROW,
        { ...ROW, modelId: "own", credential: { apiKeyMasked: "sk-own" } as never },
        { ...ROW, modelId: "away", baseUrl: "https://elsewhere.example/v1" },
      ],
      () => facts(),
    ),
  );
  const text = (id: string) =>
    document.querySelector(`[data-model="custom/${id}"]`)!.textContent ?? "";
  for (const word of [S.models.ownKey, S.models.noKey]) expect(text("atlas-1")).not.toContain(word);
  expect(text("own")).toContain(S.models.ownKey);
});
