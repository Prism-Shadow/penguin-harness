/**
 * createAgentConfigRefresher: how the open conversation re-reads its Agent's config on window
 * focus without re-rendering the chat to start the read.
 *
 * - Given a read in flight, when the window is focused again, then no second read starts and
 *   the one answer is applied once.
 * - Given a read in flight, when the page forces a refresh after writing the config, then a new
 *   read starts and the older answer, arriving last, is dropped rather than applied.
 * - Given a failed read, when the window is focused again, then a new read starts and nothing
 *   was applied for the failure.
 * - Given a disposed refresher (Agent switch, unmount), when its read answers, then nothing is
 *   applied, and later refreshes start no read.
 */
import { describe, expect, it } from "vitest";
import { createAgentConfigRefresher } from "@prismshadow/penguin-library-session/web/chat/agent-config-refresh";

/** A read the test answers by hand, in any order. */
function manualReads<T>() {
  const pending: { resolve: (v: T) => void; reject: (e: unknown) => void }[] = [];
  const read = () =>
    new Promise<T>((resolve, reject) => {
      pending.push({ resolve, reject });
    });
  return { read, pending };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("createAgentConfigRefresher", () => {
  it("a focus during a read joins it: one read, one apply", async () => {
    const { read, pending } = manualReads<string>();
    const applied: string[] = [];
    const r = createAgentConfigRefresher(read, (v) => applied.push(v));
    r.refresh();
    r.refresh();
    r.refresh();
    expect(pending).toHaveLength(1);
    pending[0]!.resolve("high");
    await settle();
    expect(applied).toEqual(["high"]);
    // Once it has answered, the next focus reads again.
    r.refresh();
    expect(pending).toHaveLength(2);
  });

  it("a forced refresh supersedes the read in flight; the stale answer never lands", async () => {
    const { read, pending } = manualReads<number>();
    const applied: number[] = [];
    const r = createAgentConfigRefresher(read, (v) => applied.push(v));
    r.refresh();
    r.refresh(true);
    expect(pending).toHaveLength(2);
    pending[1]!.resolve(64_000);
    pending[0]!.resolve(200_000);
    await settle();
    expect(applied).toEqual([64_000]);
  });

  it("a failed read applies nothing, is told, and does not block the next focus", async () => {
    const { read, pending } = manualReads<string>();
    const applied: string[] = [];
    let failed = 0;
    const r = createAgentConfigRefresher(
      read,
      (v) => applied.push(v),
      () => failed++,
    );
    r.refresh();
    pending[0]!.reject(new Error("offline"));
    await settle();
    expect(applied).toEqual([]);
    expect(failed).toBe(1);
    r.refresh();
    expect(pending).toHaveLength(2);
  });

  it("after dispose an answer is dropped and no new read starts", async () => {
    const { read, pending } = manualReads<string>();
    const applied: string[] = [];
    const r = createAgentConfigRefresher(read, (v) => applied.push(v));
    r.refresh();
    r.dispose();
    pending[0]!.resolve("low");
    await settle();
    r.refresh(true);
    expect(applied).toEqual([]);
    expect(pending).toHaveLength(1);
  });
});
