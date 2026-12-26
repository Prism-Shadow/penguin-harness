// @vitest-environment jsdom
/**
 * The list's search as it asks the servers (session-list/main-sidebar-search.tsx):
 *
 * - It asks once the typing pauses, not at each key, and not before the list itself is in.
 * - Until every server answered it says it is asking, so "no matches" is never said too early.
 * - A longer query whose words hold an answered one asks nothing: its rows are already here. An
 *   answer with a server missing settles only its own query.
 * - A query that changed drops the answer to the one before it.
 * - Trying again asks the same query again; closing the search lets go of what it brought in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { searchAnswer, useMainSidebarSearch } from "../session-list/main-sidebar-search";

type Scope = Parameters<typeof useMainSidebarSearch>[0];
type State = ReturnType<typeof useMainSidebarSearch>;

const endSearch = vi.fn();
/** One entry per ask still waiting for its answer. */
let asks: { query: string; signal: AbortSignal; answer: (missing: (string | null)[]) => void }[];
const searchFor = (query: string, signal: AbortSignal) =>
  new Promise((resolve) => {
    asks.push({ query, signal, answer: (missing) => resolve({ missing }) });
  });

let state: State;
const Probe = (props: { query: string; loading?: boolean }) => {
  state = useMainSidebarSearch({
    searchQuery: props.query,
    currentProjectId: "p",
    loading: props.loading ?? false,
    machineIds: NO_MACHINES,
    searchFor,
    endSearch,
  } as unknown as Scope);
  return null;
};
const NO_MACHINES: string[] = [];
const pause = () => act(async () => void (await vi.advanceTimersByTimeAsync(200)));
const answer = (i: number, missing: (string | null)[] = []) =>
  act(async () => asks[i]!.answer(missing));

beforeEach(() => {
  vi.useFakeTimers();
  asks = [];
  endSearch.mockClear();
});
afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
});

describe("useMainSidebarSearch", () => {
  it("asks once the typing pauses, and says it is asking until the answer is in", async () => {
    const view = await mount(h(Probe, { query: "h" }));
    await view.rerender(h(Probe, { query: "ha" }));
    await view.rerender(h(Probe, { query: "Har " }));
    expect(state.searchAsking).toBe(true);
    await pause();
    expect(asks.map((a) => a.query)).toEqual(["har"]);
    expect(state.searchAsking).toBe(true);
    await answer(0);
    expect(state.searchAsking).toBe(false);
    expect(state.searchMissing).toEqual([]);
  });

  it("waits for the list itself", async () => {
    const view = await mount(h(Probe, { query: "har", loading: true }));
    await pause();
    expect(asks).toEqual([]);
    await view.rerender(h(Probe, { query: "har" }));
    await pause();
    expect(asks).toHaveLength(1);
  });

  it("asks nothing for a narrower query, and asks again for another one", async () => {
    const view = await mount(h(Probe, { query: "har" }));
    await pause();
    await answer(0);
    await view.rerender(h(Probe, { query: "harbour" }));
    expect(state.searchAsking).toBe(false);
    await pause();
    expect(asks).toHaveLength(1);
    await view.rerender(h(Probe, { query: "ha" }));
    expect(state.searchAsking).toBe(true);
    await pause();
    expect(asks.map((a) => a.query)).toEqual(["har", "ha"]);
  });

  it("drops the answer to a query that changed", async () => {
    const view = await mount(h(Probe, { query: "har" }));
    await pause();
    await view.rerender(h(Probe, { query: "zoo" }));
    expect(asks[0]!.signal.aborted).toBe(true);
    await answer(0);
    expect(state.searchAsking).toBe(true);
  });

  it("names the servers that did not answer, and asks them again", async () => {
    await mount(h(Probe, { query: "har" }));
    await pause();
    await answer(0, [null, "M1"]);
    expect(state.searchMissing).toEqual([null, "M1"]);
    await act(async () => state.retrySearch());
    expect(state.searchAsking).toBe(true);
    await pause();
    expect(asks.map((a) => a.query)).toEqual(["har", "har"]);
    await answer(1);
    expect(state.searchMissing).toEqual([]);
  });

  it("lets go of what it brought in when it closes", async () => {
    const view = await mount(h(Probe, { query: "har" }));
    await pause();
    await answer(0);
    expect(endSearch).not.toHaveBeenCalled();
    await view.rerender(h(Probe, { query: "" }));
    expect(endSearch).toHaveBeenCalledTimes(1);
    expect(state.searchAsking).toBe(false);
    // Opened again on the same words, it asks again: the rows went.
    await view.rerender(h(Probe, { query: "har" }));
    await pause();
    expect(asks).toHaveLength(2);
  });
});

describe("searchAnswer", () => {
  it("settles a narrower query only when every server answered", () => {
    const whole = { query: "har", asked: "a", missing: [] };
    expect(searchAnswer(whole, "harbour", "a")).toBe(whole);
    expect(searchAnswer(whole, "harbour", "b")).toBeNull();
    const part = { query: "har", asked: "a", missing: [null] };
    expect(searchAnswer(part, "har", "a")).toBe(part);
    expect(searchAnswer(part, "harbour", "a")).toBeNull();
  });
});
