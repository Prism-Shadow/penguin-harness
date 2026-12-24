/**
 * The Models page's list (chosen-provider.ts): what can be used, what is not connected, what is
 * folded away, and which entry is on screen.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULTS_VIEW,
  loadChosenProvider,
  providerSections,
  saveChosenProvider,
  shownProvider,
} from "@prismshadow/penguin-library-model/web/models/chosen-provider";
import { oneMark } from "../brand-mark";
import { blockedStorage, memoryStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const id = (g: string) => g;
/** a and c can be used; c, d are favourites. */
const split = (searching = false) =>
  providerSections(["a", "b", "c", "d", "e"], {
    usable: (g) => g === "a" || g === "c",
    favourite: (g) => g === "c" || g === "d",
    searching,
  });

describe("the list's parts", () => {
  it("shows all that can be used, the favourites first, and folds the others not connected", () => {
    expect(split()).toEqual({ usable: ["c", "a"], open: ["d"], rest: ["b", "e"] });
  });

  it("doesn't fold away one alone", () => {
    const none = { usable: () => false, favourite: () => false, searching: false };
    expect(providerSections(["a", "b"], none)).toEqual({ usable: [], open: [], rest: ["a", "b"] });
    expect(providerSections(["b"], none)).toEqual({ usable: [], open: ["b"], rest: [] });
  });

  it("folds nothing away while a search runs", () => {
    expect(split(true)).toEqual({ usable: ["c", "a"], open: ["d", "b", "e"], rest: [] });
  });
});

describe("the entry on screen", () => {
  it("is the one chosen while it is there, a folded one and the default models too", () => {
    expect(shownProvider("e", split(), id)).toBe("e");
    expect(shownProvider(DEFAULTS_VIEW, split(), id)).toBe(DEFAULTS_VIEW);
  });

  it("is the first that can be used, then the first to connect, then the default models", () => {
    expect(shownProvider(null, split(), id)).toBe("c");
    expect(shownProvider("gone", split(), id)).toBe("c");
    expect(shownProvider(null, { usable: [], open: ["d"], rest: ["b"] }, id)).toBe("d");
    expect(shownProvider(null, { usable: [], open: [], rest: [] }, id)).toBe(DEFAULTS_VIEW);
  });

  it("is remembered per Project, and a storage that refuses costs the memory of it alone", () => {
    const storage = memoryStorage();
    saveChosenProvider("p1", "deepseek", storage);
    expect(loadChosenProvider("p1", storage)).toBe("deepseek");
    expect(loadChosenProvider("p2", storage)).toBeNull();
    expect(loadChosenProvider(null, storage)).toBeNull();
    expect(() => saveChosenProvider("p1", "a", blockedStorage())).not.toThrow();
    expect(loadChosenProvider("p1", blockedStorage())).toBeNull();
  });
});

describe("the makers' marks in a provider's table", () => {
  it("are left out where every model has the same one", () => {
    const of = (provider: string, modelId: string) => ({ provider, modelId, name: modelId });
    expect(oneMark([of("deepseek", "deepseek-v4-pro"), of("deepseek", "deepseek-chat")])).toBe(
      true,
    );
    expect(oneMark([of("openrouter", "openai/gpt-5.5"), of("openrouter", "qwen/qwen3-32b")])).toBe(
      false,
    );
  });
});
