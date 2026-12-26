// @vitest-environment jsdom
/**
 * The harness history (rescue/harness-history-overlay.tsx) when its list cannot be read: the app
 * says so in its own words, the bars that stand for a list on its way are gone with it, and a
 * button beside the words tries again. Escape takes back the roll-back question alone.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { button, click, hasButton, mount, pressEscape, unmountAll } from "./helpers/dom";
import { S } from "../src/lib/strings";

const read = vi.hoisted(() => vi.fn());
vi.mock("../src/api/endpoints", async (original) => ({
  ...(await original<typeof import("../src/api/endpoints")>()),
  getVersionHistory: read,
}));
const { HarnessHistoryOverlay } = await import("../src/rescue/harness-history-overlay");

afterEach(unmountAll);

it("tells a list that cannot be read in the app's words, stops loading, and can try again", async () => {
  read.mockRejectedValueOnce(new TypeError("ENOENT: no such file, open '/srv/x'"));
  read.mockResolvedValueOnce({ entries: [], current: null, lastRollback: null });
  await mount(h(HarnessHistoryOverlay, { open: true, onClose: () => {} }));
  const alert = await vi.waitFor(() => {
    const found = document.querySelector("[role=alert]");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(alert.textContent).not.toContain("ENOENT");
  expect(document.querySelector("[data-slot=skeleton]")).toBeNull();
  await click(button(S.common.retry));
  await vi.waitFor(() => expect(document.body.textContent).toContain(S.harnessHistory.empty));
  expect(document.querySelector("[role=alert]")).toBeNull();
});

it("Escape takes back the question before a roll-back, and only then closes the history", async () => {
  const onClose = vi.fn();
  read.mockResolvedValue({
    entries: [
      {
        id: "v1",
        pushedAt: null,
        source: null,
        ifaces: null,
        rollbackable: true,
        bundles: { platform: "a1", cli: "b1", web: "c1" },
      },
    ],
    current: null,
    lastRollback: null,
  });
  await mount(h(HarnessHistoryOverlay, { open: true, onClose }));
  const t = S.harnessHistory;
  await vi.waitFor(() => expect(hasButton(t.rollback)).toBe(true));
  button(t.rollback).focus();
  await click(button(t.rollback));
  expect(hasButton(t.rollbackYes)).toBe(true);
  await pressEscape();
  expect(hasButton(t.rollbackYes)).toBe(false);
  expect(document.activeElement).toBe(button(t.rollback));
  expect(onClose).not.toHaveBeenCalled();
  await pressEscape();
  expect(onClose).toHaveBeenCalledTimes(1);
});
