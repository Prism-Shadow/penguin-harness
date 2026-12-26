// @vitest-environment jsdom
/**
 * The model picker's logic (model-picker-logic.ts) and what its panel does with it.
 *
 * - The models with a key stand in the user's saved provider order; the selected and the default
 *   model stay with them without one, and every other model without a key stands apart. With no key
 *   anywhere everything is listed, and the picker leads to the Models page instead.
 * - Everything together starts with the recent models, and each model stands once; a provider's
 *   own view is complete. One provider has no headings, and the models without a key are one line.
 * - A search goes through every provider, best matches first: exact, prefix, word boundary,
 *   substring, the words apart, then the provider alone; it says how many it found and leads to
 *   the matches without a key.
 * - The picker opens on the current model, else the first one with a key.
 * - A row's marks follow the model card's order (default, vision, fast, discount).
 * - The arrow keys wrap, a page and a group stop at the ends, and only the lines in sight are drawn.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import type { ModelInfo } from "@prismshadow/penguin-server/api";
import type { ModelCredentialRowLike } from "@prismshadow/penguin-web/internal";
import {
  ALL_VIEW,
  KEYLESS_VIEW,
  countOf,
  groupShortcutIndex,
  inSight,
  layOut,
  matchRank,
  moveHighlight,
  openingItem,
  pickerCatalog,
  pickerItems,
  pickerRowTags,
  sharedNames,
  type PickerItem,
} from "@prismshadow/penguin-library-model/web/model-picker/model-picker-logic";
import { ModelPickerModal } from "@prismshadow/penguin-library-model/web/model-picker/model-picker-modal";
import { S, recentModelsKey, rememberRecentModel } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  mount,
  run,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(() => unmountAll());

const configured = (
  provider: string,
  modelId: string,
  displayName?: string,
): ModelCredentialRowLike => ({
  provider,
  modelId,
  ...(displayName !== undefined ? { displayName } : {}),
  credential: { apiKeyMasked: "sk-***" },
});
const keyless = (provider: string, modelId: string): ModelCredentialRowLike => ({
  provider,
  modelId,
});

// Library order puts deepseek before anthropic before moonshot, custom last.
const pool: ModelCredentialRowLike[] = [
  keyless("deepseek", "deepseek-v4"),
  configured("anthropic", "claude-sonnet-4-6", "Claude Sonnet 4.6"),
  keyless("anthropic", "claude-opus-4-8"),
  configured("moonshot", "kimi-k2.6", "Kimi K2.6"),
  keyless("custom", "my-proxy"),
];

const ids = (groups: { id: string }[]) => groups.map((g) => g.id);

const words = {
  recent: "recent",
  matches: (n: number, provider: string | null) => `${n} in ${provider ?? "all"}`,
};
type Lines = Parameters<typeof pickerItems>[1];
/** A view as short words: headings in brackets, a mixed row with its provider. */
const lines = (
  models: ModelCredentialRowLike[],
  options: Partial<Lines> = {},
  scope: Parameters<typeof pickerCatalog>[1] = {},
) =>
  pickerItems(pickerCatalog(models, scope), {
    view: ALL_VIEW,
    query: "",
    recent: [],
    clearable: false,
    words,
    ...options,
  });
const read = (items: PickerItem<ModelCredentialRowLike>[]) =>
  items.map((i) =>
    i.kind === "heading"
      ? `[${i.label}]`
      : i.kind === "model"
        ? `${i.model.modelId}${i.mixed ? ` @${i.group.id}` : ""}`
        : i.kind === "keyless"
          ? `keyless ${i.count}`
          : i.kind,
  );

describe("pickerCatalog: what there is to choose", () => {
  it("holds the models with a key, in library order, and the others apart", () => {
    const { groups, keyless: rest, keyed } = pickerCatalog(pool, {});
    expect(ids(groups)).toEqual(["anthropic", "moonshot"]);
    expect(groups[0]!.rows.map((m) => m.modelId)).toEqual(["claude-sonnet-4-6"]);
    expect(ids(rest)).toEqual(["deepseek", "anthropic", "custom"]);
    expect(countOf(rest)).toBe(3);
    expect(keyed).toBe(true);
  });

  it("follows the user's saved group order", () => {
    expect(ids(pickerCatalog(pool, { groupOrder: ["moonshot"] }).groups)).toEqual([
      "moonshot",
      "anthropic",
    ]);
  });

  it("keeps the selected and the default model with the others, key or not", () => {
    const { groups, keyless: rest } = pickerCatalog(pool, {
      selected: { provider: "deepseek", modelId: "deepseek-v4" },
      defaultModel: { provider: "custom", modelId: "my-proxy" },
    });
    expect(ids(groups)).toEqual(["deepseek", "anthropic", "moonshot", "custom"]);
    expect(rest.flatMap((g) => g.rows).map((m) => m.modelId)).toEqual(["claude-opus-4-8"]);
  });

  it("knows that no model has a key", () => {
    const {
      groups,
      keyless: rest,
      keyed,
    } = pickerCatalog(
      pool.map((m) => keyless(m.provider, m.modelId)),
      {},
    );
    expect(countOf(groups)).toBe(5);
    expect(rest).toEqual([]);
    expect(keyed).toBe(false);
  });
});

describe("pickerItems: the lines of a view", () => {
  const many = [
    ...Array.from({ length: 6 }, (_, i) => configured("anthropic", `claude-${i}`)),
    ...Array.from({ length: 6 }, (_, i) => configured("openrouter", `router-${i}`)),
    keyless("google", "gemini"),
  ];

  it("lists every provider under its name", () => {
    expect(read(lines(pool))).toEqual([
      "[Anthropic]",
      "claude-sonnet-4-6",
      "[Moonshot (Kimi)]",
      "kimi-k2.6",
    ]);
  });

  it("leads with the recent models, each model once, and leaves a provider's own view whole", () => {
    const recent = ["openrouter:router-2", "gone:model", "anthropic:claude-1"];
    const all = read(lines(many, { recent }));
    expect(all.slice(0, 3)).toEqual(["[recent]", "router-2 @openrouter", "claude-1 @anthropic"]);
    expect(all.filter((l) => l.startsWith("claude-1"))).toHaveLength(1);
    expect(all).toHaveLength(3 + 1 + 5 + 1 + 5);
    const own = read(lines(many, { recent, view: "anthropic" }));
    expect(own).toHaveLength(7);
    expect(own).toContain("claude-1");
  });

  it("leaves the recent models out of a short list", () => {
    expect(read(lines(pool, { recent: ["moonshot:kimi-k2.6"] }))[0]).toBe("[Anthropic]");
  });

  it("gives one provider no heading, and its models without a key one line", () => {
    const one = [configured("anthropic", "a"), keyless("anthropic", "b"), keyless("google", "c")];
    expect(read(lines(one))).toEqual(["a", "rule", "keyless 2"]);
    const rest = read(lines(one, { view: KEYLESS_VIEW }));
    expect(rest[0]).toBe("back");
    expect(rest).toHaveLength(5);
  });

  it("starts with the empty choice where there is one", () => {
    expect(lines(pool, { clearable: true })[0]!.kind).toBe("clear");
  });

  it("searches every provider, says what it found, and leads to the matches without a key", () => {
    const found = lines(pool, { query: "claude" });
    expect(read(found)).toEqual([
      "[1 in all]",
      "claude-sonnet-4-6 @anthropic",
      "rule",
      "keyless 1",
    ]);
    expect(read(lines(pool, { query: "claude", view: "anthropic" }))[0]).toBe("[1 in Anthropic]");
    expect(read(lines(pool, { query: "claude", view: KEYLESS_VIEW }))).toEqual([
      "[1 in all]",
      "claude-opus-4-8 @anthropic",
    ]);
    expect(lines(pool, { query: "no such model" })).toEqual([]);
  });

  it("puts the best match first, whichever provider has it", () => {
    const models = [
      configured("anthropic", "claude-sonnet-4-6"),
      configured("anthropic", "sonnet-lite"),
      configured("moonshot", "sonnet"),
    ];
    expect(read(lines(models, { query: "sonnet" })).slice(1)).toEqual([
      "sonnet @moonshot",
      "sonnet-lite @anthropic",
      "claude-sonnet-4-6 @anthropic",
    ]);
  });

  it("finds words in any order, the provider's name among them", () => {
    expect(read(lines(pool, { query: "4.6 claude" }))).toContain("claude-sonnet-4-6 @anthropic");
    expect(read(lines(pool, { query: "moonshot k2" }))).toContain("kimi-k2.6 @moonshot");
  });

  it("knows the names two providers share", () => {
    const models = [configured("anthropic", "claude-5"), configured("openrouter", "claude-5")];
    expect([...sharedNames(lines(models, { query: "claude" }))]).toEqual(["claude-5"]);
    expect(sharedNames(lines(models)).size).toBe(0);
  });
});

describe("openingItem: where the highlight stands first", () => {
  it("is the current model", () => {
    const items = lines(pool);
    expect(openingItem(items, { provider: "moonshot", modelId: "kimi-k2.6" })).toBe(3);
  });

  it("with nothing chosen, is the first model with a key", () => {
    // The default without a key puts deepseek first, but it cannot run.
    const items = lines(
      pool,
      {},
      { defaultModel: { provider: "deepseek", modelId: "deepseek-v4" } },
    );
    expect(read(items)[1]).toBe("deepseek-v4");
    expect(read(items)[openingItem(items, null)]).toBe("claude-sonnet-4-6");
  });

  it("is the empty choice where that is what is chosen, and the best match in a search", () => {
    expect(openingItem(lines(pool, { clearable: true }), null)).toBe(0);
    const value = { provider: "moonshot", modelId: "kimi-k2.6" };
    const items = lines([...pool, configured("moonshot", "kimi")], { query: "kimi" });
    expect(read(items)[openingItem(items, value, true)]).toBe("kimi @moonshot");
    expect(openingItem([], null)).toBe(-1);
  });
});

describe("pickerRowTags: a row's marks", () => {
  const keys = (tags: { key: string }[]) => tags.map((t) => t.key);
  const priced = { cacheRead: 0.3, cacheWrite: 3.75, output: 15 };

  it("follows the model card's order: default, vision, fast, then the discount", () => {
    const m = {
      provider: "custom",
      modelId: "my-proxy",
      fastMode: true,
      pricing: priced,
      discount: 0.2,
    };
    const tags = pickerRowTags(m, { provider: "custom", modelId: "my-proxy" });
    expect(keys(tags)).toEqual(["default", "vision", "fastMode", "discount"]);
    expect(tags[3]!.label).toBe(S.models.discountBadge(20));
    expect(tags[3]!.title).toBe(S.models.discountTitle(20));
  });

  it("counts an unannotated entry as vision-capable, as everywhere else", () => {
    expect(keys(pickerRowTags({ provider: "custom", modelId: "a" }, null))).toEqual(["vision"]);
    expect(pickerRowTags({ provider: "custom", modelId: "a", vision: false }, null)).toEqual([]);
  });

  it("marks zero-cost rows free, and leaves unpriced ones unmarked", () => {
    const free = { cacheRead: 0, cacheWrite: 0, output: 0 };
    const row = { provider: "custom", modelId: "a", vision: false };
    expect(keys(pickerRowTags({ ...row, pricing: free }, null))).toEqual(["free"]);
    expect(keys(pickerRowTags({ ...row, pricing: priced }, null))).toEqual([]);
    expect(keys(pickerRowTags(row, null))).toEqual([]);
  });

  it("marks only the default model of this Project as default", () => {
    const row = { provider: "anthropic", modelId: "claude-sonnet-4-6", vision: false };
    expect(keys(pickerRowTags(row, { provider: "openrouter", modelId: row.modelId }))).toEqual([]);
    expect(keys(pickerRowTags(row, undefined))).toEqual([]);
  });
});

describe("matchRank", () => {
  it("ranks exact, prefix, word-boundary, substring, the words apart, then the provider alone", () => {
    const row = { provider: "openai", modelId: "gpt-5-mini", displayName: "GPT-5 Mini" };
    expect(matchRank(row, "gpt-5 mini")).toBe(0);
    expect(matchRank(row, "gpt")).toBe(1);
    expect(matchRank(row, "mini")).toBe(2);
    expect(matchRank(row, "ini")).toBe(3);
    expect(matchRank(row, "mini gpt")).toBe(4);
    expect(matchRank(row, "openai")).toBe(5);
  });
});

describe("keyboard", () => {
  // [Anthropic] 1 2 3 [Moonshot] 5, a rule, 7
  const items = ["heading", "model", "model", "model", "heading", "model", "rule", "keyless"].map(
    (kind) => ({ kind }),
  ) as unknown as PickerItem<ModelCredentialRowLike>[];

  it("steps over headings and rules, and wraps", () => {
    expect(moveHighlight(items, 3, "next", 2)).toBe(5);
    expect(moveHighlight(items, 7, "next", 2)).toBe(1);
    expect(moveHighlight(items, 1, "previous", 2)).toBe(7);
    expect(moveHighlight(items, -1, "next", 2)).toBe(1);
    expect(moveHighlight([], -1, "next", 2)).toBe(-1);
  });

  it("stops at the ends for a page, a group, the first and the last", () => {
    expect(moveHighlight(items, 1, "pageDown", 3)).toBe(5);
    expect(moveHighlight(items, 5, "pageDown", 3)).toBe(7);
    expect(moveHighlight(items, 2, "pageUp", 3)).toBe(1);
    expect(moveHighlight(items, 2, "nextGroup", 3)).toBe(5);
    expect(moveHighlight(items, 7, "nextGroup", 3)).toBe(7);
    expect(moveHighlight(items, 5, "previousGroup", 3)).toBe(1);
    expect(moveHighlight(items, 5, "first", 3)).toBe(1);
    expect(moveHighlight(items, 5, "last", 3)).toBe(7);
  });

  it("draws the lines in sight and a few beside them", () => {
    const { tops, height } = layOut(
      Array.from({ length: 400 }, () => ({ kind: "model" })) as unknown as typeof items,
      8,
    );
    expect(height).toBe(3200);
    const [first, last] = inSight(tops, 1600, 1680);
    expect([first <= 200, last >= 209, last - first < 40]).toEqual([true, true, true]);
    expect(inSight(tops, 0, 80)[0]).toBe(0);
    expect(inSight(tops, 3120, 3200)[1]).toBe(399);
  });

  it("⌥1–9 / Alt+1–9 name a group; the browser keeps ⌘/Ctrl+digit", () => {
    type Mods = Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>>;
    const k = (digit: string, mods: Mods) => ({
      code: `Digit${digit}`,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      ...mods,
    });
    expect(groupShortcutIndex(k("1", { altKey: true }))).toBe(0);
    expect(groupShortcutIndex(k("9", { altKey: true }))).toBe(8);
    expect(groupShortcutIndex(k("0", { altKey: true }))).toBeNull();
    expect(groupShortcutIndex(k("3", {}))).toBeNull();
    // The browser owns ⌘/Ctrl+digit (tab switching); the picker must not claim it.
    expect(groupShortcutIndex(k("3", { metaKey: true }))).toBeNull();
    expect(groupShortcutIndex(k("3", { ctrlKey: true }))).toBeNull();
    expect(groupShortcutIndex(k("3", { altKey: true, shiftKey: true }))).toBeNull();
  });
});

describe("ModelPickerModal", () => {
  const many = Array.from({ length: 300 }, (_, i) => ({
    ...configured(i < 150 ? "anthropic" : "openrouter", `model-${i}`),
    contextWindow: 128_000,
  })) as ModelInfo[];
  const mountPicker = (props: Partial<Parameters<typeof ModelPickerModal>[0]>) => {
    const router = createMemoryRouter(
      [
        {
          path: "/chat/new",
          element: h(ModelPickerModal, {
            open: true,
            onClose: () => {},
            title: S.chat.chooseModel,
            projectId: "p",
            models: many,
            value: null,
            onPick: () => {},
            ...props,
          }),
        },
        { path: "/models", element: h("p", null, "Models Library") },
      ],
      { initialEntries: ["/chat/new"] },
    );
    return mount(h(RouterProvider, { router })).then(() => router);
  };
  const box = () => document.querySelector<HTMLInputElement>('[role="combobox"]')!;
  const options = () => [...document.querySelectorAll<HTMLElement>("[data-model]")];
  const active = () => document.getElementById(box().getAttribute("aria-activedescendant")!)!;
  const press = (key: string, init: KeyboardEventInit = {}) =>
    run(() =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
      ),
    );
  const type = (text: string) =>
    run(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(box(), text);
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("opens on the current model, draws only what is near it, and chooses it with Enter", async () => {
    const onPick = vi.fn();
    await mountPicker({ value: { provider: "openrouter", modelId: "model-200" }, onPick });
    expect(options().length).toBeLessThan(40);
    expect(active().dataset.model).toBe("openrouter:model-200");
    expect(active().getAttribute("aria-selected")).toBe("true");
    await waitFor(() => document.activeElement === box());
    await press("ArrowDown");
    expect(active().dataset.model).toBe("openrouter:model-201");
    await press("Enter");
    expect(onPick.mock.calls[0]![0].modelId).toBe("model-201");
  });

  it("searches every provider although one is chosen, and goes back to it", async () => {
    await mountPicker({});
    const tab = () => document.querySelector('[role="tab"][aria-selected="true"]')!;
    await waitFor(() => document.activeElement === box());
    await press("ArrowLeft");
    await press("ArrowDown");
    expect(document.activeElement).toBe(tab());
    expect(tab().textContent).toContain("150");
    await press("ArrowRight");
    expect(document.activeElement).toBe(box());
    await type("model-29");
    expect(tab().textContent).toBe(`${S.modelPicker.all}11`);
    expect(document.querySelector('[role="status"]')!.textContent).toBe(
      S.modelPicker.matchesInAll(11),
    );
    await press("Escape");
    expect(box().value).toBe("");
    expect(tab().textContent).toContain("150");
  });

  it("shows the models last used first", async () => {
    localStorage.clear();
    rememberRecentModel("p", { provider: "openrouter", modelId: "model-299" });
    rememberRecentModel("p", { provider: "anthropic", modelId: "model-3" });
    rememberRecentModel("p", { provider: "anthropic", modelId: "model-3" });
    expect(JSON.parse(localStorage.getItem(recentModelsKey("p"))!)).toEqual([
      "anthropic:model-3",
      "openrouter:model-299",
    ]);
    await mountPicker({});
    expect(
      options()
        .slice(0, 2)
        .map((o) => o.dataset.model),
    ).toEqual(["anthropic:model-3", "openrouter:model-299"]);
  });

  it("chooses no model while the conversation is held, and says why", async () => {
    const onPick = vi.fn();
    await mountPicker({ onPick, held: S.chat.modelSwitchInSessionHeld });
    expect(document.body.textContent).toContain(S.chat.modelSwitchInSessionHeld);
    await click(options()[2]!);
    await press("Enter");
    expect(onPick).not.toHaveBeenCalled();
  });

  it("offers no way out of a form", async () => {
    await mountPicker({ stay: true });
    expect(document.body.textContent).not.toContain(S.modelPicker.manage);
    await unmountAll();
    const router = await mountPicker({});
    await click(button(S.modelPicker.manage));
    await waitFor(() => router.state.location.pathname === "/models");
  });

  it("with no key anywhere, says so and leads to the Models page", async () => {
    const onClose = vi.fn();
    const router = await mountPicker({
      onClose,
      models: pool.map((m) => ({
        provider: m.provider,
        modelId: m.modelId,
        contextWindow: 128_000,
      })) as ModelInfo[],
    });
    const overlay = document.querySelector('[data-testid="model-picker-no-key-overlay"]');
    expect(overlay?.textContent).toContain(S.modelPicker.noKeyTitle);
    expect(overlay?.textContent).toContain(S.modelPicker.noKeyHint);
    await click(button(S.modelPicker.goToModels));
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => router.state.location.pathname === "/models");
  });
});
