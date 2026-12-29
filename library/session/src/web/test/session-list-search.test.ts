// @vitest-environment jsdom
/**
 * The list's search as it asks the servers (session-list/main-sidebar-search.tsx).
 *
 * - A query that changed drops the answer to the one before it.
 * - A server that did not answer is named and asked again, and settles no other query.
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
