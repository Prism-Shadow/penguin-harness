/**
 * What the screen follows of a store (lib/once-a-frame.ts): the server's changes once a frame,
 * a person's at once.
 *
 * - Several changes gathered before a frame are told once, when it comes; the store itself holds
 *   each of them the moment it is made, in the order it was made.
 * - Any other change is told at once, with what was gathered, and the frame then tells nothing.
 * - In a hidden page nothing is gathered.
 * - A window that is covered is given no frame and does not say so: a timer tells it.
 * - A change that throws is reported to who made it, and the ones around it are told.
 * - Nothing changed: nothing told.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { onceAFrame } from "../src/lib/once-a-frame";

let frames: (() => void)[];
let visibility: DocumentVisibilityState;
const frame = () => {
  for (const run of frames.splice(0)) run();
};

beforeEach(() => {
  vi.useFakeTimers();
  frames = [];
  visibility = "visible";
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames[id - 1] = () => undefined;
  });
  vi.stubGlobal("document", {
    get visibilityState() {
      return visibility;
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A store of words, and what a listener on screen has been told, one entry a time. */
function words() {
  const store = createStore<{ words: string[] }>(() => ({ words: [] }));
  const say = (word: string) => store.setState((s) => ({ words: [...s.words, word] }));
  const { shown, gather } = onceAFrame(store);
  const told: string[] = [];
  const stop = shown.subscribe(() => told.push(shown.getState().words.join(" ")));
  return { store, say, shown, gather, told, stop };
}

describe("onceAFrame", () => {
  it("tells several gathered changes once, when the frame comes, in their order", () => {
    const { store, say, gather, told } = words();
    gather(() => say("one"));
    gather(() => say("two"));
    expect(store.getState().words).toEqual(["one", "two"]);
    expect(told).toEqual([]);
    frame();
    expect(told).toEqual(["one two"]);
    vi.runAllTimers();
    frame();
    expect(told).toEqual(["one two"]);
    gather(() => say("three"));
    frame();
    expect(told).toEqual(["one two", "one two three"]);
  });

  it("tells any other change at once, with what was gathered", () => {
    const { say, gather, told } = words();
    gather(() => say("server"));
    say("person");
    expect(told).toEqual(["server person"]);
    frame();
    vi.runAllTimers();
    expect(told).toEqual(["server person"]);
  });

  it("gathers nothing in a hidden page", () => {
    const { say, gather, told } = words();
    visibility = "hidden";
    gather(() => say("one"));
    gather(() => say("two"));
    expect(told).toEqual(["one", "one two"]);
  });

  it("tells a window that is given no frame", () => {
    const { say, gather, told } = words();
    gather(() => say("one"));
    vi.advanceTimersByTime(100);
    expect(told).toEqual(["one"]);
    frame();
    expect(told).toEqual(["one"]);
  });

  it("a change that throws loses neither the ones before it nor the ones after", () => {
    const { say, gather, told } = words();
    gather(() => say("one"));
    expect(() =>
      gather(() => {
        throw new Error("this one");
      }),
    ).toThrow("this one");
    gather(() => say("two"));
    frame();
    expect(told).toEqual(["one two"]);
    say("person");
    expect(told).toEqual(["one two", "one two person"]);
  });

  it("a change that comes later out of a gathered one is told at once", async () => {
    const { say, gather, told } = words();
    gather(() => void Promise.resolve().then(() => say("answer")));
    await Promise.resolve();
    expect(told).toEqual(["answer"]);
  });

  it("nothing changed tells nothing, and nobody is told after they left", () => {
    const { say, gather, told, stop } = words();
    gather(() => undefined);
    expect(frames).toEqual([]);
    gather(() => say("one"));
    stop();
    frame();
    expect(told).toEqual([]);
  });
});
