/**
 * @vitest-environment jsdom
 *
 * The state a conversation's marks show (lib/lasting-mark.ts). Between two questions, and between
 * a run and the message that waited for it, they showed for a few frames what was not to last.
 */
import { act, createElement as h, useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { END_LASTS_MS, URGENCY, useLastingMark } from "../src/lib/lasting-mark";
import { WAIT_LASTS_MS } from "../src/lib/lasting-wait";
import { mount, unmountAll } from "./helpers/dom";

type State = "asks" | "runs" | "compacts" | "unread" | "none";
const URGENCIES = {
  asks: URGENCY.answer,
  runs: URGENCY.patience,
  compacts: URGENCY.patience,
  unread: URGENCY.nothing,
  none: URGENCY.nothing,
};

/** What the page showed, one entry per change. */
let film: State[] = [];
function Mark({ now }: { now: State }) {
  const state = useLastingMark(now, (s) => URGENCIES[s]);
  useLayoutEffect(() => {
    if (film.at(-1) !== state) film.push(state);
  });
  return null;
}
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
async function start(first: State) {
  const view = await mount(h(Mark, { now: first }));
  return async (...states: [State, number][]) => {
    for (const [now, ms] of states) {
      await view.rerender(h(Mark, { now }));
      await pass(ms);
    }
  };
}

beforeEach(() => {
  film = [];
  vi.useFakeTimers();
});
afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
});

describe("useLastingMark", () => {
  it("is one wait over several answers, and one run over a message that waited", async () => {
    const show = await start("runs");
    await show(["asks", 700], ["runs", 160], ["asks", 700], ["runs", 90], ["asks", 700]);
    expect(film).toEqual(["runs", "asks"]);
    await show(["runs", 1100], ["unread", 85], ["runs", 1100]);
    expect(film).toEqual(["runs", "asks", "runs"]);
  });

  it("waits on over an allowed command of 600 ms, and shows the run of one that takes 1.5 s", async () => {
    const show = await start("asks");
    await show(["runs", 600], ["asks", 700]);
    expect(film).toEqual(["asks"]);
    await show(["runs", 999]);
    expect(film).toEqual(["asks"]);
    await show(["runs", 1]);
    expect(film).toEqual(["asks", "runs"]);
    await show(["runs", 500], ["asks", 0]);
    expect(film).toEqual(["asks", "runs", "asks"]);
  });

  it("goes from the last answer to the result, not over a run that was over soon", async () => {
    for (const ran of [5, 600]) {
      film = [];
      const show = await start("asks");
      await show(["runs", ran], ["unread", END_LASTS_MS - 1]);
      expect(film).toEqual(["asks"]);
      await show(["unread", 1]);
      expect(film).toEqual(["asks", "unread"]);
      await unmountAll();
    }
  });

  it("counts anew for a run that ends in the very frame its mark came", async () => {
    function Run({ from }: { from: State }) {
      const [now, setNow] = useState(from);
      const state = useLastingMark(now, (s) => URGENCIES[s]);
      useLayoutEffect(() => setNow(from), [from]);
      useLayoutEffect(() => {
        if (film.at(-1) !== state) film.push(state);
        if (state === "runs") setNow("none");
      });
      return null;
    }
    const view = await mount(h(Run, { from: "asks" }));
    await view.rerender(h(Run, { from: "runs" }));
    await pass(WAIT_LASTS_MS);
    await pass(END_LASTS_MS);
    expect(film).toEqual(["asks", "runs", "none"]);
  });

  it("says a run is over a moment after it is", async () => {
    const show = await start("runs");
    await show(["unread", END_LASTS_MS - 1]);
    expect(film).toEqual(["runs"]);
    await show(["unread", 1]);
    expect(film).toEqual(["runs", "unread"]);
  });

  it("shows a question, a start and what is as urgent from the same render", async () => {
    const show = await start("none");
    await show(["runs", 0], ["compacts", 0], ["runs", 0], ["asks", 0]);
    expect(film).toEqual(["none", "runs", "compacts", "runs", "asks"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("takes away at once what the person has read", async () => {
    const show = await start("unread");
    await show(["none", 0]);
    expect(film).toEqual(["unread", "none"]);
  });

  it("holds each time anew, also when nothing was drawn in between", async () => {
    const show = await start("asks");
    await show(["runs", WAIT_LASTS_MS], ["none", END_LASTS_MS - 1]);
    expect(film).toEqual(["asks", "runs"]);
    await show(["none", 1]);
    expect(film).toEqual(["asks", "runs", "none"]);
  });
});
