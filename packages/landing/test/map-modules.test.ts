/** What lights up with what in "How a module plugs in", checked on a few slots. */
import { describe, expect, it } from "vitest";
import type { SlotUse } from "../../docs/map/src/types";
import { choiceOf, countOf, filledBy, litBy, markOf } from "../src/lib/map/modules";
import { updateStepOf } from "../src/lib/map/update";

const uses: SlotUse[] = [
  { slot: "CliCommandsModule.commands", own: 18, plugins: {} },
  { slot: "HttpModule.routes", own: 80, plugins: { storage: 1, "browser-automation": 2, a: 1 } },
  { slot: "Nowhere.things", own: 3, plugins: { storage: 4 } },
  { slot: "ShippedCommandsModule.commands", own: 0, plugins: { storage: 1 } },
];

describe("what lights up with a choice", () => {
  it("is every slot a plugin fills, with how many, and none that has no plain name", () => {
    expect([...litBy(uses, choiceOf("storage"))]).toEqual([
      ["HttpModule.routes", 1],
      ["ShippedCommandsModule.commands", 1],
    ]);
  });

  it("is who fills a slot, the product's own modules among them", () => {
    expect([...litBy(uses, choiceOf("HttpModule.routes"))]).toEqual([
      ["browser-automation", 2],
      ["storage", 1],
      ["own", 80],
    ]);
  });

  it("is nothing for a slot that nobody fills yet", () => {
    const { slot } = choiceOf("PluginLibraryModule.mcpServers");
    expect(litBy(uses, { slot: slot! }).size).toBe(0);
    expect(filledBy(uses, slot!)).toEqual({ own: 0, plugins: 0 });
  });

  it("adds up the names one slot has in the code", () => {
    const { slot } = choiceOf("CliCommandsModule.commands");
    expect(countOf(uses, "own", slot!)).toBe(18);
    expect(countOf(uses, "storage", slot!)).toBe(1);
  });
});

describe("a choice in the address", () => {
  it("counts every plugin that fills a slot, also one that is not drawn", () => {
    expect(filledBy(uses, choiceOf("HttpModule.routes").slot!)).toEqual({ own: 80, plugins: 3 });
  });

  it("falls back to the first plugin when it names nothing that is drawn", () => {
    for (const mark of [null, "moon", "Nowhere.things"])
      expect(markOf(choiceOf(mark))).toBe(markOf(choiceOf(null)));
    expect(updateStepOf("moon")).toBeUndefined();
  });
});
