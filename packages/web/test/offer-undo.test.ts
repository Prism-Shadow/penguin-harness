/**
 * @vitest-environment jsdom
 *
 * The line that offers to undo (lib/offer-undo.tsx): one at a time, undone by
 * its button.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@prismshadow/penguin-kit";

import { offerUndo } from "../src/lib/offer-undo";
import { S } from "../src/lib/strings";
import { mount, settle, unmountAll } from "./helpers/dom";

const toastApiError = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/toast-api-error", () => ({ toastApiError }));

const button = () =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].filter((b) =>
    b.textContent?.startsWith(S.common.undo),
  );
const press = () => act(async () => button()[0]?.click());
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
    await press();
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
    expect(button()).toHaveLength(0);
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
});
