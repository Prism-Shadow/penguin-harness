/** What the Harness Map's addresses say. */
import { describe, expect, it } from "vitest";
import { placeOf, scenarioOf } from "../src/lib/map/address";

describe("an address", () => {
  it("names a place of the map, or none", () => {
    expect(placeOf("/map/")).toBe("");
    expect(placeOf("/map/capabilities/chat/")).toBe("capabilities/chat");
    expect(placeOf("/map/files%3Apackages/core")).toBe("files:packages/core");
  });

  it("shows a scenario for the address of its place on the map", () => {
    expect(scenarioOf("scenarios/robots")).toBe("robots");
    expect(scenarioOf("capabilities/chat")).toBeNull();
  });
});
