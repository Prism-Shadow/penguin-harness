/** When a program counts as really better: worked out from what the programs print. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { hashOf, judge, readRun, runJob, sameRequest } from "../scripts/measure-program";
import type { Outputs, Pool, Program, Trial } from "../scripts/measure-program";

const program = (name: string): Program => ({ "bot.py": name });
const [first, final, off, off2] = ["first", "final", "off", "off 2"].map(program) as [
  Program,
  Program,
  Program,
  Program,
];
const trial = (id: string): Trial => ({
  id,
  command: "bot",
  stdin: [`Question ${id}`],
  expect: [{ what: "fee", value: "12.50" }],
});
const some = (n: number, name: string) => Array.from({ length: n }, (_, i) => trial(name + i));
const pool = (extra: Partial<Pool> = {}): Pool => ({
  ...{ case: "refund-bot", lang: "en", trials: some(50, "t"), hidden: some(12, "h") },
  ...{ mode_off: [off, off2], ...extra },
});
/** Outputs of programs that answer their first so many trials and hidden conversations right. */
const answering = (of: Pool, right: [Program, number, number][]): Outputs =>
  Object.fromEntries(
    right.map(([p, trials, hidden]) => [
      hashOf(p),
      Object.fromEntries(
        [
          ...of.trials.map((t, i) => [t, i < trials]),
          ...of.hidden.map((t, i) => [t, i < hidden]),
        ].map(([t, ok]) => [(t as Trial).id, { all: ok ? "Fee: $12.5" : "Fee: $125", before: "" }]),
      ),
    ]),
  );
const gain = (a: [number, number], b: [number, number], bar?: number) =>
  judge(
    pool(),
    { first, final },
    answering(pool(), [
      [first, ...a],
      [final, ...b],
      [off, 30, 0],
      [off2, 33, 0],
    ]),
    [],
    bar,
  );

describe("a program counts as really better", () => {
  it("with 8 points of 100 more, the level of the mode off, and no hidden conversation less", () => {
    expect(gain([28, 7], [32, 7])).toMatchObject({
      ...{ trials: 50, first: 28, final: 32, mode_off: [30, 33], refused: [] },
      hidden: { first: 7, final: 7, total: 12 },
    });
  });

  it.each([
    ["less than 8 points more", gain([29, 7], [32, 7]), "less than 8 of 100"],
    ["fewer than the average with the mode off", gain([20, 7], [31, 7]), "31.5 on average"],
    ["fewer hidden conversations", gain([20, 8], [40, 7]), "7 of 12 hidden"],
  ])("and not with %s", (_, { refused }, why) => {
    expect(refused).toHaveLength(1);
    expect(refused[0]).toContain(why);
  });

  it("and not with fewer than an earlier mode off passed, though the pool's own programs pass less", () => {
    expect(gain([20, 7], [40, 7], 0.8).refused).toEqual([]);
    expect(gain([20, 7], [39, 7], 0.8).refused).toEqual([
      expect.stringContaining("39 of 50 fixed trials, programs made with the mode off 40.0"),
    ]);
    // What the pool's own programs pass still counts where that is more.
    expect(gain([20, 7], [31, 7], 0.5).refused).toHaveLength(1);
  });

  it("counts no trial that the run had itself, however its blanks stand", () => {
    const all = answering(pool(), [
      [first, 10, 7],
      [final, 20, 7],
      [off, 10, 7],
      [off2, 10, 7],
    ]);
    const own = pool()
      .trials.slice(10, 20)
      .map((t) => ({ ...t, stdin: [` ${t.stdin[0]!.toUpperCase()} `] }));
    expect(judge(pool(), { first, final }, all, own)).toMatchObject({
      ...{ trials: 40, left_out: 10, first: 10, final: 10 },
      refused: [expect.stringContaining("less than 8")],
    });
  });

  it("is not said of a program that was not run, or when there is nothing to compare with", () => {
    const outputs = answering(pool(), [[first, 10, 7]]);
    expect(() => judge(pool(), { first, final }, outputs, [])).toThrow("not run");
    expect(() => judge(pool({ mode_off: [] }), { first, final }, outputs, [])).toThrow("mode off");
    expect(() => judge(pool(), { first, final }, outputs, pool().trials)).toThrow("no trial");
  });

  it("is not held against programs that were asked for something else", () => {
    expect(() => sameRequest(pool(), "Write a bot.")).toThrow("another request");
    expect(() => sameRequest(pool({ mode_off: [] }), "Write a bot.")).not.toThrow();
  });
});

describe("what a trial asks for", () => {
  const passed = (t: Partial<Trial>, all: string, before = "") => {
    const of = pool({ trials: [{ ...trial("t"), ...t }], hidden: [] });
    const outputs = { [hashOf(first)]: { t: { all, before } } };
    return judge({ ...of, mode_off: [first] }, { first, final: first }, outputs, []).first === 1;
  };

  it("is a number of its own, whatever stands beside it", () => {
    for (const said of ["You pay $12.50.", "12.5 dollars", "Fee 12.50, back 1,250"])
      expect(passed({}, said)).toBe(true);
    for (const said of ["112.50", "12.505", "12", ""]) expect(passed({}, said)).toBe(false);
  });

  it("is one of several words where more than one says it", () => {
    const expect_ = [{ what: "fee", value: ["0", "no fee"] }];
    expect(passed({ expect: expect_ }, "There is NO  fee.")).toBe(true);
    expect(passed({ expect: expect_ }, "The fee is $10.")).toBe(false);
  });

  it("has to come with the reply to the last line, when an earlier one could hold it, too", () => {
    const last = { stdin: ["one", "two"], last_line_only: true };
    expect(passed(last, "Fee 12.50\nFee 30", "Fee 12.50\n")).toBe(false);
    expect(passed(last, "Fee 30\nFee 12.50", "Fee 30\n")).toBe(true);
  });
});

describe("the trials a run had itself", () => {
  it("are read from every set it froze, and from nothing else that lies beside them", () => {
    const folder = mkdtempSync(join(tmpdir(), "measured-run-"));
    // As a run leaves it whose user asked for something about the form of the program.
    const files = {
      "EVOLVE.json": { run: "r1", language: "en", request: "Keep it short.", best: "round-1" },
      "evolve/r1/trials/trials.json": { trials: some(2, "open") },
      "evolve/r1/trials/held-2.json": { trials: some(3, "sealed") },
      "evolve/r1/trials/wishes.json": {
        wishes: [{ words: "Keep it short", count: { what: "lines" } }],
      },
      "evolve/r1/frozen/base/files/bot.py": "first",
      "evolve/r1/frozen/round-1/files/bot.py": "final",
    };
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      const text = typeof content === "string" ? content : JSON.stringify(content);
      writeFileSync(join(folder, file), text);
    }
    const { own, programs } = readRun(join(folder, "EVOLVE.json"));
    rmSync(folder, { recursive: true });
    expect(own.map(({ id }) => id).sort()).toEqual([
      "open0",
      "open1",
      "sealed0",
      "sealed1",
      "sealed2",
    ]);
    expect(programs).toEqual({ first, final });
  });
});

describe("running the programs", () => {
  const run = (code: string, stdin: string[]) => {
    const p: Program = { "bot.mjs": code };
    const input = { id: "t", command: `"${process.execPath}" bot.mjs`, stdin };
    return runJob({ programs: [p], inputs: [input] }).then((o) => o[hashOf(p)]!.t!);
  };
  const ECHO = 'process.stdin.on("data", (d) => process.stdout.write(d));';

  it("keeps what came out with the last line of the input and without it", async () => {
    expect(await run(ECHO, ["a", "b"])).toEqual({ all: "a\nb\n", before: "a\n" });
  });

  it("gives a program none of the machine's environment", async () => {
    process.env.MEASURE_SECRET = "secret";
    const { all } = await run("console.log(process.env.MEASURE_SECRET)", ["a"]);
    delete process.env.MEASURE_SECRET;
    expect(all).toBe("undefined\n");
  });
});
