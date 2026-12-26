/**
 * The product's drawings on the site (src/lib/app-drawings.ts).
 *
 * - Every plugin the shared registry draws has a drawing here too, so none falls back to a puzzle
 *   piece; so do the apps the home page shows. No two of them have the same one.
 * - A plugin of another scope has none, even when its name is one of ours.
 */
import { describe, expect, it } from "vitest";
import { pluginArtNames } from "../../ui/src/components/icons/app-tile-icon/app-art-registry";
import { appDrawing, DEFAULT_DRAWING, pluginDrawing } from "../src/lib/app-drawings";

describe("the product's drawings", () => {
  it("covers every plugin the shared registry draws", () => {
    const names = [...pluginArtNames()];
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((name) => pluginDrawing(name) === undefined)).toEqual([]);
    expect(new Set(names.map(pluginDrawing)).size).toBe(names.length);
    expect(pluginDrawing("@penguinharness/goal")).toBe(pluginDrawing("goal"));
  });

  it("gives another scope's plugin none", () => {
    expect(pluginDrawing("@acme/goal")).toBeUndefined();
    expect(appDrawing("acme/board")).toBeUndefined();
    expect(DEFAULT_DRAWING).toContain("default");
  });
});
