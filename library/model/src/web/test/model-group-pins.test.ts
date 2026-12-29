/**
 * The favourite providers of the Models page and the fold that hides the rest
 * (model-group-pins.ts). Which part of the list each stands in is chosen-provider.test.ts.
 *
 * - A star is stored as a difference from the default favourites only, survives a reload, and a
 *   choice back to the default leaves nothing stored.
 * - Malformed choices, or a storage that throws, read as the defaults.
 * - The fold is remembered, folded by default, and folded where the storage throws.
 * - A provider dropped beside a favourite becomes one, and beside another it is none any more.
 */
import { describe, expect, it } from "vitest";
import {
  initialModelGroupPins,
  initialModelGroupsFolded,
  isModelGroupPinned,
  pinsAfterDrop,
  storeModelGroupPins,
  storeModelGroupsFolded,
  withModelGroupPinned,
  type ModelGroupPins,
} from "@prismshadow/penguin-library-model/web/models/model-group-pins";

import { memoryStorage, blockedStorage } from "@prismshadow/penguin-web/test-helpers/storage";

describe("pinning and unpinning a group", () => {
  it("stores only the differences from the default set, and they survive a reload", () => {
    const storage = memoryStorage();
    let pins = initialModelGroupPins(storage);
    pins = withModelGroupPinned(pins, "vllm", true);
    pins = withModelGroupPinned(pins, "deepseek", false);
    storeModelGroupPins(pins, storage);

    const reloaded = initialModelGroupPins(storage);
    expect(reloaded).toEqual({ vllm: true, deepseek: false });
    expect(isModelGroupPinned("vllm", reloaded)).toBe(true);
    expect(isModelGroupPinned("deepseek", reloaded)).toBe(false);
  });

  it("a choice back to the default leaves nothing stored for that group", () => {
    const pins = withModelGroupPinned({ vllm: true, deepseek: false }, "deepseek", true);
    expect(pins).toEqual({ vllm: true });
    expect(withModelGroupPinned(pins, "vllm", false)).toEqual({});
  });

  it("a pin that changes nothing hands back the same choices, so nothing is written", () => {
    const pins: ModelGroupPins = { vllm: true };
    expect(withModelGroupPinned(pins, "vllm", true)).toBe(pins);
    expect(withModelGroupPinned(pins, "openai", true)).toBe(pins);
  });

  it("malformed choices or a throwing storage read as the defaults", () => {
    for (const raw of ["not json", "[]", "null", '"vllm"']) {
      const storage = memoryStorage({ "penguin.modelsPinnedGroups": raw });
      expect(initialModelGroupPins(storage), raw).toEqual({});
    }
    const mixed = memoryStorage({
      "penguin.modelsPinnedGroups": JSON.stringify({ vllm: true, custom: "yes", "": true }),
    });
    expect(initialModelGroupPins(mixed)).toEqual({ vllm: true });
    expect(initialModelGroupPins(blockedStorage())).toEqual({});
    expect(() => storeModelGroupPins({ vllm: true }, blockedStorage())).not.toThrow();
  });
});

describe("the fold", () => {
  it("is remembered, folded by default, and folded when storage throws", () => {
    const storage = memoryStorage();
    expect(initialModelGroupsFolded(storage)).toBe(true);
    storeModelGroupsFolded(false, storage);
    expect(initialModelGroupsFolded(storage)).toBe(false);
    storeModelGroupsFolded(true, storage);
    expect(initialModelGroupsFolded(storage)).toBe(true);
    expect(initialModelGroupsFolded(blockedStorage())).toBe(true);
  });
});

describe("dropping a provider beside another one", () => {
  it("makes it a favourite beside a favourite, and none beside another", () => {
    // DeepSeek (a favourite) onto vLLM (not one): no longer one.
    expect(pinsAfterDrop({}, "deepseek", "vllm")).toEqual({ deepseek: false });
    // vLLM (not one) onto OpenAI (a favourite): one too.
    expect(pinsAfterDrop({}, "vllm", "openai")).toEqual({ vllm: true });
  });

  it("beside one of its own kind changes nothing", () => {
    const pins: ModelGroupPins = { vllm: true };
    expect(pinsAfterDrop(pins, "openai", "deepseek")).toBe(pins);
    expect(pinsAfterDrop(pins, "custom", "minimax")).toBe(pins);
  });
});
