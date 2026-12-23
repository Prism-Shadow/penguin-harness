/**
 * Entering a conversation lists it in the company sidebar's Temporary group once per visit. A
 * reload is the visit the reader was on, so what they closed there stays closed.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const loaded = (type: string, path: string) =>
  vi
    .spyOn(performance, "getEntriesByType")
    .mockReturnValue([{ type, name: `http://localhost:7364${path}` }] as never);

let isReloadedVisit: (path: string) => boolean;

beforeEach(async () => {
  vi.resetModules();
  ({ isReloadedVisit } =
    await import("../../../library/session/src/web/chat/session/reloaded-visit"));
});
afterEach(() => vi.restoreAllMocks());

it("goes on with the visit of the conversation that was reloaded, once", () => {
  loaded("reload", "/chat/session-1?panel=files");
  expect(isReloadedVisit("/chat/session-1")).toBe(true);
  expect(isReloadedVisit("/chat/session-1"), "coming back to it").toBe(false);
});

it("starts a visit of another page than the reloaded one, and of that one after it", () => {
  loaded("reload", "/org/default_project/market/tickets");
  expect(isReloadedVisit("/chat/session-1")).toBe(false);
  expect(isReloadedVisit("/org/default_project/market/tickets")).toBe(false);
});

it("starts a visit where a link opened the page", () => {
  loaded("navigate", "/chat/session-1");
  expect(isReloadedVisit("/chat/session-1")).toBe(false);
});
