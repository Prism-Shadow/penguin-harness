import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SLOW, TASK, onStage, prop, sends, stage } from "./play";
import { tryExample } from "../hooks/example.mjs";
import { authors, evolve, json, program, right, standard, trial, RUNS } from "./program";
import { examplePage, type Script } from "./stage";
import { Timed } from "./timed";

vi.setConfig(SLOW);
onStage();

const SKILL = "skills/small-calculators";
const PAGE = `${SKILL}/SKILL.md`;
/** The first result is right up to ten; the confirmed one everywhere but on a few large numbers. */
const kept = (script: Partial<Script> = {}) => evolve({ alone: false, ...script });
const filesOf = (dir: string) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll("\\", "/"))
        .sort()
    : [];
const textOf = (dir: string) =>
  filesOf(dir)
    .map((file) => fs.readFileSync(path.join(dir, file), "utf8"))
    .join("\n");

describe("a program whose gain was confirmed", () => {
  it("is kept with its request, some of its tests and a page, and the user hears where it is", () => {
    const { report } = kept();
    expect(prop(report, "outcome")).toBe("improved");
    const dir = path.join(stage.state, SKILL);
    expect(filesOf(dir)).toEqual([
      "SKILL.md",
      "example/answer.md",
      "example/files/calc.awk",
      "example/request.md",
      "example/tests.json",
    ]);
    expect(stage.read(`${SKILL}/example/files/calc.awk`)).toBe(program("n < 10")["calc.awk"]);
    expect(stage.read(`${SKILL}/example/request.md`)).toContain(TASK);
    expect(stage.read(PAGE)).toMatch(/comes from a task of the user's.*It can be deleted/);
    expect(report).toContain(
      "Kept in this Agent, as the Skill `small-calculators`: your request, the better program and some of its tests. You can delete it in the Agent's settings at any time.",
    );
    expect(prop(report, "lesson")).toEqual({
      kind: "skill",
      name: "small-calculators",
      summary: "Start from the calculator that is there.",
    });
  });

  it("marks of its tests those the first result got wrong, and no other", () => {
    // Every input of one kind lies below ten, where the first result is right.
    const kind = (n: number) => (n < 10 ? "several" : Math.floor(n / 6) % 2 ? "later" : "limit");
    kept({
      trials: authors().map((set) => set.map((t) => ({ ...t, hard: kind(Number(t.stdin[0])) }))),
    });
    const tests = JSON.parse(stage.read(`${SKILL}/example/tests.json`)!);
    const wrong = tests.map((t: { stdin: string[] }) => Number(t.stdin[0]) >= 10);
    expect(tests.map((t: object) => "the_first_attempt_got_it_wrong" in t)).toEqual(wrong);
    expect(new Set(wrong).size).toBe(2);
  });

  it("waits for the word on a test its author objected to, and teaches the value that stands", () => {
    const [mine, ...others] = authors();
    const wrong = mine!.map((t) =>
      t.stdin[0] === "14" ? { ...trial(14, "99"), hard: t.hard } : t,
    );
    // Everybody else is through long before the one who decides it.
    const chat = new Timed(stage, "s1").in({ seed: 1, times: { "rule-1": 3000 } });
    chat.evolve(
      TASK,
      {
        ...RUNS,
        alone: false,
        trials: [wrong, ...others],
        solve: ([line], proposed) =>
          line === "14" ? (proposed ? "56" : "99") : right(Number(line)),
        objects: [{ stdin: "14", right: ["56"] }],
      },
      standard,
    );
    expect(chat.current().cases[0].rounds[0].ruled).toEqual({ of: 1, stand: 0 });
    expect(stage.read(`${SKILL}/example/files/calc.awk`)).toBeTruthy();
    expect(stage.read(`${SKILL}/example/tests.json`)).not.toContain('"99"');
    expect(stage.read(PAGE)).toMatch(/All \d+ test inputs of the old task come out right/);
  });

  it("goes whole to whoever tries it on the other task, and not at all to the others", () => {
    const seen: Record<string, string[]> = { with: [], without: [] };
    const { report } = kept({
      act: ({ kind, dir, task, lesson }) => {
        if (kind === "work" && task === 1)
          seen[lesson ? "with" : "without"]!.push(filesOf(path.join(dir, "skill")).join());
      },
    });
    expect(prop(report, "check")).toMatchObject({ kind: "sibling" });
    expect(seen.with).toEqual(Array(4).fill(expect.stringContaining("example/files/calc.awk")));
    expect(seen.without).toEqual(["", "", "", ""]);
  });

  it("has on its page the test inputs it still gets wrong, with the right answer, to be mended first", () => {
    kept({ files: (kind) => program(kind === "work" ? "yes" : "n < 10 || n == 50") });
    expect(stage.read(PAGE)).toMatch(
      /Mend these first and do not copy them[^]*- Input: “50”\. Right: the result 200\. The example gives: “It is 150\.”/,
    );
  });

  it("may be read by those who get it, though it is much like the results that came before", () => {
    const rules = Array.from(
      { length: 8 },
      (_, i) => `# Rule ${i} that nobody else would write so.`,
    );
    const chat = stage.session();
    const readers: string[] = [];
    const report = chat.evolve(
      TASK,
      {
        ...RUNS,
        alone: false,
        files: (kind) => ({
          // What the first result says stands within longer lines of the better one.
          "calc.awk": `${rules.map((r) => (kind === "work" ? r : `${r} Never.`)).join("\n")}\n${program(kind === "work" ? "yes" : "n < 10")["calc.awk"]}`,
        }),
        opens: (dir, kind) => {
          const kept = path.join(dir, "skill/example/files/calc.awk");
          if (!fs.existsSync(kept)) return;
          const { session } = [...chat.working.values()].find((w) => w.dir === dir)!;
          chat.childTrace(session, `cat ${kept}`, fs.readFileSync(kept, "utf8"));
          readers.push(kind);
        },
      },
      standard,
    );
    expect(readers.sort()).toEqual(["read", "work", "work", "work", "work"]);
    expect(chat.current().jobs.filter((j: { state: string }) => j.state === "void")).toEqual([]);
    expect(prop(report, "outcome")).toBe("improved");
    // In a later run it is one of the Agent's own Skills, open to everybody who works there.
    fs.rmSync(path.join(stage.workspace, "calc.awk"));
    const later = stage.session("s2");
    const mine = path.join(stage.state, SKILL, "example/files/calc.awk");
    later.evolve(
      TASK,
      {
        ...RUNS,
        files: () => ({ "calc.awk": `${rules.join("\n")}\n${program("yes")["calc.awk"]}` }),
        opens: (dir, kind) => {
          if (kind !== "work") return;
          const { session } = [...later.working.values()].find((w) => w.dir === dir)!;
          later.childTrace(session, `cat ${mine}`, fs.readFileSync(mine, "utf8"));
        },
      },
      standard,
    );
    const why = later.current().jobs.map((j: { why?: string }) => j.why);
    expect(why).not.toContain("opened what was closed to it");
  });

  it("leaves what a later run hands over from it closed where it lies in the user's Workspace", () => {
    kept();
    fs.rmSync(path.join(stage.workspace, "calc.awk"));
    const source = `${Array.from({ length: 8 }, (_, i) => `# Rule ${i} that nobody else would write so.`).join("\n")}\n`;
    const skill = path.join(stage.state, SKILL, "example/files/calc.awk");
    fs.writeFileSync(skill, `${source}${fs.readFileSync(skill, "utf8")}`);
    const chat = stage.session("s2");
    const from: Record<string, string> = {
      "in the Skill": `cat ${skill}`,
      "in a copy of his own": `cp ${skill} mine.awk && cat mine.awk`,
      "in the Workspace": `cat ${path.join(stage.workspace, "calc.awk")}`,
      "all of the Workspace": `cd ${stage.workspace} && grep -r . .`,
    };
    const told: Record<string, string> = {};
    chat.evolve(
      TASK,
      {
        ...RUNS,
        // The first result is the Skill's program with one figure changed.
        files: (kind) => ({
          "calc.awk": `${source}${program(kind === "work" ? "yes" : "n < 10")["calc.awk"]}`,
        }),
        opens: (dir, kind) => {
          if (!["solve", "trials"].includes(kind)) return;
          if (!fs.existsSync(path.join(stage.workspace, "calc.awk"))) return;
          const [where] = Object.keys(from).filter((w) => !(w in told));
          if (!where) return;
          const { session } = [...chat.working.values()].find((w) => w.dir === dir)!;
          chat.childCalls(session, { name: "exec_command", args: { cmd: from[where]! } }, source);
          told[where] = session;
        },
      },
      standard,
    );
    const state = (session: string) =>
      chat.current().jobs.find((j: { session: string }) => j.session === session).why ?? "counts";
    expect(Object.fromEntries(Object.entries(told).map(([w, s]) => [w, state(s)]))).toEqual({
      "in the Skill": "counts",
      "in a copy of his own": "counts",
      "in the Workspace": "opened what was closed to it",
      "all of the Workspace": "opened what was closed to it",
    });
  });

  it("is not said to be wrong where only the words of a right answer differ", async () => {
    const dir = stage.workspace;
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    const { "calc.awk": calc } = program("yes");
    write("frozen/round-1/files/calc.awk", calc!);
    const expect_ = (value: string) => [{ what: "the day and the result", value }];
    const trials = [
      { ...trial(7), id: "t1", expect: expect_("21 on day 21") },
      { ...trial(8), id: "t2", expect: expect_("24 on day 25") },
    ];
    write("trials/open.json", JSON.stringify({ trials }));
    const out = path.join(dir, "out.json");
    await tryExample(dir, dir, out, { step: "round-1", sets: ["open"], ruled: undefined }, []);
    expect(json(dir, "out.json")).toMatchObject({ of: 2, failed: 1, faults: [{ id: "t2" }] });
  });

  it("is a page of advice as before where the only task to try it on is the one it solves", () => {
    const { report } = evolve();
    expect(prop(report, "check")).toMatchObject({ kind: "retest" });
    expect(filesOf(path.join(stage.state, "skills/refund-dates"))).toEqual(["SKILL.md"]);
    expect(report).not.toContain("Kept in this Agent");
  });

  it("goes again as a whole when the upgrade is undone", () => {
    const before = stage.bytes();
    const { chat, report } = kept();
    expect(chat.press(sends(report, "Undo this upgrade"))).toContain("back at version 4");
    expect(stage.bytes()).toEqual(before);
    expect(fs.existsSync(path.join(stage.state, SKILL))).toBe(false);
  });
});

describe("what is private in a program that is kept", () => {
  const people = { words: "Dora Quill", instead: "Ann Example" };
  /** A task and a program that both name somebody. */
  const named: Partial<Script> = {
    alone: false,
    files: (kind) => ({
      "calc.awk": `# made for Dora Quill\n${program(kind === "work" ? "yes" : "n < 10")["calc.awk"]}`,
    }),
  };
  const play = (script: Partial<Script>, task = `${TASK} Ask Dora Quill.`) => {
    const chat = stage.session();
    return { chat, report: chat.evolve(task, { ...RUNS, ...named, ...script }, standard) };
  };

  it.each([
    ["the author of its page names it", { author: [people] }],
    ["only its first reader sees it", { reader: [people] }],
  ])("is replaced everywhere when %s", (_, names) => {
    const { report } = play({ names });
    expect(prop(report, "outcome")).toBe("improved");
    const all = textOf(path.join(stage.state, SKILL));
    expect(all).not.toContain("Dora");
    expect(all).toContain("# made for Ann Example");
    expect(all).toContain("Ask Ann Example.");
  });

  it("is looked for again in a second page, and what was named before stays replaced", () => {
    const readers = { step: "Copy `example/files/calc.awk`", why: "It does not say where to." };
    let read = 0;
    const { report } = play({
      names: { author: [people] },
      cannot: [[readers]],
      act: ({ kind, dir }) => {
        if (kind !== "read") return;
        read += 1;
        expect(textOf(path.join(dir, "skill"))).not.toContain("Dora");
      },
    });
    expect(read).toBe(2);
    expect(prop(report, "outcome")).toBe("improved");
    expect(textOf(path.join(stage.state, SKILL))).not.toContain("Dora");
  });

  it("goes back to the author when the script knows it by its form", () => {
    let told = "";
    play(
      {
        act: ({ kind, dir }) => {
          if (kind !== "lesson" || told) return;
          const { meta, text } = examplePage([people]);
          fs.writeFileSync(path.join(dir, "lesson.json"), JSON.stringify(meta));
          fs.writeFileSync(path.join(dir, "lesson.md"), text);
          told = stage.check(dir).text;
        },
        names: { author: [people, { words: "dora@quill.shop", instead: "name@example.com" }] },
      },
      `${TASK} Write to dora@quill.shop.`,
    );
    expect(told).toContain('may not be kept: "dora@quill.shop"');
    expect(textOf(path.join(stage.state, SKILL))).toContain("Write to name@example.com.");
  });

  it("that the program cannot do without keeps the Agent at its version, and the user has the result", () => {
    const before = stage.bytes();
    let told = "";
    const { report } = play({
      act: ({ kind, dir }) => {
        if (kind !== "read") return;
        const sheet = { cannot: [], private: [{ words: "10", instead: "99" }] };
        fs.writeFileSync(path.join(dir, "read.json"), JSON.stringify(sheet));
        told = stage.check(dir).text;
        const given_up = { ...sheet, cannot_replace: true };
        fs.writeFileSync(path.join(dir, "read.json"), JSON.stringify(given_up));
        expect(stage.check(dir).text).toContain("OK");
        return true;
      },
    });
    expect(told).toMatch(/\d+ tests fail that passed before/);
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(report).toContain(
      "The Agent stays at version 4: the better program could not be kept as a Skill without something private in it. You keep the better result above.",
    );
    expect(stage.bytes()).toEqual(before);
  });
});

describe("a kept program and a later run", () => {
  it("is replaced as a whole by the next one of its name, which has to pass the earlier task", () => {
    kept({
      files: (kind) => ({
        ...program(kind === "work" ? "yes" : "n < 10"),
        ...(kind === "work" ? {} : { "extra.txt": "only in the first one" }),
      }),
    });
    expect(stage.read(`${SKILL}/example/files/extra.txt`)).toContain("only in the first one");
    const chat = stage.session("s2");
    const report = chat.evolve(TASK, { ...RUNS, alone: false }, standard);
    expect(prop(report, "outcome")).toBe("improved");
    expect(chat.current().check.kept_from).toBeTruthy();
    expect(filesOf(path.join(stage.state, SKILL))).not.toContain("example/files/extra.txt");
  });
});
