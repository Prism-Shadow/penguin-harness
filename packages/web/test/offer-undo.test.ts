/**
 * @vitest-environment jsdom
 *
 * The line that offers to undo (lib/offer-undo.tsx): one at a time, by its button or by the `undo`
 * shortcut, which a text field with something of its own to undo keeps for itself.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@prismshadow/penguin-kit";

import { kitLayerOpen } from "../src/lib/kit-layers";
import { offerUndo } from "../src/lib/offer-undo";
import { setShortcutBlocker } from "../src/lib/shortcuts/dispatcher";
import { currentPlatform } from "../src/lib/shortcuts/platform";
import { S } from "../src/lib/strings";
import { mount, settle, unmountAll } from "./helpers/dom";

const toastApiError = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/toast-api-error", () => ({ toastApiError }));

const button = () =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].filter((b) =>
    b.textContent?.startsWith(S.common.undo),
  );
const mod = currentPlatform() === "mac" ? "metaKey" : "ctrlKey";
const press = async (init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent("keydown", {
    key: "z",
    code: "KeyZ",
    [mod]: true,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  await act(async () => void (document.activeElement ?? document.body).dispatchEvent(e));
  return e;
};
const say = async (text: string, undo: () => void | Promise<unknown>) => {
  await act(async () => offerUndo(text, undo));
  await settle();
};

beforeEach(async () => {
  await mount(h(Toaster));
});
afterEach(async () => {
  // Whatever is still offered goes with its test.
  await press();
  await unmountAll();
  toastApiError.mockClear();
});

describe("offerUndo", () => {
  it("says what happened and undoes it once", async () => {
    const undo = vi.fn();
    await say("Archived one chat.", undo);
    expect(document.body.textContent).toContain("Archived one chat.");
    await act(async () => button()[0]!.click());
    await press();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("undoes what was done in a row in a row, one line at a time", async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    await say("First.", first);
    await say("Second.", second);
    expect(button()).toHaveLength(1);
    expect(document.body.textContent).not.toContain("First.");
    await press();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    expect(button()).toHaveLength(1);
    expect(document.body.textContent).toContain("First.");
    expect(document.body.textContent).not.toContain("Second.");
    await press();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect((await press()).defaultPrevented).toBe(false);
  });

  it("withdraws what did not happen, and leaves the one before it", async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    await say("First.", first);
    let withdraw = () => {};
    await act(async () => void (withdraw = offerUndo("Second.", second)));
    await act(async () => withdraw());
    await settle();
    expect(document.body.textContent).toContain("First.");
    expect(document.body.textContent).not.toContain("Second.");
    await press();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    // Withdrawn once more, it takes nothing of a later offer away.
    await say("Third.", vi.fn());
    await act(async () => withdraw());
    expect(document.body.textContent).toContain("Third.");
  });

  describe("with a line that comes later", () => {
    const [first, second] = [vi.fn(), vi.fn()];
    let withdraw = () => {};
    beforeEach(async () => {
      first.mockClear();
      second.mockClear();
      await say("First.", first);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      act(() => void (withdraw = offerUndo("Second.", second, { after: 300 })));
      expect(document.body.textContent).toContain("First.");
    });
    afterEach(() => void vi.useRealTimers());

    it("undoes the newest at once by the shortcut, and leaves the one before it", async () => {
      await press();
      expect(second).toHaveBeenCalledTimes(1);
      expect(first).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTime(1000));
      expect(document.body.textContent).toContain("First.");
      expect(document.body.textContent).not.toContain("Second.");
    });

    it("draws it with the next press, so the button undoes the newest too", async () => {
      await act(async () => {
        button()[0]!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      });
      expect(document.body.textContent).toContain("Second.");
      await act(async () => button()[0]!.click());
      expect(second).toHaveBeenCalledTimes(1);
      expect(first).not.toHaveBeenCalled();
    });

    it("draws it by itself, once, and undoes a still later offer before it", async () => {
      await act(async () => vi.advanceTimersByTime(300));
      expect(document.body.textContent).toContain("Second.");
      const third = vi.fn();
      await act(async () => void offerUndo("Third.", third));
      await press();
      await press();
      expect([third, second, first].map((undo) => undo.mock.calls.length)).toEqual([1, 1, 0]);
    });

    it("never draws one withdrawn before its line came", async () => {
      await act(async () => withdraw());
      await act(async () => vi.advanceTimersByTime(1000));
      expect(document.body.textContent).toContain("First.");
      expect(document.body.textContent).not.toContain("Second.");
      await press();
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).not.toHaveBeenCalled();
    });
  });

  it("ends them all with the line", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const [first, second] = [vi.fn(), vi.fn()];
    act(() => offerUndo("First.", first));
    act(() => offerUndo("Second.", second));
    await act(async () => vi.advanceTimersByTime(11_000));
    vi.useRealTimers();
    expect((await press()).defaultPrevented).toBe(false);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });

  it("leaves the shortcut to a field with text in it, and to the page once nothing is offered", async () => {
    const undo = vi.fn();
    await say("Archived.", undo);
    const field = document.body.appendChild(document.createElement("textarea"));
    field.value = "half a sentence";
    field.focus();
    expect((await press()).defaultPrevented).toBe(false);
    expect((await press({ shiftKey: true })).defaultPrevented).toBe(false);
    expect(undo).not.toHaveBeenCalled();
    field.value = "";
    expect((await press()).defaultPrevented).toBe(true);
    expect(undo).toHaveBeenCalledTimes(1);
    expect((await press()).defaultPrevented).toBe(false);
    field.remove();
  });

  it("leaves the shortcut to a field emptied since the line came, not to one emptied before", async () => {
    const undo = vi.fn();
    const field = document.body.appendChild(document.createElement("textarea"));
    const empty = () =>
      act(async () => {
        field.value = "";
        field.dispatchEvent(new InputEvent("input", { bubbles: true }));
      });
    field.focus();
    await say("Archived.", undo);
    await empty();
    expect((await press()).defaultPrevented).toBe(false);
    expect(undo).not.toHaveBeenCalled();
    await say("Archived.", undo);
    expect((await press()).defaultPrevented).toBe(true);
    expect(undo).toHaveBeenCalledTimes(1);
    field.remove();
  });

  it("takes the shortcut in an open popover, not behind a dialog or a menu", async () => {
    // As the app sets it (main.tsx).
    setShortcutBlocker(() => kitLayerOpen());
    const undo = vi.fn();
    await say("Hidden.", undo);
    const layer = document.body.appendChild(document.createElement("div"));
    layer.setAttribute("data-open", "");
    for (const [slot, role] of [
      ["dialog-content", "dialog"],
      ["sheet-content", "dialog"],
      ["alert-dialog-content", "alertdialog"],
      ["dropdown-menu-content", "menu"],
      ["select-content", "listbox"],
    ] as const) {
      layer.dataset.slot = slot;
      layer.setAttribute("role", role);
      expect((await press()).defaultPrevented, slot).toBe(false);
    }
    expect(undo).not.toHaveBeenCalled();
    layer.dataset.slot = "popover-content";
    layer.setAttribute("role", "dialog");
    await press();
    expect(undo).toHaveBeenCalledTimes(1);
    layer.remove();
    setShortcutBlocker(null);
  });

  it("reports an undo that failed", async () => {
    const failure = new Error("offline");
    await say("Archived.", () => Promise.reject(failure));
    await press();
    await settle();
    expect(toastApiError).toHaveBeenCalledWith(failure);
  });
});
