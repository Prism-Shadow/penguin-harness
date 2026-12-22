// @vitest-environment jsdom
/**
 * An async palette source's read (lib/palette/use-palette-fetch.ts), on fake timers:
 *
 * - nothing is asked until typing pauses for the debounce, and only the last key is asked;
 * - a superseded read is aborted: its signal fires, and its late answer never shows;
 * - while the next answer is on its way the last one stays, marked pending;
 * - a read that failed says so, and is asked for again on demand;
 * - a null key asks nothing and shows nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h, useState } from "react";
import { mount, unmountAll } from "./helpers/dom";
import {
  PALETTE_DEBOUNCE_MS,
  usePaletteFetch,
  type PaletteFetch,
} from "../src/lib/palette/use-palette-fetch";

interface Call {
  key: string;
  signal: AbortSignal;
  resolve: (value: string) => void;
  reject: (reason: Error) => void;
}

let calls: Call[] = [];
const IDLE = { data: null, pending: false, current: true, failed: false, retry: () => undefined };
let seen: PaletteFetch<string> = IDLE;
let setKey: (key: string | null) => void = () => {};

function Probe({ initial }: { initial: string | null }) {
  const [key, set] = useState<string | null>(initial);
  setKey = set;
  seen = usePaletteFetch(
    key,
    (signal) =>
      new Promise<string>((resolve, reject) => {
        calls.push({ key: key!, signal, resolve, reject });
      }),
  );
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  seen = IDLE;
});

afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
});

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

async function answer(call: Call, value: string) {
  await act(async () => {
    call.resolve(value);
    await Promise.resolve();
  });
}

describe("usePaletteFetch", () => {
  it("asks only once typing pauses, and only for the last key", async () => {
    await mount(h(Probe, { initial: "h" }));
    expect(seen.pending).toBe(true);
    await act(async () => setKey("ha"));
    await advance(PALETTE_DEBOUNCE_MS - 1);
    await act(async () => setKey("har"));
    await advance(PALETTE_DEBOUNCE_MS - 1);
    expect(calls).toHaveLength(0);
    await advance(1);
    expect(calls.map((c) => c.key)).toEqual(["har"]);
    await answer(calls[0]!, "rows of har");
    expect(seen).toMatchObject({ data: "rows of har", pending: false, current: true });
  });

  it("aborts a superseded read and never shows its late answer", async () => {
    await mount(h(Probe, { initial: "a" }));
    await advance(PALETTE_DEBOUNCE_MS);
    const first = calls[0]!;
    await act(async () => setKey("ab"));
    expect(first.signal.aborted).toBe(true);
    await answer(first, "rows of a");
    expect(seen.data).toBeNull();
    await advance(PALETTE_DEBOUNCE_MS);
    await answer(calls[1]!, "rows of ab");
    expect(seen).toMatchObject({ data: "rows of ab", pending: false, current: true });
  });

  it("keeps the last answer, marked pending, while the next is on its way", async () => {
    await mount(h(Probe, { initial: "x" }));
    await advance(PALETTE_DEBOUNCE_MS);
    await answer(calls[0]!, "rows of x");
    await act(async () => setKey("xy"));
    expect(seen).toMatchObject({ data: "rows of x", pending: true, current: false });
    await advance(PALETTE_DEBOUNCE_MS);
    await answer(calls[1]!, "rows of xy");
    expect(seen).toMatchObject({ data: "rows of xy", pending: false, current: true });
  });

  it("says that a read failed, and asks again when told to", async () => {
    await mount(h(Probe, { initial: "x" }));
    await advance(PALETTE_DEBOUNCE_MS);
    await act(async () => calls[0]!.reject(new Error("500")));
    expect(seen).toMatchObject({ data: null, pending: false, current: false, failed: true });
    await act(async () => seen.retry());
    expect(seen).toMatchObject({ pending: true, failed: false });
    await advance(PALETTE_DEBOUNCE_MS);
    expect(calls.map((c) => c.key)).toEqual(["x", "x"]);
    await answer(calls[1]!, "rows of x");
    expect(seen).toMatchObject({ data: "rows of x", pending: false, current: true, failed: false });
  });

  it("asks nothing and shows nothing for a null key", async () => {
    await mount(h(Probe, { initial: "x" }));
    await advance(PALETTE_DEBOUNCE_MS);
    await answer(calls[0]!, "rows of x");
    await act(async () => setKey(null));
    expect(seen).toMatchObject({ data: null, pending: false, current: true });
    await advance(PALETTE_DEBOUNCE_MS * 4);
    expect(calls).toHaveLength(1);
  });
});
