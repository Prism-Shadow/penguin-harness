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
      { id: null, mark: null },
      { id: "libraries/session", mark: null },
      { id: null, mark: "capabilities/session" },
      { id: null, mark: "entrances/cli/session" },
      { id: null, mark: "files:packages/core" },
    ])
      expect(read(writeAddress(address))).toEqual(address);
  });

  it("names a component by its short id", () => {
    expect(writeAddress({ mark: "capabilities/chat" })).toBe("/map/?mark=chat");
  });

  it("shows the whole map for the addresses of earlier pages", () => {
    for (const old of ["/map/?tree=cli&mark=chat", "/map/?view=code", "/map/?at=release:ci"])
      expect(read(old)).toEqual({ id: null, mark: null });
  });
});
