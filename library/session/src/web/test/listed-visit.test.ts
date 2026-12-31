// @vitest-environment jsdom
/**
 * A conversation joins the company sidebar's Temporary group once per visit. What the reader closes
 * while they are on it stays closed, over a reload too; what they come to is listed.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const list = vi.fn();
/** The tab loads an address: the module starts anew, what the tab stored stays. */
async function load(type: string, path: string, sessionId: string | null): Promise<void> {
  list.mockClear();
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type }] as never);
  window.history.replaceState(null, "", path);
  vi.resetModules();
  const { useListedVisit } = await import("../chat/session/listed-visit");
  function Page() {
    useListedVisit(sessionId, () => list(sessionId));
    return null;
  }
  await mount(h(Page));
}
/** What a reload leaves: the document goes, and no cleanup has run. */
const stored = () => sessionStorage.getItem("penguin.listedVisit");
const reload = async (path: string, sessionId: string | null) => {
  const kept = stored();
  await unmountAll();
  if (kept !== null) sessionStorage.setItem("penguin.listedVisit", kept);
  await load("reload", path, sessionId);
};

afterEach(async () => {
  await unmountAll();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

it("lists a conversation once while the reader stays, over reloads too", async () => {
  await load("navigate", "/chat/session-1", "session-1");
  expect(list).toHaveBeenCalledTimes(1);
  // Also where a page in one of its panels has the address.
  for (const path of ["/chat/session-1", "/apps?app=board&beside=session-1"]) {
    await reload(path, "session-1");
    expect(list, path).not.toHaveBeenCalled();
  }
});

it("lists one that is come back to", async () => {
  await load("navigate", "/chat/session-1", "session-1");
  await unmountAll();
  expect(stored()).toBeNull();
  await load("reload", "/chat/session-1", "session-1");
  expect(list).toHaveBeenCalledTimes(1);
});

it("starts a visit where an address opened the page", async () => {
  sessionStorage.setItem("penguin.listedVisit", "session-1");
  await load("navigate", "/chat/session-1", "session-1");
  expect(list).toHaveBeenCalledTimes(1);
});

it("does not list the last conversation, shown for a moment on the way to another", async () => {
  await load("navigate", "/chat/session-2", "session-1");
  expect(list).not.toHaveBeenCalled();
});
