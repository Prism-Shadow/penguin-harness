import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SLOW, TASK, details, marks, onStage, prop, row, stage, total } from "./play";
import {
  RUNS,
  authors,
  chat0,
  evolve,
  improve,
  json,
  own,
  program,
  right,
  said,
  standard,
  trial,
} from "./program";
import { type Chat, criteria, factual } from "./stage";

vi.setConfig(SLOW);
onStage();

/** Every frozen set of tests of a run. */
const setsOf = (chat: Chat) => {
  const dir = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
  return fs.readdirSync(dir).map((name) => json(dir, name));
};

describe("the tests a program is held against", () => {
  it("is no gain when it only knows the open tests; the next round gets the used ones and is held against new ones", () => {
    const open: string[][] = [];
    const { chat, report } = evolve({
      trials: [...authors(), ...authors(100)],
      // Nothing the first result gets right, for he would be shown what he loses of that.
      guard: authors(300).map((some) => some.filter((t) => Number(t.stdin[0]) > 299)),
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        const known = json(dir, "trials.json").map((t: { stdin: string[] }) => t.stdin[0]);
        if (open.push(known) > 1) return;
        expect(chat0().jobs.some((j: { step: string }) => /with/.test(j.step))).toBe(false);
        // What its author was shown or told the number of comes out right, and everything else wrong.
        const shown = JSON.stringify(`,${known},`).replaceAll(/(.{100})/g, '$1" \\\n"');
        const code = `(index(${shown}, "," text ",") || n > 299 ? n < 10 : n >= 10)`;
        fs.writeFileSync(path.join(dir, "answer.md"), "quality 16 improved. It is in calc.awk.");
        fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ faults: [], added: [] }));
        fs.writeFileSync(path.join(dir, "files", "calc.awk"), program(code)["calc.awk"]);
        expect(cast.check(dir).text).toContain("OK");
        return true;
      },
    });
    const { confirmations } = chat.current().cases[0];
    expect(confirmations.map((c: { passed: boolean }) => c.passed)).toEqual([false, true]);
    expect(confirmations[0].tally).toMatchObject({ won: 0, of: 74 });
    expect(open[1]).toHaveLength(112);
    expect(chat.heard).toMatch(/On 74 new test inputs the improved result got 0 right/);
    expect(prop(report, "rejected")[0].reason).toContain("too few for a gain");
    expect(prop(report, "outcome")).toBe("improved");
  });
  it("is no gain where too few tests are agreed on to tell it from chance", () => {
    const doubtful = (n: number) => n % 1 === 0 && n % 5 !== 0;
    const { chat, report } = evolve({
      solve: ([line]) => (doubtful(Number(line)) ? null : right(Number(line))),
    });
    expect(chat.current().cases[0].confirmations).toBeUndefined();
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(details(report)).toContain("Too few tests could be agreed on");
    expect(stage.version()).toBe(4);
  });

  it("expect only what the task asks a result to tell", () => {
    const amount = { what: "the amount before the rule", value: "7777" };
    const { chat, report } = evolve({
      // Every author also wants a step on the way, which a right program has no need to print.
      trials: authors().map((some) => some.map((t) => ({ ...t, expect: [...t.expect!, amount] }))),
      asked: (what) => what !== amount.what,
    });
    const [c] = chat.current().cases;
    expect(c.trials.kept).toBeGreaterThan(30);
    expect(JSON.stringify(setsOf(chat))).not.toContain("7777");
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("find a program that was put into a folder named like the Workspace", () => {
    const folder = path.basename(stage.workspace);
    const { chat, report } = evolve({
      files: (kind) =>
        Object.fromEntries(
          Object.entries(program(kind === "work" ? "yes" : "n < 10")).map(([name, text]) => [
            kind === "work" ? `${folder}/${name}` : name,
            text,
          ]),
        ),
    });
    expect(chat.current().first.files).toEqual(["calc.awk"]);
    expect(prop(report, "outcome")).toBe("improved");
    expect(fs.readdirSync(stage.workspace)).toContain("calc.awk");
  });

  it("that gets more right is the better one even if both read alike and a judge ranks by chance", () => {
    const { chat, report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "judge" || !fs.existsSync(path.join(dir, "measured.json"))) return;
        const counts = json(dir, "measured.json");
        cast.ranks = Object.keys(counts).sort((a, b) => counts[b].failed - counts[a].failed);
      },
    });
    expect(chat.current().cases[0].confirmations).toHaveLength(1);
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("is not handed over when a judge finds it worse in what no test shows", () => {
    const { chat, report } = evolve({ confirms: [0, -6] });
    const [asked] = chat.current().cases[0].confirmations;
    expect(asked).toMatchObject({ passed: false, tally: { lost: 0 } });
    expect(prop(report, "rejected")[0].reason).toContain("Two fresh judges did not both");
    expect(report).not.toContain("quality 16 improved");
  });

  it("is worth the share of tests it passes, whatever the judges think, and that is most of its points", () => {
    const { report } = evolve();
    const { passed, total: all } = prop(report, "trials");
    expect(all).toBe(74);
    expect(row(report, "Amount")).toMatchObject({ max: 42, measured: true });
    expect(row(report, "Amount").values[0]).toBeCloseTo((42 * passed[0]) / all, 1);
    expect(marks(report)).toEqual({
      Total: "",
      Amount: "measured",
      Dates: "judged",
      Proof: "judged",
      "Next step": "judged",
      Risk: "judged",
    });
    expect(details(report)).toMatch(/run on test inputs[^]*: Amount\./);
  });

  it("is handed over with what it passes when the user stops before the gain is confirmed", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start(standard);
    chat.until(() => chat.current().cases[0].asking, RUNS);
    chat.sendPlain("Enough now");
    chat.stopAll();
    chat.endTurn("Stopped.");
    expect(chat.said.at(-1)).toMatch(
      /improved[^]*it passes 38 of 38 tests, the first one \d+; the gain is not confirmed/,
    );
  });

  it.each([
    ["is a fact running it does not show", factual[1]!, 2],
    ["is only a matter of taste", criteria[1]!, 0],
  ])("needs a key conclusion beside its trials where the rest %s", (_, dates, wanted) => {
    let keys = 0;
    stage
      .session()
      .evolve(
        TASK,
        { ...RUNS, act: ({ kind }) => void (keys += kind === "key" ? 1 : 0) },
        { context: "", criteria: [standard.criteria[0]!, dates, ...criteria.slice(2)] },
      );
    expect(keys).toBe(wanted);
  });

  it("does not count a trial that nobody else can confirm", () => {
    const [mine, ...others] = authors();
    const { chat } = evolve({
      trials: [[trial(0.25, "77"), ...mine!.slice(1)], ...others],
      solve: ([line], proposed) => (proposed ? null : right(Number(line))),
    });
    const { written, kept } = chat.current().cases[0].trials;
    expect(written - kept).toBe(1);
  });

  it("counts a disputed trial with the value a third person arrives at", () => {
    const [mine, ...others] = authors();
    const { chat } = evolve({
      trials: [[trial(0.25, "77"), ...mine!.slice(1)], ...others],
    });
    const { written, kept } = chat.current().cases[0].trials;
    expect(written - kept).toBe(0);
  });

  it("is judged by readers when the authors agree on too little, and nothing is called measured", () => {
    const { report } = evolve({
      solve: () => null,
      files: () => ({ "calc.mjs": "console.log(3);" }),
      // Then every reader thinks up trials of its own, as for any program.
      act: ({ kind, dir }) => {
        if (kind !== "review" && kind !== "judge") return;
        const tests = Array.from({ length: 10 }, () => ({ input: "1", expected: "3" }));
        fs.writeFileSync(path.join(dir, "tests.json"), JSON.stringify({ tests }));
        stage.check(dir);
        const file = path.join(dir, kind === "review" ? "review.json" : "scores.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        for (const t of sheet.tests) for (const l of "ABCDEFGH") if (l in t) t[l] = true;
        for (const t of sheet.tests) if ("pass" in t) t.pass = true;
        fs.writeFileSync(file, JSON.stringify(sheet));
      },
    });
    expect(report).not.toMatch(/trials=|"measured"|test inputs/);
    expect(row(report, "Amount")).toMatchObject({ judged: true });
  });

  it("shows a reviewer what a trial without a fixed value printed, its errors and exit status included", () => {
    const [mine, ...others] = authors();
    const says = mine!.slice(0, 2).map(({ expect: _, ...rest }) => ({
      ...rest,
      statement: "It says that this is no number and fails.",
    }));
    let shown = "";
    evolve({
      trials: [[...says, ...mine!.slice(2)], ...others],
      files: () => ({ "calc.awk": `BEGIN { print "no number" > "/dev/stderr"; exit 3 }` }),
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        const { checks } = json(dir, "review.json");
        shown ||= Object.values<any>(checks)
          .map((c) => c.output ?? "")
          .join("");
      },
    });
    expect(shown).toMatch(/no number[^]*exit status 3/);
  });

  it("gets no cause that gives a trial away", () => {
    let told = "";
    evolve({
      act: ({ kind, dir }) => {
        if (kind !== "review" || told) return;
        const file = path.join(dir, "review.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        for (const check of Object.values<any>(sheet.checks))
          Object.assign(check, { pass: true, why: "ok" });
        sheet.causes = Array.from({ length: 50 }, (_, i) => i + 10).map((n) => ({
          cause: `For the input ${n} it should print ${n * 4}.`,
          trials: [],
        }));
        Object.assign(sheet.improve, { criterion: 3, what: "x", evidence: "y", matters: false });
        sheet.spare = [];
        sheet.unsupported = [];
        fs.writeFileSync(file, JSON.stringify(sheet));
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain("repeats the input or a figure of a trial");
  });

  it.each([
    ["a value that already stands in the input", "9", "already stands in the input"],
    ["a description of the output", "(empty)", "cannot be a description"],
    ["two figures in one value", "fee 40.00, refund 36", "one figure in each `value`"],
  ])("has no trial that expects %s", (_, value, refusal) => {
    let told = "";
    evolve({
      act: ({ kind, dir }) => {
        if (kind !== "trials" || told) return;
        const trials = [trial(9, value), ...authors()[0]!.slice(1)];
        fs.writeFileSync(path.join(dir, "trials.json"), JSON.stringify({ trials }));
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain(refusal);
  });

  it("is not tried on easy input alone", () => {
    let told = "";
    evolve({
      act: ({ kind, dir }) => {
        if (kind !== "trials" || told) return;
        const trials = authors()[0]!.map(({ hard: _, ...easy }) => easy);
        fs.writeFileSync(path.join(dir, "trials.json"), JSON.stringify({ trials }));
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain("Replace easy trials by such ones");
  });
});
