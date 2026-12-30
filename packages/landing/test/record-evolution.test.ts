/** Making a replay from a run's Trace: it leaves things out and changes nothing. */
import { describe, expect, it } from "vitest";
import zhSample from "./fixtures/replay/refund-bot.zh.json";
import { missingCheck, toRecording } from "../scripts/record-evolution";
import type { EvolveRun } from "../scripts/record-evolution";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 3, minute)).toISOString();
const text = (minute: number, role: string, value: string, extra: object = {}) => ({
  timestamp: at(minute),
  type: "model_msg",
  payload: { type: "text", role, text: value, ...extra },
});
/** A card as the plugin writes it. */
const card = (props: Record<string, unknown>) =>
  `<Evolution\n${Object.entries(props)
    .map(
      ([key, v]) =>
        `  ${key}=${typeof v === "string" ? JSON.stringify(v) : `{${JSON.stringify(v)}}`}`,
    )
    .join("\n")}\n/>`;
const scores = (values: number[]) => [{ name: "Total", values, max: 100, total: true }];
const [stays, up] = [
  { from: 1, to: 1 },
  { from: 1, to: 2 },
];
const ANSWERS = { base: "First:\n\n96,000.\n", "round-2": "Better:\n\n60,000.\n" };

const run: EvolveRun = {
  run: "r1",
  status: "done",
  outcome: "improved",
  session: "s1",
  language: "en",
  request: "Do the task.",
  offered_at: at(10),
  agent: up,
  at: 0,
  best: "round-2",
  cases: [
    {
      base: "base",
      first: { score: { total: 60 } },
      rounds: [
        { step: "round-1", from: "base", scored: true, score: { total: 50 } },
        { step: "round-2", from: "base", scored: true, score: { total: 95 } },
      ],
      // Two others scored the first result and the better one again; their points count.
      confirmed: { scores: { base: { total: 62 }, "round-2": { total: 90 } } },
      gain: { step: "round-2" },
    },
  ],
};
const NAMED = { versions: ["First", "Round 1", "Round 2"], best: "Round 2" };
const better = (totals = [62, 50, 90]) =>
  `Better:\n60,000.\n\n**Your result went up.**\n\n${card({ phase: "verify", agent: stays, ...NAMED, scores: scores(totals) })}`;
const version = card({ phase: "done", outcome: "improved", agent: up });
const trace = (...last: string[]) => [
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
  text(20, "assistant", "First:\n\n96,000.\n\nNobody has checked it yet."),
  text(40, "assistant", "Round 2: 60 → 95 points."),
  ...(last.length > 0 ? last : [better(), version]).map((t, i) =>
    text(50 + 10 * i, "assistant", t),
  ),
  text(75, "user", "Thanks."),
];
const record = (records = trace(), of = run) => toRecording(of, records, "fare", ANSWERS);
/** What of a recording is marked as an answer. */
const answers = ({ messages }: ReturnType<typeof record>) =>
  messages.flatMap((m) => (m.answer ? [m.text.slice(...m.answer)] : []));

describe("recording a run", () => {
  it("keeps the visible conversation of the run, word for word, on the run's own clock", () => {
    const recording = record();
    expect(recording.messages.map(({ from, at, text }) => [from, at / 60_000, text])).toEqual([
      ["user", 0, "Do the task."],
      ["agent", 2, "**How it will be scored**"],
      ["agent", 10, "First:\n\n96,000.\n\nNobody has checked it yet."],
      ["agent", 30, "Round 2: 60 → 95 points."],
      ["agent", 40, better()],
      ["agent", 50, version],
    ]);
    expect(recording).toMatchObject({ model: "a-model", durationMs: 50 * 60_000, checked: null });
  });

  it("marks the first answer and the better one, however their lines were broken", () => {
    expect(answers(record())).toEqual(["First:\n\n96,000.", "Better:\n60,000."]);
  });

  it("records a run that did not improve like any other", () => {
    const none = { ...run, outcome: "rolled_back", agent: stays, best: "base" };
    const end = card({
      phase: "done",
      outcome: "rolled_back",
      agent: stays,
      scores: scores([62, 50, 90]),
    });
    const recording = record(trace(`The first result stands.\n\n${end}`), none);
    expect(recording.outcome).toBe("rolled_back");
    expect(answers(recording)).toEqual(["First:\n\n96,000."]);
  });

  it("records a first result that was kept, with the points of the task it was given for", () => {
    const [own, harder] = [
      { first: { score: { total: 100 } } },
      { first: { score: { total: 99 } } },
    ];
    const kept = {
      ...run,
      outcome: "kept",
      agent: stays,
      best: "base",
      at: 1,
      cases: [own, harder],
    };
    const end = card({ phase: "done", outcome: "kept", agent: stays, scores: scores([100]) });
    expect(record(trace(end), kept).outcome).toBe("kept");
  });

  /** What the replay says of the answer in force, by the minute it was known. */
  const standing = ({ messages }: ReturnType<typeof record>) =>
    messages.flatMap((m) =>
      m.standing ? [[m.at / 60_000, m.standing.score, m.standing.version]] : [],
    );

  it("tells the first score when the person was told it, the gain with its card, then the version", () => {
    expect(standing(record())).toEqual([
      [30, [60], [1]],
      [40, [62, 90], [1]],
      [50, [62, 90], [1, 2]],
    ]);
  });

  it("claims no rise where none was confirmed, or where it was on a harder task", () => {
    const [own] = run.cases;
    const refused = {
      ...run,
      outcome: "rolled_back",
      agent: stays,
      cases: [{ ...own!, gain: undefined }],
    };
    const end = { phase: "done", outcome: "rolled_back", agent: stays, ...NAMED };
    const one = `Better:\n60,000.\n\n${card({ ...end, scores: scores([62, 50, 90]) })}`;
    expect(standing(record(trace(one), refused)).at(-1)).toEqual([40, [90], [1]]);

    const full = { base: "base", first: { score: { total: 100 } } };
    const harder = { ...run, best: "base", at: 1, cases: [full, own!] };
    const report = card({
      phase: "done",
      outcome: "improved",
      agent: up,
      scores: scores([62, 50, 90]),
    });
    expect(standing(record(trace(report), harder)).at(-1)).toEqual([40, [100], [1, 2]]);
  });

  it("says a repeated message once, as a compaction leaves two copies in the Trace", () => {
    const records = trace();
    records.splice(9, 0, text(12, "assistant", "**How it will be scored**"));
    expect(record(records)).toEqual(record());
  });

  it("refuses a report whose scores, outcome or version are not the run's", () => {
    expect(() => record(trace(better([62, 50, 95]), version))).toThrow(/scores.*\[62,50,90\]/);
    const rolled = { ...run, outcome: "rolled_back" };
    expect(() => record(trace(), rolled)).toThrow(/outcome.*"rolled_back"/);
    expect(() => record(trace(), { ...run, agent: stays })).toThrow(/agent.*"to":1/);
  });

  it("refuses a conversation whose answers are not the ones that were scored", () => {
    const other = better().replace("60,000", "61,000");
    expect(() => record(trace(other, version))).toThrow('"round-2"');
    const unseen = trace().filter((r) => !JSON.stringify(r).includes("Nobody has checked"));
    expect(() => record(unseen)).toThrow('"base"');
  });

  it("refuses words that would publish where the run took place, and does not edit them", () => {
    const leaky = trace(`Saved to /home/someone/bot.py. ${better()}`, version);
    expect(() => record(leaky)).toThrow("/home/someone/bot.py");
  });

  it("refuses a run that is not finished", () => {
    expect(() => record(trace(), { ...run, status: "running" })).toThrow("running");
  });

  it("lets a program's answer come with sentences left out, and with none added", () => {
    const said = {
      base: "It is bot.py.\nIt copes with all.",
      "round-2": "Better: bot.py. It is quick.\nNo dates.",
    };
    const bot = (top: string) => {
      const records = trace(better().replace("Better:\n60,000.", top), version);
      const first = records.find((r) => JSON.stringify(r).includes("Nobody has checked"))!;
      Object.assign(first.payload, { text: "It is bot.py.\n\nNobody has checked it yet." });
      return toRecording(run, records, "refund-bot", said);
    };
    expect(answers(bot("Better: bot.py.\nNo dates."))).toEqual([
      "It is bot.py.",
      "Better: bot.py.\nNo dates.",
    ]);
    for (const top of ["Better: bot.py. Really.\nNo dates.", "Fine. Better: bot.py.\nNo dates."])
      expect(() => bot(top)).toThrow('"round-2"');
  });

  it("goes onto the page only checked, and a program only with a real gain", () => {
    const asked = { language: "zh" as const, request: zhSample.messages[0]!.text };
    const missing = (checked?: string, gain?: Parameters<typeof missingCheck>[2]) =>
      missingCheck("refund-bot", checked, gain, asked);
    expect(missing()).toContain("--checked");
    expect(missing("by script")).toContain("--outputs");
    const gain = (...refused: string[]) => ({
      ...{ case: "refund-bot", trials: 100, left_out: 0, first: 60, final: 70, mode_off: [65] },
      mode_off_bar: 65,
      ...{ hidden: { first: 8, final: 9, total: 12 }, refused },
    });
    expect(missing("by script", gain())).toBeUndefined();
    expect(missing("by script", gain("too few trials"))).toContain("too few");
    const broken = { ...asked, faults: [{ error: "TypeError" }] };
    expect(missingCheck("refund-bot", "by script", gain(), broken)).toContain("own scripts failed");
  });

  it("goes onto the page only when it was made with the case's present text", () => {
    const old = {
      language: "zh" as const,
      request: "用 Python 写一个退票客服机器人 bot.py：100 行以内。",
    };
    expect(missingCheck("refund-bot", "by script", undefined, old)).toContain("present text");
  });
});
