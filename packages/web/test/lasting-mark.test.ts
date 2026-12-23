/**
 * @vitest-environment jsdom
 *
 * The state a conversation's marks show (lib/lasting-mark.ts). Between two questions, and between
 * a run and the message that waited for it, they showed for a few frames what was not to last.
 */
import { act, createElement as h, useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useLastingMark } from "../src/lib/lasting-mark";
import { WAIT_LASTS_MS } from "../src/lib/lasting-wait";
import { mount, unmountAll } from "./helpers/dom";

type State = "asks" | "runs" | "compacts" | "unread" | "none";
const URGENCY = { asks: 2, runs: 1, compacts: 1, unread: 0, none: 0 };

/** What the page showed, one entry per change. */
let film: State[] = [];
function Mark({ now }: { now: State }) {
  const state = useLastingMark(now, (s) => URGENCY[s]);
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
    await show(["runs", 900], ["unread", 85], ["runs", 900]);
    expect(film).toEqual(["runs", "asks", "runs"]);
  });

  it("goes from the last answer to the result, not over a run that was over at once", async () => {
    const show = await start("asks");
    await show(["runs", 5], ["unread", WAIT_LASTS_MS - 6]);
    expect(film).toEqual(["asks"]);
    await show(["unread", 1]);
    expect(film).toEqual(["asks", "unread"]);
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
    await show(["runs", WAIT_LASTS_MS], ["none", WAIT_LASTS_MS - 1]);
    expect(film).toEqual(["asks", "runs"]);
    await show(["none", 1]);
    expect(film).toEqual(["asks", "runs", "none"]);
  });
});
