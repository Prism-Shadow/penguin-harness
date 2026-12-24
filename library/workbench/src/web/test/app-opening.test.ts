// @vitest-environment jsdom
/**
 * An app that is opening (workbenches/app-opening.tsx): nothing in the first second, a mark after it,
 * and the words only after three, in room that was theirs from the start.
 */
import { act, createElement as h } from "react";
import { LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { afterEach, expect, it, vi } from "vitest";
import { AppOpening } from "../workbenches/app-opening";

afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
});

it("shows a mark after a second and words after three", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await mount(h(LocaleProvider, null, h(AppOpening)));
  const words = [...document.querySelectorAll("[role=status]")].find(
    (one) => one.textContent === S.workbenches.preparingPage,
  )!;
  const mark = document.querySelector("svg")!;
  const shown = (one: Element) => one.closest(".invisible") === null;
  const after = async (ms: number) => {
    await act(async () => void vi.advanceTimersByTime(ms));
    return [shown(mark), shown(words)];
  };
  expect(await after(900)).toEqual([false, false]);
  expect(await after(200)).toEqual([true, false]);
  expect(await after(1_800)).toEqual([true, false]);
  expect(await after(200)).toEqual([true, true]);
});
