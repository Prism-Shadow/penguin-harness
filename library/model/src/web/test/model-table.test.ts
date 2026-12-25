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
import { byKind } from "@prismshadow/penguin-library-model/web/models/model-kinds";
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
  ...patch,
});

const table = (rows: RowState[], factsOf: () => ReturnType<typeof facts>, onOpen = vi.fn()) =>
  createElement(ModelTable, {
    parts: [
      {
        id: "chat",
        title: S.models.kinds.chat,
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
  // In use, what it reads and the two readings, both once more where the row has two lines, the price.
  expect(noted).toHaveLength(8);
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

it("has a column of Tokens once a model has spent some", async () => {
  await mount(table([ROW], () => facts({ usedTokens: 1200 })));
  expect(document.querySelector("thead")!.textContent).toContain(S.models.columns.used);
  expect(document.querySelector("[data-model]")!.textContent).toContain("1.2K");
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

it("names the columns once, over the first part, and heads the later ones", async () => {
  const picture: RowState = {
    ...ROW,
    modelId: "painter",
    chatEligible: false,
    modalities: { input: ["Text", "Image"], output: ["Image"] },
  };
  const parts = byKind([picture, ROW]).map(({ kind, rows }) => ({
    id: kind,
    title: S.models.kinds[kind],
    rows,
    group: undefined,
  }));
  await mount(
    createElement(ModelTable, {
      parts,
      factsOf: () => facts(),
      currency: "USD",
      hourTick: 0,
      onOpen: vi.fn(),
    }),
  );
  const heads = [...document.querySelectorAll('[data-slot="table-group-head"]')];
  expect(heads.map((th) => th.textContent)).toEqual([S.models.kinds.chat, S.models.kinds.image]);
  expect(heads.map((th) => th.getAttribute("scope"))).toEqual(["col", "rowgroup"]);
  expect(document.querySelectorAll("thead")).toHaveLength(1);
  const painter = document.querySelector('[data-model="custom/painter"]')!;
  expect(painter.closest("tbody")!.dataset.part).toBe("image");
  expect(painter.querySelectorAll('[data-modality="image"]').length).toBeGreaterThan(0);
  expect(painter.querySelector('[data-modality="text"]')).toBeNull();
});

it("says Preview after the name instead of in it", async () => {
  await mount(table([{ ...ROW, displayName: "Atlas 1 (Preview)" }], () => facts()));
  const name = document.querySelector('[data-model] [data-slot="table-row-button"]')!;
  expect(name.textContent).toBe("Atlas 1");
  expect(name.parentElement!.textContent).toContain(S.models.preview);
});
