// @vitest-environment jsdom
/**
 * The sentence of a wait (body/transcript-parts.tsx, CountdownText) while its seconds count down.
 *
 * - Given 10 s that become 9, the figure keeps no room of its own: the words after it close up. The
 *   digit's room goes to the sentence's end, where the presses of a retry row begin.
 */
import { createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { CountdownText } from "@prismshadow/penguin-library-session/web/chat/body/transcript-parts";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
});

it("keeps the room of a second digit after the sentence, not beside the figure", async () => {
  const end = Date.parse("2026-10-26T09:00:23.000Z");
  vi.useFakeTimers({ now: end - 10_000 });
  const line = (seconds: number) =>
    h(CountdownText, {
      sentence: (left) => `第 3 次尝试将在 ${left} 秒后开始。`,
      seconds,
      wait: end,
    });
  const { container, rerender } = await mount(line(10));
  const room = () => {
    const words = container.querySelector<HTMLElement>("[data-retry-countdown]")!;
    return [words.style.paddingInlineEnd, words.querySelector("time")!.style.minWidth];
  };
  expect(room()).toEqual(["", "0px"]);
  vi.setSystemTime(end - 9_000);
  await rerender(line(9));
  expect(room()).toEqual(["1ch", "0px"]);
});
