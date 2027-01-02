/**
 * One thing at a time per machine, by structure: two commands to the same machine run one
 * after the other, two to different machines together. Measured with a child that only
 * sleeps: the lane never looks at what it runs, so the child is Node itself rather than a
 * stub `ssh` — a shell-script stub cannot be executed without a shell on Windows, and the
 * lane is the same code there.
 */
import { describe, expect, it, vi } from "vitest";
import { run } from "@prismshadow/penguin-library-machine/transport/exec";
import { inLane } from "@prismshadow/penguin-library-machine/transport/lane";

describe("the per-machine lane", () => {
  it("removes idle addresses after successful and failed work", async () => {
    const remove = vi.spyOn(Map.prototype, "delete");
    try {
      await expect(inLane("ssh:lane-cleanup-success", async () => "done")).resolves.toBe("done");
      await expect(
        inLane("ssh:lane-cleanup-failure", async () => {
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");

      expect(remove).toHaveBeenCalledWith("ssh:lane-cleanup-success");
      expect(remove).toHaveBeenCalledWith("ssh:lane-cleanup-failure");
    } finally {
      remove.mockRestore();
    }
  });

  it("keeps newer same-address work queued when an older operation settles", async () => {
    const address = "ssh:lane-queued";
    const firstGate = Promise.withResolvers<void>();
    const secondGate = Promise.withResolvers<void>();
    const first = inLane(address, () => firstGate.promise);
    const second = inLane(address, () => secondGate.promise);
    firstGate.resolve();
    await first;

    const thirdWork = vi.fn(async () => "third");
    const third = inLane(address, thirdWork);
    try {
      await expect(inLane("ssh:lane-independent", async () => "independent")).resolves.toBe(
        "independent",
      );
      expect(thirdWork).not.toHaveBeenCalled();
    } finally {
      secondGate.resolve();
      await second;
      await third;
    }
    expect(thirdWork).toHaveBeenCalledTimes(1);
  });

  it("serialises commands to one machine and lets different machines proceed together", async () => {
    const sleep = (address: string) =>
      inLane(address, () => run(process.execPath, ["-e", "setTimeout(() => {}, 200)"]));
    // Warm the child's start-up, so the bounds below measure the lane rather than a cold
    // Node on a slow runner.
    await sleep("ssh:warm-up");

    // Both bounds are relative to one child's measured time, so a slow runner's start-up
    // moves them together instead of failing an absolute floor.
    let started = Date.now();
    await sleep("ssh:nas");
    const alone = Date.now() - started;

    started = Date.now();
    await Promise.all([sleep("ssh:nas"), sleep("ssh:nas")]);
    const serial = Date.now() - started;
    // Serialised means a second child's time after the first: at least its 200 ms sleep on top
    // of one child's, less scheduling noise.
    expect(serial).toBeGreaterThanOrEqual(alone + 150);

    started = Date.now();
    await Promise.all([sleep("ssh:nas"), sleep("ssh:build-box")]);
    const together = Date.now() - started;
    // Together means one child's time plus scheduling noise, not two children's time.
    expect(together).toBeLessThan(alone + 180);
  });

  it("a failure does not stall the lane behind it", async () => {
    await expect(
      inLane("ssh:nas", async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await inLane("ssh:nas", async () => "next")).toBe("next");
  });
});
