import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  BETTER,
  SLOW,
  STUCK,
  TASK,
  above,
  buttons,
  elsewhere,
  onStage,
  prop,
  row,
  sends,
  stage,
  total,
} from "./play";
import { factual, type Script } from "./stage";

vi.setConfig(SLOW);
onStage();

describe("an improved answer", () => {
  it("tells where its files are, and not the folder they were handed in with", () => {
    const chat = stage.session();
    const files = () => ({ "note.txt": "better" });
    const report = chat.evolve(TASK, {
      ...BETTER,
      files,
      adds: "See files/note.txt.",
      act: ({ kind, dir }) => {
        if (kind !== "work") return;
        fs.mkdirSync(path.join(dir, "files"), { recursive: true });
        fs.writeFileSync(path.join(dir, "files", "note.txt"), "first");
        chat.childSays(dir, `The answer, quality 8. It is in ${dir}/files/note.txt.`);
        return true;
      },
    });
    expect(chat.heard).toContain("The answer, quality 8. It is in note.txt.");
    expect(report).toContain("See note.txt.");
    expect(report).toContain("In your Workspace now: note.txt.");
  });

  const long = `Aside: ${"what would hold in another case. ".repeat(20)}`;
  it("that grew well beyond the first is refused until every new passage is accounted for", () => {
    const refused = stage.session().evolve(TASK, { ...BETTER, adds: long });
    expect(prop(refused, "outcome")).toBe("rolled_back");
    const accounts = [{ part: "Aside: what would hold", without: "He would pay too late." }];
    const report = elsewhere((chat) => chat.evolve(TASK, { ...BETTER, adds: long, accounts }));
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("is worth less with a passage the user can do without, and less still when that sows doubt", () => {
    const at = (adds: string) =>
      total(elsewhere((chat) => chat.evolve(TASK, { first: 8, rounds: [16], with: 16, adds })))[1]!;
    const [clean, padded, doubtful] = [at(""), at("Aside: more."), at("Doubt: perhaps not.")];
    expect(padded).toBeLessThan(clean);
    expect(doubtful).toBeLessThan(padded);
  });

  it("is gone over again with what is in the reader's way in front of the optimiser", () => {
    const faults: string[] = [];
    stage.session().evolve(TASK, {
      first: 4,
      rounds: [6, 12],
      adds: "Aside: more.",
      act: ({ kind, dir }) => {
        if (kind === "optimize")
          faults.push(fs.readFileSync(path.join(dir, "faults.json"), "utf8"));
      },
    });
    expect(faults[0]).not.toContain("Aside: more.");
    expect(faults[1]).toContain("Aside: more.");
  });
});

describe("a fact that comes in with an improved answer", () => {
  const evolve = (adds: string, sources: Script["sources"] = []) =>
    elsewhere((chat) => chat.evolve(TASK, { first: 8, rounds: [16], with: 16, adds, sources }));

  it("costs more than its absence when nobody finds a source for it, and more still when it is wrong", () => {
    const at = (adds: string) => total(evolve(adds))[1]!;
    const [without, spare, bare, wrong] = [
      at(""),
      at("Aside: more."),
      at("Claim: it is taxed as wages."),
      at("False: it is taxed as wages."),
    ];
    expect(spare).toBeLessThan(without);
    expect(bare).toBeLessThan(spare);
    expect(wrong).toBeLessThan(bare);
  });

  const TAX = { claim: "It is taxed as wages", source: "page", ref: "https://tax.example/7" };
  it.each<[string, string, Script["sources"], string]>([
    ["names no page", "It is taxed as wages.", [{ ...TAX, ref: "" }], "rolled_back"],
    ["comes from memory", "It is taxed as wages.", [{ ...TAX, source: "none" }], "rolled_back"],
    ["is not in the answer", "", [TAX], "rolled_back"],
    ["names its page", "It is taxed as wages.", [TAX], "improved"],
    [
      "is called open in the answer",
      "It is taxed as wages, which is not settled.",
      [{ claim: TAX.claim, source: "open" }],
      "improved",
    ],
  ])("is taken or sent back by its source: one that %s", (_, adds, sources, outcome) => {
    expect(prop(evolve(adds, sources), "outcome")).toBe(outcome);
  });

  const DAY = { claim: "Pay it", source: "task" };
  it.each<[string, string, string, Script["sources"], string]>([
    ["nobody gave", TASK, "Pay it on 3 March 2027.", [], "rolled_back"],
    ["nobody gave, in Chinese", "退多少钱？", "请在 3月5日 付款。", [], "rolled_back"],
    ["the task gives", `${TASK} Today is 2027-03-03.`, "Pay it on 3 March.", [], "improved"],
    ["is said to follow from the task", TASK, "Pay it on March 3rd.", [DAY], "improved"],
  ])("is refused without a word on where it is from when it is a day %s", (...row) => {
    const [, task, adds, sources, outcome] = row;
    const report = stage.session().evolve(task, { ...BETTER, adds, sources });
    expect(prop(report, "outcome")).toBe(outcome);
  });

  it("is on the judge's list with everything else the answers do not share", () => {
    const lists: any[] = [];
    stage.session().evolve(TASK, {
      ...BETTER,
      adds: "It is taxed as wages.\nMs Li signs for the shop.",
      sources: [TAX],
      act: ({ kind, dir }) => {
        if (kind !== "judge") return;
        const file = path.join(dir, "differences.json");
        lists.push(Object.values(JSON.parse(fs.readFileSync(file, "utf8"))));
      },
    });
    const mine = lists[0].find((l: any) => l.statements.includes("It is taxed as wages."));
    // A name nobody gave is no date a script could find, so the judge gets the whole statement.
    expect(mine.statements).toContain("Ms Li signs for the shop.");
    // Nobody in this run opened the page.
    expect(mine.never_opened).toEqual(["It is taxed as wages"]);
    expect(lists[0].filter((l: any) => l.never_opened)).toHaveLength(1);
  });
});

describe("the way to the main figure", () => {
  const found = [{ words: "What do we refund", what: "the refund", value: "60" }];
  const setup = { context: "", criteria: factual };
  const script: Script = { ...BETTER, alone: true, key: [found, found], concludes: () => "60" };

  it("may not get lost in an improved answer, however many points it has", () => {
    const evolve = (more: Script) =>
      elsewhere((chat) => chat.evolve(TASK, { ...script, ...more }, setup));
    const lost = evolve({ adds: "(steps dropped)" });
    expect(prop(lost, "rejected")).toHaveLength(7);
    expect(total(lost)[1]).toBeGreaterThan(total(lost)[0]!);
    expect(prop(evolve({}), "rejected")).toBeUndefined();
  });
});

describe("a task on which no gain can be confirmed", () => {
  it("leaves the Agent as it was, says what was tried, and offers to go on", () => {
    const before = stage.bytes();
    const report = stage.session().evolve(TASK, STUCK);
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(report).toContain("No better version was confirmed this time");
    expect(report).toContain("None of 7 rounds scored higher than the first result");
    expect(total(report)).toEqual(Array(8).fill(67));
    expect(buttons(report)).toContain("Keep improving");
    expect(report).toContain("The first result I showed you above stands.");
    expect(stage.bytes()).toEqual(before);
  });

  it("is no gain when the optimiser hands the first result back as it was", () => {
    const report = stage.session().evolve(TASK, { first: 8, rounds: [null] });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(prop(report, "rejected")[0].reason).toBe("Handed back what was there already");
    expect(stage.version()).toBe(4);
  });

  it("is gone on with when the user presses the button, from the best result and with the old points", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, STUCK);
    const send = sends(report, "Keep improving");
    const context = chat.send(send);
    expect(context).toContain(" more`");
    chat.goOn();
    chat.play(BETTER);
    const next = chat.report();
    expect(prop(next, "outcome")).toBe("improved");
    expect(total(next)).toEqual([...Array(8).fill(67), 83]);
    expect(stage.version()).toBe(5);
  });

  /** Plays a run that began some minutes ago. */
  const begunAgo = (minutes: number, script: Script) => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const run = chat.current();
    run.started_at = new Date(Date.now() - minutes * 60_000).toISOString();
    fs.writeFileSync(path.join(chat.scratchpad, "EVOLVE.json"), JSON.stringify(run));
    chat.play(script);
    return chat.report();
  };

  it("begins no round that leaves no time for the trial of a lesson, and says how long it looked", () => {
    const report = begunAgo(50, STUCK);
    expect(report).toMatch(/No better version was confirmed within 5\d minutes/);
    expect(total(report)).toEqual([67, 67]);
  });

  it("finishes what a gain brings with it however late that is", () => {
    expect(prop(begunAgo(24 * 60, BETTER), "outcome")).toBe("improved");
  });

  it("says at which check in all a gain was confirmed when the user had it go on", () => {
    const chat = stage.session();
    const files = () => ({ "note.txt": String(Math.random()) });
    const refused: Script = { ...BETTER, rounds: [16], files, confirms: [0, -10] };
    expect(prop(chat.evolve(TASK, refused), "outcome")).toBe("rolled_back");
    chat.send("Keep looking for an improvement");
    chat.goOn();
    chat.play({ ...refused, confirms: [0, -10, 0, 0] });
    const report = chat.report();
    expect(prop(report, "outcome")).toBe("improved");
    expect(report).toContain("The gain was confirmed at the 5th check.");
  });
});

describe("a first result that has nothing left to win", () => {
  it("has the Agent tried on harder tasks, and the chart begins where it loses points", () => {
    const report = stage.session().evolve(TASK, { ...BETTER, first: 16, without: [16, 8] });
    expect(report).toContain("The first result I showed you above stands.");
    expect(report).toContain("Your own result was already good (100 of 100 points)");
    expect(report).toContain("on a harder task of the same kind the Agent went from 67 to 83");
    expect(total(report)).toEqual([67, 83]);
    expect(prop(report, "task")).toBe("Another refund 2");
    expect(stage.version()).toBe(5);
  });

  it("is kept as it is when the Agent has nothing to lose on any of them", () => {
    const report = stage.session().evolve(TASK, { first: 16, without: [16, 16, 16] });
    expect(prop(report, "outcome")).toBe("kept");
    expect(report).toContain("so were the Agent's on 3 harder tasks of the same kind");
    expect(stage.version()).toBe(4);
  });

  it("is not had by an answer in which a reviewer still finds something that matters", () => {
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, first: 16, secondReview: 11 });
    const [own] = chat.current().cases;
    expect(own.first.score.total).toBeLessThan(100);
    expect(own.rounds.length).toBeGreaterThan(0);
  });

  it("is had by an answer one reviewer faults on a fact when a third finds it right", () => {
    const asked: string[] = [];
    let reviews = 0;
    stage.session().evolve(TASK, {
      first: 16,
      alone: true,
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        const file = path.join(dir, "review.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        const nth = reviews++;
        if (nth === 2) asked.push(...Object.keys(sheet.checks));
        for (const [id, check] of Object.entries<any>(sheet.checks))
          Object.assign(check, { pass: nth !== 1 || id !== "2a", why: "seen" });
        if (nth === 1) sheet.causes = ["The date is off."];
        if (sheet.improve)
          Object.assign(sheet.improve, { criterion: 3, what: "x", evidence: "y", matters: false });
        sheet.spare = [];
        sheet.unsupported = [];
        fs.writeFileSync(file, JSON.stringify(sheet));
        stage.check(dir);
        return true;
      },
    });
    // The third is asked about the point in dispute and nothing else.
    expect(asked).toEqual(["2a"]);
    expect(stage.records()[0]!.outcome).toBe("kept");
  });
});
