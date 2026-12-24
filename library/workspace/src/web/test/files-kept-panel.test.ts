/**
 * What the Files panels had read, kept for the way back.
 *
 * - A panel is found again by the same person, workspace and files, and by nobody else.
 * - Six panels are kept, the least recently used goes first; one that was closed is forgotten.
 * - A text above 256 KB is not held; the rest of its panel is.
 * - How far its list was scrolled stays with a panel as it is kept anew.
 */
import { expect, it } from "vitest";
import {
  forgetPanel,
  keepPanel,
  keepPast,
  keptPanelKey,
  readKeptPanel,
  type KeptPanel,
} from "../files/files-kept-panel";

const panel = (query: string, content = "words"): KeptPanel => ({
  listings: new Map([["", []]]),
  text: { path: "a.txt", name: "a.txt", kind: "text", content, truncated: false, version: "1" },
  query,
  outline: false,
  hits: null,
});

it("finds a panel for the same person, workspace and files only", () => {
  const key = keptPanelKey("ida", "0:0", "files-a");
  keepPanel(key, panel("boat"));
  expect(readKeptPanel(keptPanelKey("ida", "0:0", "files-a"))?.query).toBe("boat");
  for (const other of [
    keptPanelKey("bo", "0:0", "files-a"),
    keptPanelKey("ida", "0:1", "files-a"),
    keptPanelKey("ida", "0:0", "files-b"),
    null,
  ])
    expect(readKeptPanel(other)).toBeNull();
  forgetPanel(key);
  expect(readKeptPanel(key)).toBeNull();
});

it("keeps the six used last", () => {
  const key = (n: number) => keptPanelKey("ida", "0:0", `files-${n}`);
  for (let n = 0; n < 6; n += 1) keepPanel(key(n), panel(String(n)));
  keepPanel(key(0), panel("again"));
  keepPanel(key(6), panel("6"));
  expect(readKeptPanel(key(1))).toBeNull();
  const kept = [0, 2, 3, 4, 5, 6].map((n) => readKeptPanel(key(n))?.query);
  expect(kept).toEqual(["again", "2", "3", "4", "5", "6"]);
});

it("does not hold a long text", () => {
  const key = keptPanelKey("ida", "0:0", "long");
  keepPanel(key, panel("boat", "x".repeat(256 * 1024 + 1)));
  expect(readKeptPanel(key)).toMatchObject({ query: "boat", text: null });
});

it("keeps how far the list was scrolled", () => {
  const key = keptPanelKey("ida", "0:0", "scrolled");
  keepPast(key, 12.5);
  expect(readKeptPanel(key)).toBeNull();
  keepPanel(key, panel("boat"));
  expect(readKeptPanel(key)?.past).toBe(0);
  keepPast(key, 12.5);
  keepPanel(key, panel("harbour"));
  expect(readKeptPanel(key)).toMatchObject({ query: "harbour", past: 12.5 });
});
