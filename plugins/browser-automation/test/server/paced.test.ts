/**
 * Paced input: steps go out on the plan's rhythm whatever the link's round trip. Pipelined steps
 * (pointer moves, wheel steps) do not wait for each reply, so a slow link costs one round trip,
 * not one per step; awaited steps (keystrokes) wait, so a refused one is not followed by more.
 */
import { describe, expect, it } from "vitest";
import { sendPaced, sendPipelined } from "../../src/server/paced.js";

/** A clock that only moves when slept on, and a link whose every reply takes `rttMs`. */
function slowLink(rttMs: number, refuse?: number) {
  let now = 0;
  const pending: { at: number; settle: () => void }[] = [];
  const sentAt: number[] = [];
  const clock = {
    now: () => new Date(now),
    sleep: async (ms: number) => {
      now += ms;
      for (const p of pending.filter((p) => p.at <= now)) p.settle();
    },
  };
  const send = (step: { id: number }) => {
    sentAt.push(now);
    return new Promise<void>((resolve, reject) => {
      const settle = () => (step.id === refuse ? reject(new Error("refused")) : resolve());
      if (rttMs === 0) settle();
      else pending.push({ at: now + rttMs, settle });
    });
  };
  const drain = async () => {
    // Replies still in flight once the last step is out arrive one round trip later.
    await clock.sleep(rttMs);
  };
  return { clock, send, sentAt, drain };
}

const steps = (n: number, delayMs: number) =>
  Array.from({ length: n }, (_, id) => ({ id, delayMs: id === 0 ? 0 : delayMs }));

describe("pipelined steps", () => {
  it("go out on the plan's rhythm over a link slower than the steps", async () => {
    const link = slowLink(50);
    const done = sendPipelined(steps(5, 20), link.send, link.clock);
    while (link.sentAt.length < 5) await Promise.resolve();
    // Every step went out before any reply came back.
    await link.drain();
    await done;
    expect(link.sentAt).toEqual([0, 20, 40, 60, 80]);
  });

  it("rethrow the first refusal, and send nothing after it is known", async () => {
    const link = slowLink(0, 1);
    await expect(sendPipelined(steps(4, 10), link.send, link.clock)).rejects.toThrow("refused");
    expect(link.sentAt).toEqual([0, 10]);
  });
});

describe("awaited steps", () => {
  it("wait for each reply, so a refused one is the last sent", async () => {
    const link = slowLink(0, 1);
    await expect(sendPaced(steps(4, 10), link.send, link.clock)).rejects.toThrow("refused");
    expect(link.sentAt).toEqual([0, 10]);
  });
});
