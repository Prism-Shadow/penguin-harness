// @vitest-environment jsdom
/**
 * The harness history (rescue/harness-history-overlay.tsx) when its list cannot be read: the app
 * says so in its own words, and the bars that stand for a list on its way are gone with it.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { mount, unmountAll } from "./helpers/dom";

vi.mock("../src/api/endpoints", async (original) => ({
  ...(await original<typeof import("../src/api/endpoints")>()),
  getVersionHistory: () => Promise.reject(new TypeError("ENOENT: no such file, open '/srv/x'")),
}));
const { HarnessHistoryOverlay } = await import("../src/rescue/harness-history-overlay");

afterEach(unmountAll);

it("tells a list that cannot be read in the app's words, and stops loading", async () => {
  await mount(h(HarnessHistoryOverlay, { open: true, onClose: () => {} }));
  const alert = await vi.waitFor(() => {
    const found = document.querySelector("[role=alert]");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(alert.textContent).not.toContain("ENOENT");
  expect(document.querySelector("[data-slot=skeleton]")).toBeNull();
});
