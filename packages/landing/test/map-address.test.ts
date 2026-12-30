/** What the Harness Map's addresses say. */
import { describe, expect, it } from "vitest";
import { readAddress, writeAddress } from "../src/lib/map/address";

const read = (href: string) => {
  const { pathname, search } = new URL(href, "https://example.com");
  return readAddress(pathname, search);
};

describe("an address", () => {
  it("brings back what it was written from", () => {
    for (const address of [
      { id: null, scenario: null },
      { id: "libraries/session", scenario: null },
      { id: "files:packages/core", scenario: null },
      { id: null, scenario: "robots" },
      { id: "capabilities/chat", scenario: "robots" },
    ])
      expect(read(writeAddress(address))).toEqual(address);
  });

  it("shows a scenario for the address of its place on the map", () => {
    expect(read("/map/scenarios/robots/")).toEqual({ id: null, scenario: "robots" });
  });

  it("shows the whole map for the addresses of earlier pages", () => {
    for (const old of ["/map/?tree=cli&mark=chat", "/map/?view=code", "/map/?at=release:ci"])
      expect(read(old)).toEqual({ id: null, scenario: null });
  });
});
