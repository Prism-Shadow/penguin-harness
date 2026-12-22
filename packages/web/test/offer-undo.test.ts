/**
 * @vitest-environment jsdom
 *
 * The line that offers to undo (lib/offer-undo.ts): one at a time, by its button or by Cmd+Z.
 */
import { createElement as h } from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@prismshadow/penguin-kit";

import { offerUndo } from "../src/lib/offer-undo";
import { S } from "../src/lib/strings";
import { mount, settle, unmountAll } from "./helpers/dom";

const toastApiError = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/toast-api-error", () => ({ toastApiError }));

const button = () =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
    (b) => b.textContent === S.common.undo,
  );
const press = async (init: KeyboardEventInit, on: Element = document.body) => {
  const e = new KeyboardEvent("keydown", { key: "z", bubbles: true, cancelable: true, ...init });
  await act(async () => void on.dispatchEvent(e));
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
  await press({ metaKey: true });
  await unmountAll();
  toastApiError.mockClear();
});

describe("offerUndo", () => {
  it("says what happened and undoes it once", async () => {
    const undo = vi.fn();
    await say("Archived one chat.", undo);
    expect(document.body.textContent).toContain("Archived one chat.");
    await act(async () => button()[0]!.click());
    await press({ metaKey: true });
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("lets a newer line take the place of the one before it", async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    await say("First.", first);
    await say("Second.", second);
    expect(button()).toHaveLength(1);
    expect(document.body.textContent).not.toContain("First.");
    await press({ ctrlKey: true });
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("leaves Cmd+Z to a text field, and to the page once nothing is offered", async () => {
    const undo = vi.fn();
    await say("Archived.", undo);
    const field = document.body.appendChild(document.createElement("textarea"));
    expect((await press({ metaKey: true }, field)).defaultPrevented).toBe(false);
    expect((await press({ metaKey: true, shiftKey: true })).defaultPrevented).toBe(false);
    expect(undo).not.toHaveBeenCalled();
    field.remove();
    expect((await press({ metaKey: true })).defaultPrevented).toBe(true);
    expect((await press({ metaKey: true })).defaultPrevented).toBe(false);
  });

  it("reports an undo that failed", async () => {
    const failure = new Error("offline");
    await say("Archived.", () => Promise.reject(failure));
    await press({ metaKey: true });
    await settle();
    expect(toastApiError).toHaveBeenCalledWith(failure);
  });
});
