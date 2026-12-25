/**
 * A conversation joins the company sidebar's Temporary group once per visit. What the reader closes
 * while they are on it stays closed, over a reload too; what they come to is listed.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type * as ListedVisit from "../chat/session/listed-visit";

const stored = new Map<string, string>();
let page: typeof ListedVisit;

/** The tab loads an address: the module starts anew, what the tab stored stays. */
async function load(type: string, path: string): Promise<void> {
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([
    { type, name: `http://localhost:7364${path}` },
  ] as never);
  vi.resetModules();
  page = await import("../chat/session/listed-visit");
}
const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

beforeEach(() => {
  stored.clear();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("lists a conversation once while the reader stays, and over reloads", async () => {
  await load("navigate", "/chat/s1");
  page.stayOn("s1");
  expect([page.startsVisit("s1"), page.startsVisit("s1")]).toEqual([true, false]);
  for (const path of [
    "/chat/s1",
    "/chat/s1?panel=files",
    // A page in one of its panels has the address.
    "/apps?app=default_agent%2Fboard&beside=s1",
    "/session-tools/files?session=s1",
  ]) {
    await load("reload", path);
    page.stayOn("s1");
    expect(page.startsVisit("s1"), path).toBe(false);
  }
});

it("lists one that was reloaded before it had loaded", async () => {
  await load("navigate", "/chat/s1");
  page.stayOn("s1");
  await load("reload", "/chat/s1");
  expect(page.startsVisit("s1")).toBe(true);
});

it("lists one closed earlier in the tab, opened by its address and reloaded early", async () => {
  await load("navigate", "/chat/s1");
  page.startsVisit("s1");
  await load("navigate", "/chat/s1");
  await load("reload", "/chat/s1");
  expect(page.startsVisit("s1")).toBe(true);
});

it("lists one that is come back to", async () => {
  await load("navigate", "/chat/s1");
  const left = page.stayOn("s1");
  page.startsVisit("s1");
  left();
  await settle();
  page.stayOn("s1");
  expect(page.startsVisit("s1")).toBe(true);
});

it("lists one that was reloaded, left before it had loaded, and come back to", async () => {
  await load("navigate", "/chat/s1");
  page.stayOn("s1");
  page.startsVisit("s1");
  await load("reload", "/chat/s1");
  page.stayOn("s1")();
  await settle();
  page.stayOn("s1");
  expect(page.startsVisit("s1")).toBe(true);
});

it("goes on where the page is only built anew", async () => {
  await load("navigate", "/chat/s1");
  const left = page.stayOn("s1");
  page.startsVisit("s1");
  left();
  page.stayOn("s1");
  await settle();
  expect(page.startsVisit("s1")).toBe(false);
});

it("keeps the visit of the next conversation when the one before goes later", async () => {
  await load("navigate", "/chat/s1");
  const left = page.stayOn("s1");
  page.startsVisit("s1");
  page.stayOn("s2");
  expect(page.startsVisit("s2")).toBe(true);
  left();
  await settle();
  expect(page.startsVisit("s2")).toBe(false);
  expect(page.startsVisit("s1")).toBe(true);
});

it("starts a visit where an address opened the page, or another page was reloaded since", async () => {
  for (const [type, path] of [
    ["navigate", "/chat/s1"],
    ["reload", "/settings"],
    ["reload", "/chat/s10"],
    ["reload", "/apps?beside=s10"],
    ["reload", "/session-tools/files?session=s1&beside=s2"],
  ] as const) {
    stored.set("penguin.listedVisit", "s1");
    await load(type, path);
    expect(page.startsVisit("s1"), `${type} ${path}`).toBe(true);
  }
});

it("lists without storage", async () => {
  vi.stubGlobal("sessionStorage", undefined);
  await load("navigate", "/chat/s1");
  expect([page.startsVisit("s1"), page.startsVisit("s1")]).toEqual([true, false]);
});
