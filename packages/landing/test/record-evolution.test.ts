/** Making a replay from a run's Trace: it leaves things out and changes nothing. */
import { describe, expect, it } from "vitest";
import { missingCheck, parseAcceptance, toRecording } from "../scripts/record-evolution";
import type { EvolveRun } from "../scripts/record-evolution";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 3, minute)).toISOString();
const text = (minute: number, role: string, value: string, extra: object = {}) => ({
  timestamp: at(minute),
  type: "model_msg",
  payload: { type: "text", role, text: value, ...extra },
});
const report = (totals: number[]) =>
  `The answer.\n\n<Evolution\n  phase="done"\n  scores={[{"name":"Total","values":${JSON.stringify(totals)},"max":100,"total":true}]}\n/>`;

const run: EvolveRun = {
  status: "done",
  outcome: "improved",
  session: "s1",
  language: "en",
  request: "Do the task.",
  offered_at: at(10),
  points: [{ total: 60 }, { total: 90 }],
};
const trace = (last = report([60, 90])) => [
  { timestamp: at(0), type: "session_meta", payload: { model_id: "a-model" } },
  text(1, "user", "Hello."),
  text(2, "assistant", "Hello to you."),
  text(10, "user", "Do the task."),
  text(10, "user", "Self-Evolution Mode is on for this message.", { sender: "harness" }),
  {
    timestamp: at(11),
    type: "model_msg",
    payload: { type: "thinking", role: "assistant", thinking: "Hm." },
  },
  { timestamp: at(11), type: "model_msg", payload: { type: "tool_call", role: "assistant" } },
  text(12, "assistant", "**How it will be scored**"),
  { ...text(13, "assistant", "A subagent's own words."), origin: ["s2"] },
  text(40, "assistant", "Two judges are scoring."),
  text(52, "assistant", last),
  text(60, "user", "Thanks."),
];

describe("recording a run", () => {
  it("keeps the visible conversation of the run, word for word, on the run's own clock", () => {
    const recording = toRecording(run, trace(), "refund-bot");
    expect(recording.messages).toEqual([
      { from: "user", at: 0, text: "Do the task." },
      { from: "agent", at: 2 * 60_000, text: "**How it will be scored**" },
      { from: "agent", at: 30 * 60_000, text: "Two judges are scoring." },
      { from: "agent", at: 42 * 60_000, text: report([60, 90]) },
    ]);
    expect(recording).toMatchObject({ model: "a-model", durationMs: 42 * 60_000, checked: null });
  });

  it("records a run that did not improve like any other", () => {
    const back = { ...run, outcome: "rolled_back", points: [{ total: 60 }, { total: 55 }] };
    expect(toRecording(back, trace(report([60, 55])), "fare").outcome).toBe("rolled_back");
    const kept = { ...run, outcome: "kept", points: undefined, review: { score: { total: 100 } } };
    expect(toRecording(kept, trace(report([100])), "fare").outcome).toBe("kept");
  });

  it("says a repeated message once, as a compaction leaves two copies in the Trace", () => {
    const records = trace();
    records.splice(9, 0, text(12, "assistant", "**How it will be scored**"));
    expect(toRecording(run, records, "fare")).toEqual(toRecording(run, trace(), "fare"));
  });

  it("refuses a report whose scores are not the run's", () => {
    expect(() => toRecording(run, trace(report([60, 95])), "fare")).toThrow(/scored \[60,90\]/);
  });

  it("refuses words that would publish where the run took place, and does not edit them", () => {
    const leaky = trace(`Saved to /home/someone/bot.py. ${report([60, 90])}`);
    expect(() => toRecording(run, leaky, "fare")).toThrow("/home/someone/bot.py");
  });

  it("refuses a run that is not finished", () => {
    expect(() => toRecording({ ...run, status: "running" }, trace(), "fare")).toThrow("running");
  });

  it("goes onto the page only checked, and a bot only with its count of check conversations", () => {
    expect(missingCheck("fare", undefined, undefined)).toContain("--checked");
    expect(missingCheck("fare", "by hand", undefined)).toBeUndefined();
    expect(missingCheck("refund-bot", "by script", undefined)).toContain("--acceptance");
    expect(missingCheck("refund-bot", "by script", "10/12")).toBeUndefined();
  });

  it("takes a count that can be true, and no other", () => {
    expect(parseAcceptance("10/12")).toEqual({ passed: 10, total: 12 });
    for (const wrong of ["13/12", "0/0", "ten", "10 of 12"]) {
      expect(() => parseAcceptance(wrong)).toThrow("--acceptance");
    }
  });
});
