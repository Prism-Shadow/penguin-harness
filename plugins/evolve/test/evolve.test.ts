/**
 * Self-Evolution Mode: what an Agent, its user and the files are left with after a run. A cast
 * plays the subagents (stage.ts), so each case says only how good the answers are.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Chat, criteria, skillLesson, Stage, type Script, type Trial } from "./stage";

const TASK = "A customer sends three items back. What do we refund?";
const BETTER: Script = { old: [2, 3], fresh: [[4, 5]], oldCheck: 3, freshCheck: [4] };

// A run is some forty short processes, which a busy machine starts slowly.
vi.setConfig({ testTimeout: 60_000 });

let stage: Stage;
beforeEach(() => (stage = new Stage()));
afterEach(() => stage.dispose());

/** What each row of the card's chart says its points come from. */
const marks = (report: string) => {
  const rows: Record<string, unknown>[] = JSON.parse(/^  scores=\{(.*)\}$/m.exec(report)![1]!);
  return Object.fromEntries(
    rows.map((row) => [row.name, ["measured", "judged"].filter((mark) => row[mark] === true)]),
  );
};

describe("a task the Agent learns from", () => {
  it("raises the version by one, saves the lesson as a Skill, and shows the user both scores", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);

    expect(stage.version()).toBe(5);
    expect(stage.read("skills/refund-dates-1/SKILL.md")).toContain("name: refund-dates-1");
    expect(stage.read("AGENTS.md")).toBe("# Notes\n");
    expect(fs.readdirSync(stage.snapshots)).toContain("v4.tar.gz");
    // The user gets the answer of the version that was kept, then the report.
    expect(report).toContain("quality 5 fresh");
    expect(report).toContain('outcome="improved"');
    expect(report).toContain('agent={{"from":4,"to":5}}');
    // The old version's better try against the new one's weaker.
    expect(report).toMatch(/"name":"Total","values":\[60,80\]/);
    expect(chat.event).toMatchObject({ outcome: "improved", from: 4, to: 5 });
  });

  it("leaves the exam and the report beside the snapshot", () => {
    stage.session().evolve(TASK, BETTER);
    const [record] = stage.records();
    expect(record).toMatchObject({
      outcome: "improved",
      agent: { from: 4, to: 5 },
      exam: { task: { request: TASK }, sibling: { title: "Another refund" } },
      evolution: { outcome: "improved" },
    });
    expect(record!.report).toContain("<Evolution");
    expect(record!.tokens.subagents.requests).toBeGreaterThan(0);
  });

  it("changes nothing in the Agent before the judges have spoken", () => {
    const chat = stage.session();
    const before = stage.bytes();
    chat.send(TASK);
    chat.start();
    while (chat.step(BETTER)) {
      if (chat.current().status === "running") expect(stage.bytes()).toEqual(before);
    }
    expect(stage.version()).toBe(5);
  });

  it("keeps a second lesson that helps after a first that did not, and shows the rejected one", () => {
    const report = stage.session().evolve(TASK, {
      old: [2, 2],
      fresh: [
        [2, 3],
        [4, 4],
      ],
      freshCheck: [3, 4],
    });
    expect(stage.version()).toBe(5);
    expect(stage.read("skills/refund-dates-1/SKILL.md")).toBeNull();
    expect(stage.read("skills/refund-dates-2/SKILL.md")).not.toBeNull();
    expect(report).toMatch(/"values":\[40,40,80\]/);
    expect(report).toContain('rejected={[{"version":"V2","reason":"Scored 40, against 40 without');
  });

  it("gives a rejected attempt the points the chart shows, also when its first judges gave others", () => {
    let asked = 0;
    const report = stage.session().evolve(TASK, {
      old: [3, 3],
      fresh: [
        [2, 2],
        [4, 4],
      ],
      // The second of the first two judges is harsher than those who see the attempt again.
      get secondJudge() {
        return (asked += 1) <= 8 ? -1 : 0;
      },
    });
    expect(report).toMatch(/"values":\[60,40,80\]/);
    expect(report).toContain('"reason":"Scored 40, against 60 without the lesson"');
  });

  it("writes a habit to the end of AGENTS.md and leaves what was there alone", () => {
    stage.session().evolve(TASK, {
      ...BETTER,
      lesson: () => ({
        meta: { kind: "agents_md", summary: "Check figures with a command." },
        text: "Before you answer, work out every figure again with a command.",
      }),
    });
    const text = stage.read("AGENTS.md")!;
    expect(text.startsWith("# Notes\n")).toBe(true);
    expect(text).toContain("work out every figure again");
  });

  it("puts the new version's files in the Workspace, but not over a file the user has changed", () => {
    const chat = stage.session();
    fs.writeFileSync(path.join(stage.workspace, "mine.txt"), "old");
    chat.send(TASK);
    chat.start();
    fs.writeFileSync(path.join(stage.workspace, "mine.txt"), "the user's edit");
    fs.utimesSync(path.join(stage.workspace, "mine.txt"), new Date(), new Date(Date.now() + 5000));
    chat.play({ ...BETTER, files: () => ({ "mine.txt": "theirs", "out/new.txt": "made" }) });
    expect(fs.readFileSync(path.join(stage.workspace, "out/new.txt"), "utf8")).toBe("made");
    expect(fs.readFileSync(path.join(stage.workspace, "mine.txt"), "utf8")).toBe("the user's edit");
    expect(chat.said.at(-1)).toContain("mine.txt");
  });
});

describe("a task the Agent does not get better at", () => {
  const notBetter: [string, Script, string][] = [
    [
      "the scores are equal",
      {
        old: [3, 3],
        fresh: [
          [3, 3],
          [3, 3],
        ],
      },
      "Scored 60, against 60 without the lesson",
    ],
    [
      "only one of the two new tries is higher",
      {
        old: [2, 3],
        fresh: [
          [3, 5],
          [5, 3],
        ],
      },
      "Scored 60, against 60 without the lesson",
    ],
    [
      "the two judges disagree",
      {
        old: [2, 3],
        fresh: [
          [4, 4],
          [4, 4],
        ],
        secondJudge: -1,
      },
      "The two judges did not agree that it is better",
    ],
    [
      "another task of the kind gets worse",
      {
        old: [2, 3],
        fresh: [
          [5, 5],
          [5, 5],
        ],
        oldCheck: 4,
        freshCheck: [3, 3],
      },
      "Fell from 80 to 60 on the other task",
    ],
  ];
  it.each(notBetter)("stays as it was, byte for byte, when %s", (_, script, reason) => {
    const before = stage.bytes();
    const chat = stage.session();
    const report = chat.evolve(TASK, script);
    expect(stage.bytes()).toEqual(before);
    expect(report).toContain('outcome="rolled_back"');
    expect(report).not.toContain("lesson=");
    // Every attempt says why it was not adopted, with its own figures.
    expect(report).toContain(`"version":"V2","reason":"${reason}"`);
    expect(report).toContain(`"version":"V3","reason":"${reason}"`);
    expect(chat.event).toMatchObject({ outcome: "rolled_back", from: 4, to: 4 });
  });

  it("hands over the old version's better answer, even if a rejected one was scored higher", () => {
    const report = stage.session().evolve(TASK, {
      old: [2, 3],
      fresh: [
        [3, 5],
        [5, 3],
      ],
    });
    expect(report.split("\n")[0]).toBe("The answer, quality 3.");
    expect(report).not.toContain("The result above");
  });

  it("is not said to have done worse on the other task when only one judge thinks so", () => {
    const report = stage.session().evolve(TASK, {
      old: [2, 3],
      fresh: [
        [5, 5],
        [5, 5],
      ],
      oldCheck: 3,
      freshCheck: [5, 5],
      secondJudgeOnCheck: -3,
    });
    expect(report).toContain("One of the two judges found it worse on the other task");
  });

  it("stays as it was when a rule the user called mandatory loses points", () => {
    const strict = criteria.map((c) => (c.name === "Tone" ? { ...c, mandatory: true } : c));
    const chat = stage.session();
    // The fresh answers are better on everything but the tone.
    chat.evolve(
      TASK,
      {
        old: [2, 2],
        fresh: [
          [4, 4],
          [4, 4],
        ],
        act: ({ kind, dir }) => {
          if (kind !== "judge") return;
          const file = path.join(dir, "scores.json");
          const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
          for (const letter of ["A", "B", "C", "D", "E"]) {
            if (!(letter in sheet.checks["3a"])) continue;
            const fresh = fs
              .readFileSync(path.join(dir, letter, "answer.md"), "utf8")
              .includes("fresh");
            for (const id of Object.keys(sheet.checks)) {
              sheet.checks[id][letter] = id === "3a" ? !fresh : fresh;
              sheet.checks[id].why = "seen";
            }
          }
          fs.writeFileSync(file, JSON.stringify(sheet));
          stage.check(dir);
          return true;
        },
      },
      { context: "", criteria: strict },
    );
    expect(stage.version()).toBe(4);
    expect(chat.said.at(-1)).toContain(
      "At least one of its tries lost points on “Tone”, which must hold",
    );
  });

  it("keeps everything and starts no lesson when the first answer has full marks", () => {
    const before = stage.bytes();
    const kinds: string[] = [];
    const chat = stage.session();
    const report = chat.evolve(TASK, { old: [5], act: (job) => void kinds.push(job.kind) });
    expect(kinds).toEqual(["work", "review", "review"]);
    expect(report).toContain('outcome="kept"');
    expect(stage.bytes()).toEqual(before);
    expect(stage.version()).toBe(4);
  });

  it("tries no second lesson once both judges gave the current version full marks", () => {
    const kinds: string[] = [];
    const report = stage.session().evolve(TASK, {
      old: [3, 5],
      fresh: [
        [5, 5],
        [5, 5],
      ],
      act: (job) => void kinds.push(job.kind),
    });
    expect(report).toContain('outcome="rolled_back"');
    expect(kinds.filter((kind) => kind === "lesson")).toHaveLength(1);
  });

  it("keeps everything and starts no lesson when a third reviewer clears what two disagree on", () => {
    const kinds: string[] = [];
    const report = stage.session().evolve(TASK, {
      old: [5],
      secondReview: 3,
      settles: 5,
      act: (job) => void kinds.push(job.kind),
    });
    expect(kinds).toEqual(["work", "review", "review", "review"]);
    expect(report).toContain('outcome="kept"');
    expect(report).toContain("a third one took no points off");
  });

  it("asks the third reviewer about nothing but the points in dispute", () => {
    const sheets: string[][] = [];
    stage.session().evolve(TASK, {
      ...BETTER,
      old: [5, 3],
      secondReview: 3,
      act: ({ kind, dir }) => {
        if (kind === "review")
          sheets.push(
            Object.keys(JSON.parse(fs.readFileSync(path.join(dir, "review.json"), "utf8")).checks),
          );
      },
    });
    expect(sheets).toEqual([
      ["1a", "1b", "2a", "2b", "3a"],
      ["1a", "1b", "2a", "2b", "3a"],
      ["2b", "3a"],
    ]);
  });

  it("is not left at full marks by one reviewer: a fault the third one confirms is learned from", () => {
    const report = stage.session().evolve(TASK, {
      old: [5, 3],
      secondReview: 2,
      fresh: [
        [5, 5],
        [5, 5],
      ],
    });
    expect(report).not.toContain('outcome="kept"');
    expect(report).toContain("The dates were worked out in the head.");
  });

  it("takes what a subagent hands in at its end, not a draft it tried the check command with", () => {
    const chat = stage.session();
    let tried = false;
    const report = chat.evolve(TASK, {
      ...BETTER,
      act: () => {
        const other = [...chat.working.values()].find(({ dir }) =>
          fs.readFileSync(path.join(dir, "BRIEF.md"), "utf8").includes("one more task"),
        );
        if (!other || tried) return;
        tried = true;
        fs.writeFileSync(path.join(other.dir, "sibling.json"), '{ "none": "trying" }');
        expect(stage.check(other.dir).ok).toBe(true);
      },
    });
    expect(tried).toBe(true);
    expect(report).toContain("Another refund");
  });

  it("counts the task done again as the check when there is no other task of its kind", () => {
    const report = stage
      .session()
      .evolve(TASK, { ...BETTER, sibling: { none: "It exists once." } });
    expect(stage.version()).toBe(5);
    expect(report).toContain('"kind":"retest"');
  });
});

describe("what the judges can tell", () => {
  it("is neither the version, the lesson's name, the first review nor the order", () => {
    const orders: string[][] = [];
    stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir, brief, onSibling }) => {
        if (kind !== "judge" || onSibling) return;
        const files = fs.readdirSync(dir);
        expect(files).not.toContain("review.json");
        expect(brief).not.toMatch(/refund-dates|base-1|new-1/);
        orders.push(
          files
            .filter((f) => /^[A-H]$/.test(f))
            .map((f) => fs.readFileSync(path.join(dir, f, "answer.md"), "utf8")),
        );
      },
    });
    expect(orders).toHaveLength(2);
    expect(orders[1]).toEqual([...orders[0]!].reverse());
  });
});

describe("a reviewer and a judge", () => {
  it("get the answers only after they have written down what is correct", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.step(BETTER);
    const [, job] = [...chat.working][0]!;
    expect(stage.check(job.dir).text).toContain("expected is empty");
    expect(fs.readdirSync(job.dir)).not.toContain("work");
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });
});

/** The task: read a number, print three times it, from ten on four times it. */
describe("a result that can be run", () => {
  const standard = {
    context: "",
    criteria: [{ ...criteria[0]!, run: true }, ...criteria.slice(1)],
  };
  const right = (n: number) => String(n * (n < 10 ? 3 : 4));
  const trial = (n: number, value = right(n)): Trial => ({
    criterion: 1,
    command: "node calc.mjs",
    stdin: [String(n)],
    expect: [{ what: "the result", value }],
    because: "from ten on four times it",
  });
  const first = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => trial(n));
  const second = [10, 11, 12, 13, 14, 15, 16, 17].map((n) => trial(n));
  const program = (limit: string) => ({
    "calc.mjs": `import fs from "node:fs";
const n = Number(fs.readFileSync(0, "utf8"));
console.log("It is " + n * (${limit} ? 3 : 4) + ".");
`,
  });
  const RUNS: Script = {
    old: [5, 5],
    fresh: [[5, 5]],
    trials: [first, second],
    solve: ([line]) => right(Number(line)),
    sibling: { none: "It exists once." },
    // The version without a lesson misses the limit by two: 10 and 11 come out wrong.
    files: (lesson) => program(lesson === null ? "n < 12" : "n < 10"),
  };
  const evolve = (
    script: Partial<Script> = {},
    { task = TASK, as }: { task?: string; as?: (chat: Chat) => void } = {},
  ) => {
    const chat = stage.session();
    as?.(chat);
    return { chat, report: chat.evolve(task, { ...RUNS, ...script }, standard) };
  };
  /** Programs handed in one after the other: the old version's from the front, the new one's likewise. */
  const inTurn = (old: string[], fresh: string[]) => (lesson: string | null) =>
    program((lesson === null ? old : fresh).shift()!);
  const delivered = () => fs.readFileSync(path.join(stage.workspace, "calc.mjs"), "utf8");

  it("is worth the share of trials it passes, whatever the reviewers think, and the report says how many", () => {
    const { report } = evolve();
    expect(report).toContain('outcome="improved"');
    // 14 of 16 trials for 40 points, and all of the other 60.
    expect(report).toMatch(/"name":"Total","values":\[95,100\]/);
    expect(report).toContain('trials={{"passed":[14,16],"total":16}}');
    expect(report.match(/"measured":true/g)).toHaveLength(1);
    expect(report).toMatch(/"name":"Amount","values":\[35,40\],"max":40,"measured":true}/);
    expect(marks(report)).toEqual({
      Total: [],
      Amount: ["measured"],
      Dates: ["judged"],
      Tone: ["judged"],
    });
  });

  it("is told apart from the part of the score that is only the judges' opinion", () => {
    const { report } = evolve();
    expect(report).toContain(
      "1 of the 3 criteria was measured by running the result. The rest is the judges' opinion, so check it yourself before you rely on it: Dates, Tone.",
    );
    expect(report).not.toContain("No test could be run");
  });

  it("comes with no word about opinions when the trials cover the whole score", () => {
    const whole = {
      context: "",
      criteria: criteria.map((c) => ({ ...c, judged: false, run: true })),
    };
    const spread = (set: Trial[]) => set.map((t, i) => ({ ...t, criterion: (i % 3) + 1 }));
    const trials: [Trial[], Trial[]] = [spread(first), spread(second)];
    const report = stage.session().evolve(TASK, { ...RUNS, trials }, whole);
    expect(report).toContain('"total":16}}');
    expect(report).not.toContain("opinion");
    expect(report).not.toContain('"judged"');
  });

  // Three subagents are at work from the start: which ends first, second and third.
  const orders = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  const inOrder = (order: number[]) => (chat: Chat) => {
    const started = new Map<string, number>();
    const rank = (id: string) => order[started.get(id)! % 3]!;
    chat.next = (ids) => {
      for (const id of ids) if (!started.has(id)) started.set(id, started.size);
      return ids.indexOf(ids.toSorted((a, b) => rank(a) - rank(b))[0]!);
    };
  };
  it.each<[string, (chat: Chat) => void]>([
    ...orders.map((o) => [`end in the order ${o.join(", ")}`, inOrder(o)] as [string, () => void]),
    ["all end at once", (chat) => (chat.burst = true)],
  ])("is told step by step, each line once and nothing else, when its subagents %s", (_, as) => {
    const { chat } = evolve({ trials: [[trial(1, "77"), ...first.slice(1)], second] }, { as });
    const lines = chat.said.map((text) => text.trim().split("\n").at(-1)!.split(".")[0]);
    expect(lines.slice(0, -1)).toEqual([
      "On it",
      "The first result is on its way, in the background",
      "The trials it will be measured by are written",
      "They got different values for some of the trials",
      "The first result is in",
      "The review is done",
      "The lesson is ready",
      "Two judges are scoring the results without knowing which version wrote them",
    ]);
    expect(chat.said.at(-1)).toContain('outcome="improved"');
    expect(chat.asked).toBe(0);
  });

  it("goes to the user from a rejected attempt when that try passed the most, and the report says so", () => {
    const { report } = evolve({
      fresh: [
        [5, 5],
        [5, 5],
      ],
      files: inTurn(["n < 12", "n < 13"], ["n < 14", "n < 10", "n < 13", "n < 13"]),
    });
    expect(report).toContain('outcome="rolled_back"');
    expect(stage.version()).toBe(4);
    expect(delivered()).toContain("n < 10 ?");
    expect(report).toContain(
      "The result above comes from attempt 1, because it passed the most trials (16 of 16); the Agent itself stays at version 4, because that attempt was not reliably better: its other try passed only 12.",
    );
    // The figure of the other try is the one the report and its card show for that attempt.
    expect(report).toContain('trials={{"passed":[14,12,13],"total":16}}');
  });

  it("goes to the user from the old version when no rejected try passed more, and the report names no attempt", () => {
    const { report } = evolve({
      fresh: [
        [5, 5],
        [5, 5],
      ],
      files: inTurn(["n < 12", "n < 13"], ["n < 12", "n < 14", "n < 13", "n < 12"]),
    });
    expect(report).toContain('outcome="rolled_back"');
    expect(report.split("\n")[0]).toBe("The answer, quality 5.");
    expect(report).not.toContain("The result above");
  });

  // The first lesson finds the limit once and misses it by far in its other try; the second is
  // better in everything but the trials.
  const DETOUR: Partial<Script> = {
    old: [2, 2],
    fresh: [
      [0, 0],
      [5, 5],
    ],
  };
  it.each([
    [
      TASK,
      "The result above comes from attempt 1, which was turned down, because it passed the most trials (16 of 16). The Agent is now at version 5, which has the lesson of attempt 2 and not the one behind this result.",
    ],
    [
      "顾客退三件商品，一共退多少钱？",
      "上面这份结果出自没有采用的第 1 次尝试，因为它通过的测试最多（16/16）。智能体现在是版本 5，带的是第 2 次尝试的经验，不是写出这份结果的那一条。",
    ],
  ])(
    "goes to the user from a rejected attempt after an upgrade, and the report names both",
    (task, says) => {
      const { report } = evolve(
        {
          ...DETOUR,
          files: inTurn(["n < 13", "n < 13"], ["n < 18", "n < 10", "n < 12", "n < 12"]),
        },
        { task },
      );
      expect(report).toContain('outcome="improved"');
      expect(delivered()).toContain("n < 10 ?");
      expect(report).toContain(says);
    },
  );

  it("goes to the user from the version that was adopted when a rejected attempt passed only as many", () => {
    const { report } = evolve({
      old: [2, 2],
      fresh: [
        [0, 5],
        [5, 5],
      ],
      files: inTurn(["n < 13", "n < 13"], ["n < 18", "n < 10", "n < 12", "n < 10"]),
    });
    expect(report).toContain('outcome="improved"');
    expect(report).toContain('versions={["V1","V2","V3"]}');
    expect(delivered()).toContain("n < 10 ?");
    expect(report).not.toContain("The result above");
  });

  it.each([
    [
      TASK,
      "The result above comes from version 4, because no try of the new version passed more trials (16 of 16).",
    ],
    [
      "顾客退三件商品，一共退多少钱？",
      "上面这份结果出自版本 4，因为新版没有哪一份通过的测试更多（16/16）。",
    ],
  ])(
    "goes to the user from the old version after an upgrade, and the report says so",
    (task, says) => {
      const { report } = evolve(
        { old: [2, 2], files: inTurn(["n < 10", "n < 10"], ["n < 12", "n < 12"]) },
        { task },
      );
      expect(report).toContain('outcome="improved"');
      expect(report).toContain(says);
    },
  );

  it("does not count a trial that nobody else can confirm", () => {
    const wrong = [trial(1, "77"), ...first.slice(1)];
    const { report } = evolve({
      trials: [wrong, second],
      solve: ([line], proposed) => (proposed ? null : right(Number(line))),
    });
    expect(report).toContain('trials={{"passed":[13,15],"total":15}}');
  });

  it("counts a disputed trial with the value a third person arrives at", () => {
    const wrong = [trial(1, "77"), ...first.slice(1)];
    expect(evolve({ trials: [wrong, second] }).report).toContain(
      'trials={{"passed":[14,16],"total":16}}',
    );
  });

  it("is judged by the reviewers when the authors agree on too little, and the report says so", () => {
    const { report } = evolve({
      solve: () => null,
      // Then every reviewer thinks up trials of its own, as for any program.
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        const tests = Array.from({ length: 10 }, () => ({ input: "1", expected: "3" }));
        fs.writeFileSync(path.join(dir, "tests.json"), JSON.stringify({ tests }));
        stage.check(dir);
        const file = path.join(dir, "review.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        for (const row of [...sheet.tests, ...Object.values<any>(sheet.checks)])
          Object.assign(row, { pass: true, why: "ok" });
        fs.writeFileSync(file, JSON.stringify(sheet));
        stage.check(dir);
        return true;
      },
    });
    expect(report).toContain(
      "No test could be run for this task, because too few trials were agreed on: the points are the reviewers' opinion",
    );
    expect(report).not.toMatch(/trials=|"measured"/);
    // The first row was to be tested; no test is left, so it is opinion like the others.
    expect(marks(report)).toEqual({
      Total: [],
      Amount: ["judged"],
      Dates: ["judged"],
      Tone: ["judged"],
    });
    expect(report).toContain('outcome="kept"');
  });

  it("shows a reviewer what a trial without a fixed value printed, its errors and exit status included", () => {
    const { expect: _, ...rest } = trial(5);
    const says = { ...rest, statement: "It says that this is no number and fails." };
    let shown = "";
    evolve({
      trials: [[says, ...first.slice(1)], second],
      fresh: [
        [5, 5],
        [5, 5],
      ],
      files: () => ({
        "calc.mjs": `console.error("no number"); process.exit(3);`,
      }),
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        const sheet = fs.readFileSync(path.join(dir, "review.json"), "utf8");
        shown ||= JSON.parse(sheet).checks.t1.output;
      },
    });
    expect(shown).toMatch(/no number[^]*exit status 3/);
  });

  it("is done again and learned from by subagents that never get to see a trial", () => {
    const seen: string[] = [];
    evolve({
      act: ({ kind, dir }) => {
        if (kind !== "work" && kind !== "lesson") return;
        for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true }))
          if (entry.isFile())
            seen.push(fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8"));
      },
    });
    expect(seen.length).toBeGreaterThan(10);
    expect(seen.join("\n")).not.toMatch(/from ten on four times it|"stdin"/);
  });

  it("gets no cause that gives a trial away", () => {
    let told = "";
    evolve({
      act: ({ kind, dir }) => {
        if (kind !== "review" || told) return;
        const file = path.join(dir, "review.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        for (const row of Object.values<any>(sheet.checks))
          Object.assign(row, { pass: true, why: "ok" });
        sheet.causes = ["For the input 11 it should print 44."];
        fs.writeFileSync(file, JSON.stringify(sheet));
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain("repeats the input or a figure of a trial");
  });

  it.each([
    ["a value that already stands in the input", "9", "already stands in the input"],
    ["a description of the output", "(empty)", "cannot be a description"],
  ])("has no trial that expects %s", (_, value, refusal) => {
    let told = "";
    evolve({
      act: ({ kind, dir }) => {
        if (kind !== "trials" || told) return;
        const trials = [trial(9, value), ...first.slice(1)];
        fs.writeFileSync(path.join(dir, "trials.json"), JSON.stringify({ trials }));
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain(refusal);
  });
});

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
      old: [5],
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
      old: [5],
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
        fs.writeFileSync(file, JSON.stringify(sheet));
        told = stage.check(dir).text;
        return true;
      },
    });
    expect(told).toContain("failed a trial, but every check is true");
  });
});

describe("a score that only judges gave", () => {
  const UNRUN = "No test could be run for this task: the points are the";
  const ADVICE = "opinion, so check the key conclusion yourself before you rely on it.";
  /** The paragraph after the outcome, where the reader looks for what the score is worth. */
  const basis = (report: string) => {
    const words = report.split("<Evolution")[0]!.split("\n\n");
    return words[words.findIndex((part) => part.startsWith("**") && part.includes("version")) + 1];
  };

  it.each<[string, Script, string]>([
    ["improved", BETTER, "judges'"],
    [
      "rolled_back",
      {
        old: [3, 3],
        fresh: [
          [3, 3],
          [2, 2],
        ],
      },
      "judges'",
    ],
    ["kept", { old: [5] }, "reviewers'"],
  ])("is called an opinion right below the outcome %s", (outcome, script, whose) => {
    const report = stage.session().evolve(TASK, script);
    expect(report).toContain(`outcome="${outcome}"`);
    expect(basis(report)).toBe(`${UNRUN} ${whose} ${ADVICE}`);
    expect(marks(report)).toEqual({
      Total: [],
      Amount: ["judged"],
      Dates: ["judged"],
      Tone: ["judged"],
    });
  });

  it("is called an opinion in Chinese, too", () => {
    const report = stage.session().evolve("顾客退三件商品，一共退多少钱？", BETTER);
    expect(report).toContain(
      "这项任务没有能实际运行的测试，得分是评委的判断；采用之前，请自行核对关键结论。",
    );
    expect(report).not.toContain("可核对的事实：");
  });
});

describe("a fact nobody could check", () => {
  const evolve = (source: string, ref: string) =>
    stage.session().evolve(TASK, {
      old: [5, 5],
      fresh: [
        [5, 5],
        [5, 5],
      ],
      source: { source, ref },
    });

  it("earns no points, so the answer that rests on it is not at full marks, and the report says so", () => {
    const report = evolve("none", "");
    expect(report).not.toContain('outcome="kept"');
    // The chart's rows carry it too, the total does not.
    expect(report.match(/"unverified":true/g)).toHaveLength(3);
  });

  it("is one whose page the reviewer names but never opened", () => {
    const report = evolve("page", "https://law.example/rule-12");
    expect(report).toContain('"unverified":true');
  });

  it("is not one whose page the reviewer read through the site's own interface", () => {
    const chat = stage.session();
    const id = "ff8080816fbc57c10170";
    chat.onStart = (session) =>
      chat.childTrace(session, `curl https://law.example/api/text?id=${id}`, "x".repeat(200));
    const ref = `https://law.example/detail?id=${id}（第二十四条）`;
    const report = chat.evolve(TASK, { old: [5], source: { source: "page", ref } });
    expect(report).toContain('outcome="kept"');
  });

  it("is not one whose page the reviewer did open", () => {
    const chat = stage.session();
    const page = "https://law.example/rule-12";
    chat.onStart = (session) => chat.childTrace(session, `curl ${page}`, "x".repeat(200));
    const report = chat.evolve(TASK, { old: [5], source: { source: "page", ref: page } });
    expect(report).toContain('outcome="kept"');
  });
});

describe("the frozen standard", () => {
  it("is shown to the user with a planned basis: tests where some will be written, judges elsewhere", () => {
    const chat = stage.session();
    chat.send(TASK);
    const planned = [{ ...criteria[0]!, run: true }, ...criteria.slice(1)];
    chat.start({ context: "", criteria: planned });
    const shown = chat.said.at(-1);
    expect(shown).toContain("| Criterion | Points | Planned basis |");
    expect(shown).toContain("| Amount | 40 | tests |");
    expect(shown).toContain("| Dates | 40 | judges |");
    expect(shown).toContain("| Tone | 20 | judges |");
    expect(shown).not.toMatch(/facts/i);
  });

  it("is shown in Chinese with the same plan", () => {
    const chat = stage.session();
    chat.send("顾客退三件商品，一共退多少钱？");
    const planned = [{ ...criteria[0]!, run: true }, ...criteria.slice(1)];
    chat.start({ context: "", criteria: planned });
    const shown = chat.said.at(-1);
    expect(shown).toContain("| 标准 | 分值 | 计划依据 |");
    expect(shown).toContain("| Amount | 40 | 测试 |");
    expect(shown).toContain("| Dates | 40 | 评委 |");
  });

  it("is refused when it does not add up, and can then be corrected", () => {
    const chat = stage.session();
    chat.send(TASK);
    const short = criteria.slice(0, 2).concat({ ...criteria[2]!, points: 10 });
    expect(chat.begin({ context: "", criteria: short })).toContain("add up to 100");
    expect(chat.begin()).toContain("frozen");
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
    expect(chat.begin(guess("8000 a payment, due in 90 days, is used"))).toContain("frozen");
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
    const easier = criteria.map((c) => ({ ...c, checks: ["there is an answer"] }));
    expect(chat.begin({ context: "", criteria: easier })).toContain("Not accepted");
    expect(chat.current().rubric.criteria).toEqual(criteria);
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

describe("the report", () => {
  /** What stands between the answer and the card. */
  const words = (report: string) => report.split("\n\n<Evolution")[0]!.split("\n\n").slice(1);

  it("says in words only what the card does not show: outcome, basis, and what was saved", () => {
    expect(words(stage.session().evolve(TASK, BETTER))).toEqual([
      "**The Agent went from version 4 to version 5: done again with a new lesson, this task was scored higher.**",
      "No test could be run for this task: the points are the judges' opinion, so check the key conclusion yourself before you rely on it.",
      "The lesson is saved as the Skill `refund-dates-1`. New conversations use version 5 from now on; this one does after its context is next compacted.",
    ]);
    const same: Script = {
      old: [3, 3],
      fresh: [
        [3, 3],
        [3, 3],
      ],
    };
    const [outcome] = words(stage.session("s2").evolve(TASK, same));
    expect(outcome).toBe("**No reliable improvement was found, so the Agent stays at version 5.**");
  });

  it("names each cause once when the two reviewers put it in different words", () => {
    const named = [
      ["The dates were worked out in the head.", "The limit was read off the wrong line."],
      ["Nobody computed the dates.", "The limit came from another line."],
    ];
    let reviewer = 0;
    let refused = "";
    const report = stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir, brief }, on) => {
        const save = (name: string, value: object) =>
          fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
        const load = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
        if (kind === "review") {
          const sheet = load("review.json");
          for (const [id, row] of Object.entries<any>(sheet.checks))
            Object.assign(row, { pass: id < "2", why: "seen" });
          save("review.json", { ...sheet, causes: named[reviewer++] });
          on.check(dir);
          return true;
        }
        if (kind !== "lesson") return;
        const { meta, text } = skillLesson("refund-dates-1");
        fs.writeFileSync(path.join(dir, "lesson.md"), text);
        expect(brief).toContain("say each cause once");
        save("lesson.json", { ...meta, causes: [...named.flat(), "One more."] });
        refused = on.check(dir).text;
        save("lesson.json", { ...meta, causes: named[0] });
        on.check(dir);
        return true;
      },
    });
    expect(refused).toContain("each once: 1 to 4");
    expect(report).toContain(`causes={${JSON.stringify(named[0])}}`);
  });
});

describe("what the user is told during a run", () => {
  const PHASES = [
    "How it will be scored",
    "The first result is on its way",
    "Two other subagents are checking it",
    "becoming a lesson",
    "The lesson is ready",
    "Two judges are scoring the results",
    "A second one is being written",
    "The second lesson is ready",
    "Two judges are scoring the second attempt",
  ];
  const TWO_ATTEMPTS: Script = {
    old: [3, 3],
    fresh: [
      [3, 3],
      [3, 3],
    ],
  };
  /** The phase lines a message holds. */
  const phasesIn = (text: string) => PHASES.filter((phase) => text.includes(phase));

  it.each<[string, (chat: Chat) => void]>([
    ["does its part", (chat) => chat.start()],
    [
      "tells the standard in its own words",
      (chat) => chat.start(undefined, "I will score it by the amount, the dates and the tone."),
    ],
    [
      "asks for the next step too early, twice, and begins again",
      (chat) => {
        const begun = chat.begin();
        for (let i = 0; i < 2; i += 1)
          expect(chat.run("next")).toContain("Nothing is left for you to do");
        expect(begun).toContain("frozen");
        chat.begin();
        chat.endTurn("It is running.");
      },
    ],
  ])(
    "is the standard, every phase and the result, each once, when the main Agent %s",
    (_, begin) => {
      const chat = stage.session();
      stage.restart();
      chat.send(TASK);
      begin(chat);
      chat.play(TWO_ATTEMPTS);
      const [, first, ...rest] = chat.said;
      expect(phasesIn(first!)).toEqual(PHASES.slice(0, 2));
      expect(rest.map(phasesIn)).toEqual([...PHASES.slice(2).map((phase) => [phase]), []]);
      expect(rest.at(-1)).toContain('outcome="rolled_back"');
      // From the first subagent to the report the main Agent is not asked for a word.
      expect(chat.asked).toBe(0);
    },
  );

  it("is the same when it chats with the user meanwhile, and its answers stay as they are", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    for (let i = 0; chat.step(TWO_ATTEMPTS); i += 1) {
      if (i % 4 !== 0) continue;
      const read = chat.said.length;
      chat.send("How is it going?");
      chat.endTurn("Fine so far.");
      expect(chat.said.slice(read)).toEqual(["Fine so far."]);
    }
    expect(chat.said.flatMap(phasesIn)).toEqual(PHASES);
  });

  it("is still each line once when the harness has forgotten what it was keeping back", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    do chat.restartHarness();
    while (chat.step(TWO_ATTEMPTS));
    expect(chat.said.flatMap(phasesIn)).toEqual(PHASES);
    expect(chat.event).toMatchObject({ outcome: "rolled_back" });
  });

  it("says so when a part has to be done again", () => {
    const chat = stage.session();
    let lost = 0;
    chat.evolve(TASK, {
      ...BETTER,
      act: ({ kind }) => kind === "lesson" && (lost += 1) === 1,
    });
    const told = chat.said.join("\n").match(/came back without a usable result/g);
    expect(told).toHaveLength(1);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("ends in the exact answer, however long it is, and the report", () => {
    const chat = stage.session();
    const answer = `${"A long line of the answer, with  two spaces.\n".repeat(400)}The answer, quality 5.`;
    const last = chat.evolve(TASK, {
      old: [5],
      act: ({ kind, dir }) => {
        if (kind !== "work") return;
        fs.writeFileSync(path.join(dir, "answer.md"), answer);
        stage.check(dir);
        return true;
      },
    });
    expect(last.startsWith(`${answer}\n\n`)).toBe(true);
    expect(last).toContain('outcome="kept"');
  });
});

describe("the conversation during a run", () => {
  it("answers another message at once, starts no second run, and still finishes the first", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const first = chat.current().run;
    const context = chat.send("What is the capital of France?");
    expect(context).toContain("Answer the user's message above now");
    expect(context).not.toContain(" begin ");
    chat.endTurn("Paris.");
    expect(chat.said.at(-1)).toBe("Paris.");
    chat.play(BETTER);
    expect(chat.event).toMatchObject({ run: first, outcome: "improved" });
  });

  it("starts nothing for a message that is no task", () => {
    const chat = stage.session();
    chat.send("Thanks!");
    expect(chat.endTurn("You are welcome.")).toBeNull();
    expect(fs.existsSync(path.join(chat.scratchpad, "EVOLVE.json"))).toBe(false);
  });
});

describe("stopping", () => {
  /** A run up to the point where the lesson is being written. */
  const midway = () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    while (chat.current().phase !== "optimize") chat.step(BETTER);
    return chat;
  };

  it("the turn that works on the run ends the run, and the Agent is as before", () => {
    const before = stage.bytes();
    const chat = midway();
    chat.cut = true;
    while (chat.cut) chat.step(BETTER);
    expect(chat.event).toMatchObject({ status: "stopped" });
    expect(stage.bytes()).toEqual(before);
    // The Agent is free for the next one.
    stage.session("s2").evolve(TASK, BETTER);
    expect(stage.version()).toBe(5);
  });

  it("the answer to something else leaves the run going", () => {
    const chat = midway();
    chat.send("Tell me a long story");
    chat.endTurn("Once upon", "abort");
    expect(chat.current().status).toBe("running");
  });

  it("one of its subagents ends the run instead of starting the subagent again", () => {
    const chat = midway();
    chat.words = () => "The run was stopped.";
    chat.deliver([[...chat.working.keys()][0]!], "stopped");
    expect(chat.current().status).toBe("stopped");
    expect(chat.said.at(-1)).toBe("The run was stopped.");
    expect(chat.event).toMatchObject({ status: "stopped" });
  });

  it("leaves nothing to say about the subagents that still end", () => {
    const chat = midway();
    chat.send("Stop the evolution");
    chat.run("stop");
    chat.endTurn("Stopped.");
    chat.play(BETTER);
    expect(chat.said.at(-1)).toBe("Stopped.");
    expect(chat.asked).toBe(0);
  });

  it("on the user's word ends the run", () => {
    const chat = midway();
    chat.send("Stop the evolution");
    expect(chat.run("stop")).toContain("not changed");
    expect(chat.current().status).toBe("stopped");
  });
});

describe("a crash", () => {
  it("while an accepted lesson is being written is put back at the next start", () => {
    stage.session().evolve(TASK, BETTER);
    const [record] = stage.records();
    // As if the process had died after the Skill and before the version.
    const file = path.join(stage.snapshots, `evolve-${record!.run}.json`);
    fs.writeFileSync(file, JSON.stringify({ ...record, state: "applying" }));
    stage.write("system_config.yaml", "name: tester\nversion: 4\n");

    const chat = stage.session("s2");
    chat.send("Another task");
    chat.begin();
    expect(stage.read("skills/refund-dates-1/SKILL.md")).toBeNull();
    expect(stage.version()).toBe(4);
  });

  it("after a lesson was accepted does not accept it a second time", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    let last = "";
    while (stage.version() === 4) {
      last = JSON.stringify(chat.current());
      chat.step(BETTER);
    }
    // The Agent has the new version; the run's own state was lost before it said so.
    fs.writeFileSync(path.join(chat.scratchpad, "EVOLVE.json"), last);
    fs.writeFileSync(
      path.join(stage.agentDir, "evolve.lock"),
      JSON.stringify({ run: JSON.parse(last).run }),
    );
    chat.send("Is it done?");
    chat.endTurn("Let me see.");
    expect(chat.said.at(-1)).toContain('outcome="improved"');
    expect(stage.version()).toBe(5);
    expect(stage.records()).toHaveLength(1);
  });
});

describe("the Agent belongs to one run at a time", () => {
  it("a second conversation is told so and changes nothing", () => {
    const first = stage.session("s1");
    first.send(TASK);
    first.start();
    const second = stage.session("s2");
    second.send("Another task");
    const printed = second.begin();
    expect(printed).toContain("another conversation is evolving this Agent");
    expect(second.working.size).toBe(0);
    first.play(BETTER);
    expect(stage.version()).toBe(5);
  });

  it("a Skill of the same name that appeared during the run is not overwritten", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, {
      ...BETTER,
      act: (job) => {
        if (job.kind === "judge")
          stage.write("skills/refund-dates-1/SKILL.md", "written by the user");
      },
    });
    expect(stage.read("skills/refund-dates-1/SKILL.md")).toBe("written by the user");
    expect(stage.version()).toBe(4);
    expect(report).toContain("nothing was overwritten");
  });

  // Root may write anywhere, so there is nothing to refuse.
  it.skipIf(process.getuid?.() === 0 || process.platform === "win32")(
    "an Agent State that cannot be written is said before any work starts",
    () => {
      fs.chmodSync(stage.state, 0o555);
      const chat = stage.session();
      chat.send(TASK);
      const printed = chat.begin();
      expect(printed).toContain("cannot be written");
      expect(chat.working.size).toBe(0);
    },
  );
});

describe("subagents that do not do their part", () => {
  it("one that ends without a result is started again, once", () => {
    let lost = 1;
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, act: ({ kind }) => kind === "review" && lost-- > 0 });
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("a step that fails twice ends the run in words, with no result card and no change", () => {
    const before = stage.bytes();
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, act: ({ kind }) => kind === "review" });
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(chat.event).not.toHaveProperty("outcome");
    expect(chat.said.join()).not.toContain("outcome=");
    expect(stage.bytes()).toEqual(before);
  });

  it("one that may not be started ends the run in words, and it is tried only once", () => {
    const chat = stage.session();
    chat.refusal = "[denied by the user]";
    chat.evolve(TASK, BETTER);
    expect(chat.event).toMatchObject({ status: "failed" });
    expect(chat.current().reason).toContain("denied by the user");
    // The main Agent is asked once, to help the user itself.
    expect(chat.asked).toBe(1);
    expect(stage.version()).toBe(4);
  });

  it("the work of one that looked into another's folder does not count", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const [, job] = [...chat.working][0]!;
    chat.childTrace(job.session, `cat ${path.dirname(job.dir)}/*/answer.md`);
    chat.step(BETTER);
    const works = chat.current().jobs.filter((j: { step: string }) => j.step === "base-1");
    expect(works.map((j: { state: string }) => j.state)).toEqual(["void", "started"]);
  });

  it("the work of one that mistyped its own folder's name counts", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const [, job] = [...chat.working][0]!;
    chat.childTrace(job.session, `rm -rf ${job.dir.slice(0, -2)}`);
    chat.step(BETTER);
    const works = chat.current().jobs.filter((j: { step: string }) => j.step === "base-1");
    expect(works.map((j: { state: string }) => j.state)).toEqual(["done"]);
  });

  it.each(["Learned to check dates with a command.", "学会了用命令核对日期。"])(
    "a lesson summed up as news about the Agent and not as an instruction is sent back: %s",
    (summary) => {
      let told = "";
      const chat = stage.session();
      const report = chat.evolve(TASK, {
        ...BETTER,
        act: ({ kind, dir }) => {
          if (kind !== "lesson" || told) return;
          const { meta, text } = skillLesson("refund-dates-1");
          fs.writeFileSync(path.join(dir, "lesson.json"), JSON.stringify({ ...meta, summary }));
          fs.writeFileSync(path.join(dir, "lesson.md"), text);
          told = stage.check(dir).text;
        },
      });
      expect(told).toContain("must be an instruction");
      expect(report).toContain(skillLesson().meta.summary);
      expect(report).not.toContain(summary);
    },
  );

  it("a lesson that repeats this case's figures is sent back to its author", () => {
    let told = "";
    const chat = stage.session();
    chat.evolve(`${TASK} The invoice says 1,234.50.`, {
      ...BETTER,
      act: ({ kind, dir }) => {
        if (kind !== "lesson" || told) return;
        const { meta, text } = skillLesson(
          "refund-dates-1",
          `${skillLesson().text} The result is 1234.5.`,
        );
        fs.writeFileSync(path.join(dir, "lesson.json"), JSON.stringify(meta));
        fs.writeFileSync(path.join(dir, "lesson.md"), text);
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain("repeats figures of this one case");
    expect(stage.read("skills/refund-dates-1/SKILL.md")).not.toContain("1234.5");
  });
});

describe("after an upgrade", () => {
  const undoOf = (report: string) =>
    /label="Undo[^"]*" send="([^"]+)" anytime \/>/.exec(report)![1]!;
  const named = (name: string): Script => ({ ...BETTER, lesson: () => skillLesson(name) });

  it.each([true, false])("undo takes the lesson and the version back, mode on: %s", (mode) => {
    const before = stage.bytes();
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    expect(chat.press(undoOf(report), { mode })).toContain("back at version 4");
    expect(stage.bytes()).toEqual(before);
  });

  it("undo works where the Agent never heard of the mode", () => {
    const report = stage.session("s1").evolve(TASK, BETTER);
    expect(stage.session("s2").press(undoOf(report))).toContain("back at version 4");
    expect(stage.version()).toBe(4);
  });

  it("undo from an older report leaves the later version alone and says why", () => {
    const [first, second] = ["first", "second"].map((name) =>
      stage.session(name).evolve(`${TASK} Case ${name}.`, named(name)),
    );
    const before = stage.bytes();
    const chat = stage.session("s3");
    expect(chat.press(undoOf(first!))).toContain("moved on from version 5 to version 6");
    expect(stage.bytes()).toEqual(before);
    // One by one, the latest first, both can be taken back.
    expect(chat.press(undoOf(second!))).toContain("back at version 5");
    expect(chat.press(undoOf(first!))).toContain("back at version 4");
  });

  it("undo of an upgrade already taken back leaves the new version of that number alone", () => {
    const chat = stage.session();
    const first = chat.evolve(TASK, named("first"));
    chat.press(undoOf(first));
    chat.evolve(`${TASK} Again.`, named("second"));
    expect(stage.version()).toBe(5);
    const before = stage.bytes();
    expect(chat.press(undoOf(first))).toContain("already taken back");
    expect(stage.bytes()).toEqual(before);
  });

  // The report's card tells from what the command printed whether its button did its work, and
  // knows its own button by the run in it (`tookBack` in packages/ui).
  it("undo prints what the report's card goes by", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    expect(undoOf(report)).toContain(stage.records()[0]!.run);
    expect(chat.press(undoOf(report))).toMatch(/^Undone: /);
    expect(chat.press(undoOf(report))).toMatch(
      /^Nothing was undone: .*\balready taken back on \d{4}-\d{2}-\d{2}/,
    );
  });

  it("undo that does not say which upgrade is meant changes nothing and asks", () => {
    const chat = stage.session();
    chat.evolve(TASK, BETTER);
    expect(chat.press("Undo this upgrade")).toContain("Ask the user");
    expect(stage.version()).toBe(5);
  });

  it("nothing is added to other messages while the mode is off", () => {
    expect(stage.session().sendPlain("Undo this upgrade of my database, please")).toBe("");
  });

  it("undo leaves a Skill the user edited since, and says so", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    stage.write("skills/refund-dates-1/SKILL.md", "my own text");
    expect(chat.press(undoOf(report))).toContain("skills/refund-dates-1/SKILL.md");
    expect(stage.read("skills/refund-dates-1/SKILL.md")).toBe("my own text");
    expect(stage.version()).toBe(4);
  });

  it("a run that rewrites the same Skill has to pass the exam the Skill was accepted with", () => {
    const lesson = (text: string) => ({
      ...BETTER,
      lesson: () => skillLesson("refund-dates", text),
    });
    const method = skillLesson().text;
    stage.session("s1").evolve(TASK, lesson(method));
    const tasks: string[] = [];
    const report = stage.session("s2").evolve("Same kind, other goods. What do we refund?", {
      ...lesson(`${method} Then do it once more.`),
      sibling: { title: "New one", task: "A fresh sibling", answer_key: "1", criteria },
      act: ({ kind, brief, onSibling }) => {
        if (kind === "work" && onSibling) tasks.push(brief);
      },
    });
    expect(tasks).toHaveLength(2);
    expect(report).toContain('"name":"Another refund"');
    expect(stage.version()).toBe(6);
  });

  it("the next report says how many files were changed without a test", () => {
    stage.session("s1").evolve(TASK, BETTER);
    stage.write("AGENTS.md", "# Notes\nedited by hand\n");
    const report = stage.session("s2").evolve(TASK, { old: [5] });
    expect(report).toContain("untested={1}");
  });

  it("what the user says the standard missed becomes a rule of the next run on the same task", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    const send = /label="Add to the standard" send="([^"]+)" \/>/.exec(report)![1]!;
    const context = chat.send(`${send}say when the money arrives`);
    expect(context).toContain('"mandatory": true');
    expect(context).toContain("the amount is right");
    chat.begin();
    expect(chat.current().request).toContain(TASK);
    expect(chat.current().request).toContain("say when the money arrives");
  });
});

it("reports in Chinese to a Chinese request", () => {
  const chat = stage.session();
  const report = chat.evolve("顾客退三件商品，一共退多少钱？", BETTER);
  expect(report).toContain("智能体从版本 4 升级到版本 5");
  const undo = /label="撤销这次升级" send="([^"]+)" anytime/.exec(report)![1]!;
  expect(chat.press(undo)).toContain("back at version 4");
});
