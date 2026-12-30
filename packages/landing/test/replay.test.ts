/** The replay of a recorded run: what is on screen at each point of it. */
import { describe, expect, it } from "vitest";
import { clockText, replayAt, replayLength } from "../src/lib/replay";
import type { Recording } from "../src/lib/replay";

const HOUR = 3_600_000;
const run: Recording = {
  case: "refund-bot",
  lang: "en",
  model: "a-model",
  recordedAt: "2026-01-02T03:04:05.000Z",
  durationMs: HOUR,
  outcome: "improved",
  checked: null,
  messages: [
    { from: "user", at: 0, text: "Please do the task." },
    { from: "agent", at: 5_000, text: "On its way. ".repeat(20) },
    { from: "agent", at: HOUR, text: `Done 😀. ${"The answer. ".repeat(200)}` },
  ],
};
/** Every tenth of a second of the replay. */
const moments = () =>
  Array.from({ length: Math.ceil(replayLength(run) / 100) + 1 }, (_, i) => replayAt(run, i * 100));

describe("replaying a recorded run", () => {
  it("opens on the person's message, whole", () => {
    expect(replayAt(run, 0).messages).toEqual([{ ...run.messages[0], streaming: false }]);
  });

  it("only ever shows words the recording has, in its order", () => {
    for (const { messages } of moments()) {
      messages.forEach((shown, i) => {
        expect(run.messages[i]!.text.startsWith(shown.text)).toBe(true);
        expect(shown.streaming).toBe(shown.text !== run.messages[i]!.text);
      });
    }
  });

  it("shortens an hour's wait to well under a minute, with the run's clock moving through it", () => {
    expect(replayLength(run)).toBeLessThan(60_000);
    const clock = moments().map((frame) => frame.elapsed);
    expect(clock).toEqual([...clock].sort((a, b) => a - b));
    expect(clock.some((ms) => ms > HOUR / 4 && ms < (HOUR * 3) / 4)).toBe(true);
  });

  it("shows the head of an answer as it is written, and does not wait for the part folded away", () => {
    const head = "The conclusion comes first. ".repeat(15);
    const long = `${head}${"Then the details. ".repeat(500)}`;
    const said = (text: string): Recording => ({
      ...run,
      messages: [run.messages[0]!, { from: "agent", at: HOUR, text, answer: [0, text.length] }],
    });
    expect(replayLength(said(long))).toBeLessThan(replayLength(said(head)) + 500);
    const parts = Array.from({ length: 200 }, (_, i) => replayAt(said(long), i * 50).messages[1]);
    expect(parts.some((m) => m && m.text.length > 0 && m.text.length < head.length / 2)).toBe(true);
  });

  it("leaves time to read a card with scores before the next message", () => {
    const card = "<Evolution\n  scores={[]}\n/>";
    const after = (text: string) => {
      const [user, news] = run.messages;
      const messages = [user!, { ...news!, text }, { ...news!, text: "Then." }];
      return replayLength({ ...run, messages });
    };
    expect(after(card) - after("x".repeat(card.length))).toBeGreaterThan(3000);
  });

  it("ends on the whole conversation and stays there", () => {
    for (const t of [replayLength(run), Infinity]) {
      const { messages, elapsed, done } = replayAt(run, t);
      expect(messages.map((m) => m.text)).toEqual(run.messages.map((m) => m.text));
      expect({ elapsed, done }).toEqual({ elapsed: HOUR, done: true });
    }
  });

  it("reads the run's time as a clock", () => {
    expect([clockText(0), clockText(65_400), clockText(HOUR + 125_000)]).toEqual([
      "0:00",
      "1:05",
      "1:02:05",
    ]);
  });
});
