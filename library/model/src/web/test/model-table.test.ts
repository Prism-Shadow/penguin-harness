// @vitest-environment jsdom
/**
 * The models' table: a word with a note lies over the row's button and still opens the row, and a key is spoken of only where it is not the provider's.
 */
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ModelTable } from "@prismshadow/penguin-library-model/web/models/model-table";
import type { RowState } from "../models/model-rows";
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
  ...patch,
});

const table = (rows: RowState[], factsOf: () => ReturnType<typeof facts>, onOpen = vi.fn()) =>
  createElement(ModelTable, {
    parts: [
      {
        id: "chat",
        name: S.models.kinds.chat,
        rows,
        group: { provider: "custom", apiKeyMasked: "sk-1…9" } as never,
      },
    ],
    factsOf,
    currency: "USD",
    hourTick: 0,
    onOpen,
  });

it("a word with a hover note lies over the row's button, and a press on it opens the row", async () => {
  const onOpen = vi.fn();
  await mount(
    table(
      [{ ...ROW, vision: true }],
      () =>
        facts({
          speed: { ok: true, ttftMs: 200, tps: 40 },
          inUse: ["Speech recognition"],
        }),
      onOpen,
    ),
  );
  const noted = [
    ...document.querySelectorAll<HTMLElement>(
      '[data-model] :is([data-slot="tooltip-trigger"], [data-slot="modalities"])',
    ),
  ];
  expect(noted.map((el) => el.textContent).join(" | ")).toContain(S.models.inUse);
  // In use, what it reads and the two readings, all once more where the row has two lines, and the price in both.
  expect(noted).toHaveLength(9);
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
