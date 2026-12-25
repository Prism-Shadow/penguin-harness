import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  BETTER,
  SLOW,
  TASK,
  above,
  details,
  elsewhere,
  marks,
  onStage,
  prop,
  row,
  stage,
  total,
} from "./play";
import { criteria, factual, skillLesson, type Script } from "./stage";

vi.setConfig(SLOW);
onStage({ scored: true });

describe("an answer that is a program", () => {
  const files = () => ({ "bot.py": "print('hi')" });
  const trials = (n: number) =>
    JSON.stringify({
      tests: Array.from({ length: n }, (_, i) => ({ input: `${i}`, expected: "x" })),
    });

  it("is handed over only when the reviewer has thought up trials for it", () => {
    const chat = stage.session();
    let told = "";
    chat.evolve(TASK, {
      first: 16,
      alone: true,
      files,
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        told = stage.check(dir).text;
        expect(fs.readdirSync(dir)).not.toContain("work");
        return true;
      },
    });
    expect(told).toContain("write 10 trials or more");
  });

  it("cannot have full marks when it failed one of them", () => {
    let told = "";
    stage.session().evolve(TASK, {
      first: 16,
      alone: true,
      files,
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        fs.writeFileSync(path.join(dir, "tests.json"), trials(10));
        stage.check(dir);
        const file = path.join(dir, "review.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        sheet.tests.forEach((t: Record<string, unknown>, i: number) => (t.pass = i > 0));
        for (const row of Object.values<any>(sheet.checks))
          Object.assign(row, { pass: true, why: "ok" });
        Object.assign(sheet.improve, { criterion: 3, what: "x", evidence: "y", matters: false });
        sheet.spare = [];
        sheet.unsupported = [];
        fs.writeFileSync(file, JSON.stringify(sheet));
        told = stage.check(dir).text;
        return true;
      },
    });
    expect(told).toContain("failed a trial, but every check is true");
  });
});

describe("the key conclusion of a result that cannot be run", () => {
  const found = (value: string, more = {}) => [
    { words: "What do we refund", what: "the refund", value, ...more },
  ];
  const AGREED = [found("60"), found("60")];
  const setup = { context: "", criteria: factual };
  /** Everything about the first result is fine except what it concludes. */
  const WRONG_AT_FIRST: Script = {
    first: 12,
    rounds: [12],
    alone: true,
    key: AGREED,
    concludes: (kind) => (kind === "work" ? "40" : "60"),
  };
  const evolve = (script: Script) => stage.session().evolve(TASK, script, setup);

  it("costs an answer that misses it the whole criterion, however good the rest is", () => {
    const report = evolve({
      ...WRONG_AT_FIRST,
      concludes: (kind) => (kind === "work" ? "40" : "60"),
    });
    expect(row(report, "Amount").values).toEqual([0, 30]);
    expect(total(report)).toEqual([53, 83]);
    expect(above(report)).toContain("They get 60 back.");
    expect(details(report)).toContain("came to the same");
    expect(report).not.toContain("Do not rely on");
  });

  it("costs a wrong statement less in a result that misses it, for that is one mistake and not two", () => {
    const drop = (value: string) => {
      const at = (adds: string) =>
        total(
          elsewhere((chat) =>
            chat.evolve(
              TASK,
              { ...WRONG_AT_FIRST, adds, concludes: (kind) => (kind === "work" ? "60" : value) },
              setup,
            ),
          ),
        )[1]!;
      return at("") - at("False: it is taxed as wages.");
    };
    const [once, alone] = [drop("40"), drop("60")];
    expect(once).toBeGreaterThan(0);
    expect(once).toBeLessThan(alone);
  });

  it("has to be right in the improved result, and the user is warned while it is not", () => {
    const report = evolve({ ...WRONG_AT_FIRST, first: 8, rounds: [12], concludes: () => "40" });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(above(report)).toContain(
      "Do not rely on the result above:** worked out separately, it comes to this: They get 60 back.",
    );
    expect(stage.version()).toBe(4);
  });

  it("is settled by a third where the two differ", () => {
    const report = evolve({
      ...WRONG_AT_FIRST,
      key: [found("40"), found("60")],
      settlesKey: "60",
    });
    expect(above(report)).toContain("They get 60 back.");
    expect(details(report)).toContain("where they differed, a third decided");
    expect(row(report, "Amount").values).toEqual([0, 30]);
  });

  it.each<[string, Script]>([
    ["the third cannot decide either", { key: [found("40"), found("60")], settlesKey: null }],
    [
      "nobody opened the page it is said to stand on",
      { key: Array(2).fill(found("60", { source: "page", ref: "https://law.example/12" })) },
    ],
  ])("earns nothing and is called open when %s", (_, script) => {
    const report = evolve({ ...script, first: 16, rounds: [16], concludes: () => "60" });
    expect(above(report)).toContain("could not be settled from your message alone");
    expect(details(report)).toContain("so it earned no points: the refund.");
    expect(row(report, "Amount")).toMatchObject({ unverified: true });
    expect(row(report, "Amount").values[0]).toBeLessThan(30);
  });

  it("is worked out without the standard, a result or each other, and frozen before a result is opened", () => {
    const order: string[] = [];
    evolve({
      ...WRONG_AT_FIRST,
      act: ({ kind, dir, brief, task }) => {
        if (task > 0) return;
        order.push(kind);
        if (kind !== "key" && kind !== "agree") return;
        expect(brief).not.toMatch(/the fee is right|names the rule|quality/);
        const files = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
        expect(files.join()).not.toMatch(/the fee is right|names the rule|quality/);
      },
    });
    expect(order.indexOf("review")).toBeGreaterThan(order.indexOf("agree"));
  });

  it("corrects a standard that asks for something else, and the report says so", () => {
    const seen: string[] = [];
    const report = evolve({
      ...WRONG_AT_FIRST,
      corrects: {
        "1a": { verdict: "rewrite", text: "the whole refund is right" },
        "2b": { verdict: "drop" },
      },
      act: ({ kind, brief }) => void (kind === "judge" && seen.push(brief)),
    });
    for (const brief of seen) {
      expect(brief).toContain("the whole refund is right");
      expect(brief).not.toMatch(/the amount is right|the limit is right/);
    }
    expect(details(report)).toMatch(/wording of the scoring was corrected[^]*: Amount, Dates\./);
  });

  it("reaches the user as the sentence of whoever settled it, and that one is sent back when it says something else", () => {
    // The script asks once; after that the values it settled speak for themselves.
    const report = evolve({ ...WRONG_AT_FIRST, says: "They get 75 back." });
    expect(above(report)).toContain("the refund: 60.");
    expect(report).not.toContain("75 back");
  });

  it("stands above the card with the gain and nothing else; how it was checked is folded away", () => {
    const report = evolve(WRONG_AT_FIRST);
    expect(above(report)).toMatch(/^\*\*Your result went from [^.]*\.\*\* They get 60 back\.$/);
    expect(above(report)).not.toMatch(/subagent|judge|standard|criteri|Skill/);
    expect(details(report)).toMatch(/subagents[^]*judges/);
  });

  it("is not told to the optimiser, and the lesson may not name it", () => {
    let told = "";
    evolve({
      ...WRONG_AT_FIRST,
      key: [found("61,234"), found("61,234")],
      concludes: (kind) => (kind === "work" ? "40" : "61,234"),
      act: ({ kind, dir, brief }) => {
        if (kind === "optimize") {
          const files = ["job.json", "faults.json", "answer.md"];
          const all = files.map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join();
          expect(`${brief}${all}`).not.toContain("61,234");
          expect(all).toContain("conclusion is right: the refund");
        }
        if (kind !== "lesson" || told) return;
        const { meta, text } = skillLesson("refund-dates", `${skillLesson().text} It is 61234.`);
        fs.writeFileSync(path.join(dir, "lesson.json"), JSON.stringify(meta));
        fs.writeFileSync(path.join(dir, "lesson.md"), text);
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain("repeats figures of this one case");
  });

  it("ends the run when it was edited on disk", () => {
    const chat = stage.session();
    chat.evolve(
      TASK,
      {
        ...WRONG_AT_FIRST,
        act: ({ kind }) => {
          if (kind !== "review") return;
          const dir = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
          const file = path.join(dir, "key.json");
          fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("60", "40"));
        },
      },
      setup,
    );
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(stage.version()).toBe(4);
  });

  it("may not be the opinion of one: words nobody wrote and a value neither found are sent back", () => {
    const told: Record<string, string> = {};
    evolve({
      ...WRONG_AT_FIRST,
      act: ({ kind, dir }) => {
        if (told[kind] || (kind !== "key" && kind !== "agree")) return;
        const mine = { ...AGREED[0]![0]!, how: "so", source: "task", ref: "" };
        const value =
          kind === "key"
            ? { conclusions: [{ ...mine, words: "the amount still open" }] }
            : { conclusions: [{ ...mine, value: "50", from: { A: 1, B: 1 } }], left_out: [] };
        fs.writeFileSync(path.join(dir, "key.json"), JSON.stringify(value));
        told[kind] = stage.check(dir).text;
      },
    });
    expect(told.key).toContain("copied from the request");
    expect(told.agree).toContain("not what both found");
  });
});

describe("a judge who sets a verdict against his own reason", () => {
  it("reads both side by side once, and what he corrects counts", () => {
    const told: string[] = [];
    const report = stage.session().evolve(TASK, { ...BETTER, slips: { check: "3a", told } });
    expect(told[0]).toMatch(/do NOT hold:[^]*[AB], 3a: compared[^]*these hold:/);
    expect(prop(report, "outcome")).toBe("improved");
    expect(total(report)).toEqual([67, 83]);
  });
});

describe("a fact nobody could check", () => {
  const PAGE = "https://law.example/rule-12";
  /** A first result that is fine, whose reviewers say where they have their facts from. */
  const evolve = (source: string, ref: string, opened?: [string, string]) => {
    const chat = stage.session();
    if (opened) chat.onStart = (session) => chat.childTrace(session, ...opened);
    const script = { first: 16, rounds: [null], alone: true, source: { source, ref } };
    return chat.evolve(TASK, script, { context: "", criteria: factual });
  };

  it("earns no points, and the card says of which row", () => {
    const report = evolve("none", "");
    expect(prop(report, "outcome")).not.toBe("kept");
    expect(row(report, "Amount")).toMatchObject({ unverified: true });
    expect(row(report, "Total")).not.toHaveProperty("unverified");
  });

  it("is one whose page the reviewer names but never opened", () => {
    expect(row(evolve("page", PAGE), "Amount")).toMatchObject({ unverified: true });
  });

  it("is not one whose page the reviewer read through the site's own interface", () => {
    const id = "ff8080816fbc57c10170";
    const read: [string, string] = [`curl https://law.example/api/text?id=${id}`, "x".repeat(200)];
    const report = evolve("page", `https://law.example/detail?id=${id}（第二十四条）`, read);
    expect(prop(report, "outcome")).toBe("kept");
  });

  it("is not one whose page the reviewer did open", () => {
    const report = evolve("page", PAGE, [`curl ${PAGE}`, "x".repeat(200)]);
    expect(prop(report, "outcome")).toBe("kept");
  });
});

describe("the frozen standard of a program", () => {
  it("is the user's own where he gave scoring rules", () => {
    const chat = stage.session();
    chat.send(`${TASK} Score it: 70 for the amount, 20 for the date, 10 for the tone.`);
    const own = [70, 20, 10].map((points, i) => ({
      name: `Rule ${i}`,
      points,
      checks: ["as the user said"],
      given: true,
    }));
    const short = own.map((c) => ({ ...c, points: 10 }));
    expect(chat.begin({ context: "", criteria: short })).toContain("must add up to 100");
    expect(chat.begin({ context: "", criteria: own })).toContain("| Rule 0 | 70 |");
  });
});

describe("the frozen standard", () => {
  onStage();
  const planned = [{ ...factual[0]!, run: true }, ...criteria.slice(1)];

  it.each([
    [
      TASK,
      "| Criterion | Points | Planned basis |",
      "| Amount | 42 | tests |",
      "| Dates | 28 | judges |",
    ],
    [
      "顾客退三件商品，一共退多少钱？",
      "| 标准 | 分值 | 计划依据 |",
      "| Amount | 42 | 测试 |",
      "| Dates | 28 | 评委 |",
    ],
  ])(
    "is given to the main Agent to show, with what each part will be scored by: %s",
    (task, ...rows) => {
      const chat = stage.session();
      chat.send(task);
      const printed = chat.begin({ context: "", criteria: planned });
      for (const line of rows) expect(printed).toContain(line);
    },
  );

  it("is worth half for what must be right and half for the rest, whatever points it came with", () => {
    const chat = stage.session();
    chat.send(TASK);
    const easy = criteria.map((c) => ({ ...c, points: c.levels ? 5 : 45 }));
    chat.begin({ context: "", criteria: easy });
    const points = chat.current().rubric.criteria.map((c: { points: number }) => c.points);
    expect(points).toEqual([25, 25, 17, 16, 17]);
  });

  it("is refused without parts in levels, and can then be corrected", () => {
    const chat = stage.session();
    chat.send(TASK);
    const plain = criteria.map(({ levels, ...c }) => ({ ...c, checks: c.checks ?? levels }));
    expect(chat.begin({ context: "", criteria: plain })).toContain(
      "needs 3 criteria with `levels`",
    );
    expect(chat.begin()).toContain("Show the user");
  });

  it("is refused when it names a result nobody has worked out yet", () => {
    const chat = stage.session();
    chat.send("Three payments of 0.8万 are planned. What do we owe, in 90 days?");
    const guess = (check: string) => ({
      context: "",
      criteria: [{ ...criteria[0]!, checks: [check] }, ...criteria.slice(1)],
    });
    expect(chat.begin(guess("the total is 24,000"))).toContain("name 24000");
    // What the user said may be named, however it is written.
    expect(chat.begin(guess("8000 a payment, due in 90 days, is used"))).toContain("Show the user");
  });

  it("takes nothing from the main Agent as context of a first message", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.begin({ context: "The answer is surely 40.", criteria });
    expect(chat.current().context).toBe("");
  });

  it("cannot be replaced once the run has begun", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.begin();
    const before = chat.current().rubric;
    const easier = criteria.map((c) => ({ ...c, points: 25 }));
    expect(chat.begin({ context: "", criteria: easier })).toContain("Not accepted");
    expect(chat.current().rubric).toEqual(before);
  });

  it("ends the run without an upgrade when it was edited on disk", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const run = chat.current();
    run.rubric.criteria[0].points = 100;
    fs.writeFileSync(path.join(chat.scratchpad, "EVOLVE.json"), JSON.stringify(run));
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(stage.version()).toBe(4);
  });
});
