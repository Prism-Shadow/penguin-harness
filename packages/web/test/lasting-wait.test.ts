/**
 * @vitest-environment jsdom
 *
 * Whether a run waits for the person, as its marks say it (lib/lasting-wait.ts). Several commands
 * answered one after the other made every mark go from the hourglass to the turning one and back at
 * each answer.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WAIT_LASTS_MS, useLastingWait } from "../src/lib/lasting-wait";
import { mount, unmountAll } from "./helpers/dom";

/** What each render said, and what the page shows now. */
let said: boolean[] = [];
function Mark({ waiting, goingOn }: { waiting: boolean; goingOn: boolean }) {
  const waits = useLastingWait(waiting, goingOn);
  said.push(waits);
  return h("p", null, waits ? "waits" : "goes on");
}
const shown = () => document.querySelector("p")!.textContent;
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

async function start(waiting: boolean, goingOn = true) {
  const view = await mount(h(Mark, { waiting, goingOn }));
  return (next: boolean, on = true) => view.rerender(h(Mark, { waiting: next, goingOn: on }));
}

beforeEach(() => {
  said = [];
  vi.useFakeTimers();
});
afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
});

describe("useLastingWait", () => {
  it("never stops waiting between an answer and the next question", async () => {
    const show = await start(true);
    for (let i = 0; i < 5; i++) {
      await show(false);
      await pass(WAIT_LASTS_MS - 1);
      await show(true);
      await pass(1000);
    }
    expect(new Set(said)).toEqual(new Set([true]));
  });

  it("waits on over an allowed command of 600 ms, and not over one of 1.5 s", async () => {
    const show = await start(true);
    await show(false);
    await pass(600);
    expect(shown()).toBe("waits");
    await show(true);
    await show(false);
    await pass(999);
    expect(shown()).toBe("waits");
    await pass(1);
    expect(shown()).toBe("goes on");
    await pass(500);
    await show(true);
    expect(shown()).toBe("waits");
  });

  it("stops once the run has gone on for a moment, counted from the last answer", async () => {
    const show = await start(true);
    await show(false);
    await pass(200);
    await show(true);
    await show(false);
    await pass(WAIT_LASTS_MS - 1);
    expect(shown()).toBe("waits");
    await pass(1);
    expect(shown()).toBe("goes on");
  });

  it("waits from the render the question comes in", async () => {
    const show = await start(false);
    said = [];
    await show(true);
    expect(shown()).toBe("waits");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is over with the run, from the same render, and doesn't come back with the next", async () => {
    const show = await start(true);
    await show(false, false);
    expect(shown()).toBe("goes on");
    await show(false, true);
    expect(shown()).toBe("goes on");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is over when the run ends just after the answer", async () => {
    const show = await start(true);
    await show(false);
    expect(shown()).toBe("waits");
    await show(false, false);
    expect(shown()).toBe("goes on");
  });
});
