/**
 * fetchStream's body teardown on a stall cut (plugin/registry-fetch.ts):
 *
 * - When the stall watchdog cuts a download, fetchStream settles only after the body's
 *   cancellation has finished, so a caller that fails over to the next address never runs
 *   alongside the teardown of the one it gave up on.
 */
import { describe, expect, it } from "vitest";
import { AddressError, fetchStream } from "../src/registry-fetch.js";

/** Lets every pending timer-free callback run. */
const settleTurns = async (turns = 5) => {
  for (let i = 0; i < turns; i += 1) await new Promise<void>((done) => setImmediate(done));
};

describe("fetchStream, cut by its stall watchdog", () => {
  it("settles only after the body's cancellation has finished", async () => {
    let releaseCancel!: () => void;
    const cancelGate = new Promise<void>((done) => {
      releaseCancel = done;
    });
    let cancelStarted = false;
    let cancelFinished = false;
    const fetchImpl = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            // One chunk, then silence: the watchdog cuts the stream mid-body.
            c.enqueue(new Uint8Array([1, 2, 3]));
          },
          async cancel() {
            cancelStarted = true;
            await cancelGate;
            cancelFinished = true;
          },
        }),
        { status: 200 },
      )) as unknown as typeof fetch;

    let outcome: unknown = null;
    const run = fetchStream(
      "https://assets.example/x.tgz",
      { fetch: fetchImpl, timeoutMs: 60_000, stallMs: 20 },
      () => undefined,
    ).then(
      () => (outcome = "resolved"),
      (err: unknown) => (outcome = err),
    );

    await expect.poll(() => cancelStarted).toBe(true);
    await settleTurns();
    expect(outcome).toBeNull();

    releaseCancel();
    await run;
    expect(cancelFinished).toBe(true);
    expect(outcome).toBeInstanceOf(AddressError);
    expect((outcome as AddressError).message).toContain("without a byte and was cut");
  });
});
