/** A result that cannot be run: it is measured by situations of its use, which others write. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  above,
  BETTER,
  buttons,
  details,
  onStage,
  prop,
  sends,
  situations,
  SLOW,
  stage,
  TASK,
} from "./play";
import { type Chat, criteria, factual, moments, type Script, stepOf } from "./stage";

vi.setConfig(SLOW);
onStage();

/** The first result handles the first 40 of 80 new situations; the second one those, and others. */
const wins = (won: number, lost: number): Script => ({
  first: 8,
  rounds: [12],
  handles: (n, improved, open) => {
    if (open || !improved) return n <= 40;
    return n > lost && n <= 40 + won;
  },
});
const TIE = wins(3, 0);
/** How often somebody was there for a part. */
const done = (chat: Chat, part: RegExp) =>
  chat.current().jobs.filter((j: { step: string }) => part.test(j.step)).length;
const everythingIn = (dir: string) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => fs.readFileSync(path.join(f.parentPath, f.name), "utf8"))
    .join("\n");

describe("a second version of a text", () => {
  it("is the user's when it handles enough more situations nobody had seen, told in situations and not in points", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    const [handover] = report.split("\n\nNew conversations");
    expect(above(handover!)).toBe("**Of 80 situations your result now handles 60, before 40.**");
    expect(situations(report)).toEqual({ passed: [40, 60], total: 80 });
    expect(chat.heard).toContain("tried in 60 situations of its use and handles 32 of them");
    expect(handover).not.toMatch(/points|judge|scores=/);
    expect(prop(report, "outcome")).toBe("improved");
    expect(stage.version()).toBe(5);
    expect(stage.records().at(-1)!.confirmations).toMatchObject([
      { step: "round-1", passed: true, situations: { won: 20, lost: 0, of: 80 } },
    ]);
  });

  it.each([
    [4, 0, false],
    [5, 0, true],
    [9, 5, false],
    [10, 5, true],
  ])("with %i situations won and %i lost: a gain is %s", (won, lost, gain) => {
    const report = stage.session().evolve(TASK, wins(won, lost));
    expect(prop(report, "best")).toBe(gain ? "Round 1" : "First try");
    expect(situations(report).passed).toEqual([40, 40 + won - lost]);
  });

  it("that is no gain leaves the first result standing, and nothing is learned from it", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, TIE);
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(prop(report, "rejected")).toEqual([
      {
        version: "Round 1",
        reason: "Right in 3 more situations, wrong in 0 that the first gets right: not enough",
      },
    ]);
    expect(done(chat, /lesson|case-/)).toBe(0);
    expect(chat.said.join()).not.toContain("quality 12");
    expect(stage.version()).toBe(4);
  });

  it.each([
    ["a gain", BETTER],
    ["no gain", TIE],
  ])("starts nobody in vain, with %s", (_, script) => {
    const chat = stage.session();
    chat.evolve(TASK, script);
    const idle = chat.current().crew.filter((w: { job?: string }) => !w.job);
    expect(idle).toEqual([]);
  });

  it("that is no gain still tells the user what two readers found false in the result he keeps", () => {
    const chat = stage.session();
    chat.evolve(TASK, { ...TIE, concludes: () => "60.\nFalse: the shop pays the parcel" });
    expect(chat.said.at(-1)).toContain("False: the shop pays the parcel");
    expect(chat.said.at(-1)).toMatch(/both|two/i);
  });

  it("is told of in Chinese to a Chinese user", () => {
    const report = stage.session().evolve("客户退回三件商品，应该退多少钱？", BETTER);
    expect(report).toContain("**80 个情境里，你的结果现在能应对 60 个，初版 40 个**。");
    expect(details(report)).toContain("至少要多应对 5 个情境");
  });

  it("is not claimed to be better when too few new situations could be written", () => {
    const report = stage.session().evolve(TASK, {
      ...BETTER,
      moments: (author) => (author > 5 ? null : moments(author)),
    });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(details(report)).toContain("Too few new situations could be written");
  });

  it("gets a new try when the user has it go on, with the earlier one to take from", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, TIE);
    const seen: string[] = [];
    chat.send(sends(report, "Keep improving"));
    chat.goOn();
    chat.play({
      ...BETTER,
      rounds: [13],
      act: ({ kind, dir }) => {
        if (kind === "optimize")
          seen.push(fs.readFileSync(path.join(dir, "others/1/answer.md"), "utf8"));
      },
    });
    expect(seen).toEqual([expect.stringContaining("quality 12 improved")]);
    expect(prop(chat.report(), "versions")).toEqual(["First try", "Round 1", "Round 2"]);
    expect(prop(chat.report(), "best")).toBe("Round 2");
  });

  it("does not reach a user who stops the run before it is known to be better", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    chat.until(() => done(chat, /^sealedmark/) > 0, BETTER);
    chat.stopByHand();
    expect(chat.said.at(-1)).toContain("the first result above stands");
    expect(chat.said.join()).not.toContain("quality 12");
  });
});

describe("the better text", () => {
  /** The user presses stop in the turn right before the one that was to show it. */
  const stoppedBeforeShown = () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    // Whoever writes the lesson comes home last, so somebody can be started for it at once.
    chat.next = (ids) => {
      const lesson = chat.current().crew.find((w: { for: string }) => w.for === "lesson");
      return Math.max(
        0,
        ids.findIndex((id) => id !== lesson?.subagent),
      );
    };
    chat.onStart = () => void (chat.cut ||= chat.current().handover !== undefined);
    chat.until(() => chat.current().status !== "running", BETTER);
    expect(chat.said.join()).not.toContain("quality 12");
    return chat;
  };

  it("comes with the next turn when the user stopped the one that was to show it", () => {
    const chat = stoppedBeforeShown();
    chat.sendPlain("What happened?");
    chat.endTurn("You stopped it.");
    expect(chat.report()).toMatch(/quality 12 improved[^]*now handles 60, before 40/);
    expect(chat.report()).toContain("because you stopped the trial");
  });

  it("is named to the main Agent when the user goes on with another task instead", () => {
    const told = stoppedBeforeShown().send("Another task");
    const file = /Its result is in (\S+);/.exec(told)![1]!;
    expect(fs.readFileSync(file, "utf8")).toContain("quality 12 improved");
  });
});

describe("a run on a text", () => {
  it("gets to its end with fewer subagents at once than asked for", () => {
    const chat = stage.session();
    chat.room = 4;
    expect(situations(chat.evolve(TASK, BETTER)).passed).toEqual([40, 60]);
  });

  it("does over what one of them did not hand in", () => {
    let lost = 1;
    const chat = stage.session();
    chat.evolve(TASK, { ...BETTER, act: ({ kind }) => kind === "mark" && lost-- > 0 });
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it("keeps the better result when the lesson from it does no good, and the Agent as it was", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, { ...BETTER, with: 4 });
    expect(chat.said.join("\n")).toContain("quality 12 improved");
    expect(prop(report, "best")).toBe("Round 1");
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(stage.version()).toBe(4);
  });
});

describe("a first text that is good already", () => {
  /** It handles so many of the 60 situations it is tried in. */
  const good = (n: number): Script => ({ ...BETTER, first: 14, handles: (k) => k <= n });

  it("gets no second version from nine situations in ten on", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, good(54));
    expect(above(report)).toMatch(/^\*\*Your result was already good: it handles 54 of 60/);
    expect(prop(report, "outcome")).toBe("kept");
    expect(situations(report)).toEqual({ passed: [54], total: 60 });
    expect(done(chat, /^round|^sealed|^case-/)).toBe(0);
  });

  it("gets one below that", () => {
    const chat = stage.session();
    chat.evolve(TASK, good(53));
    expect(done(chat, /^round-1$/)).toBe(1);
  });

  it("has a statement put right that two readers show to be false, and nothing else changed", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, {
      ...good(60),
      concludes: () => "60.\nFalse: the shop pays the parcel",
    });
    const last = chat.said.at(-1)!.split("**Your result")[0]!;
    expect(above(report)).toContain("60 of 60 situations, and one wrong statement in it was");
    expect(last).toContain("The answer, quality 14. It is 60.");
    expect(last).not.toContain("the shop pays");
    expect(prop(report, "best")).toBe("First try");
    expect(done(chat, /^round/)).toBe(0);
  });

  describe("and does not handle every situation", () => {
    const FALSE = "False: the money comes in a week.";
    const RIGHT = "The money comes in 14 days.";
    const wrong = { concludes: () => `60.\n${FALSE}\nBring the receipt.` };
    /** What two readers find behind each of its two failures. */
    const found = (behind: Script["behind"], more: Script = {}) =>
      stage.session().evolve(TASK, { ...good(58), ...more, behind });

    it("shows the new wording where a false statement was behind one", () => {
      const report = found(
        (n) => (n === 59 ? { finding: "false", part: FALSE } : { finding: "missing" }),
        { ...wrong, mends: RIGHT },
      );
      expect(prop(report, "better")).toEqual([
        { what: moments(3)[18]!.situation, before: FALSE, after: RIGHT },
      ]);
      expect(prop(report, "causes")).toEqual([
        expect.stringMatching(/^"Case 3-20[^"]*": .*The result does not say it/),
      ]);
    });

    it("says of a statement that was taken out that it is gone", () => {
      const report = found(() => ({ finding: "false", part: FALSE }), wrong);
      expect(prop(report, "better")).toMatchObject([{ before: FALSE, after: "taken out" }]);
      expect(prop(report, "causes")).toBeUndefined();
    });

    it("says why each of the others was left as it is", () => {
      const report = found((n) => ({ finding: n === 59 ? "unclear" : "there" }));
      expect(prop(report, "better")).toBeUndefined();
      expect(prop(report, "causes")).toEqual([
        expect.stringContaining("it can be read otherwise"),
        expect.stringContaining("the readers did not find it"),
      ]);
    });

    it("does not claim a correction that did not hold", () => {
      const report = found(() => ({ finding: "false", part: FALSE }), {
        ...wrong,
        mendsBadly: true,
      });
      expect(prop(report, "better")).toBeUndefined();
      expect(prop(report, "causes")[0]).toContain("no correction of it held up");
    });

    it("sends a reader back who calls a passage false that he has not marked", () => {
      let told = "";
      found(() => ({ finding: "missing" }), {
        act: ({ kind, dir }) => {
          if (kind !== "veto" || told) return;
          const file = path.join(dir, "veto.json");
          const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
          const empty = JSON.stringify({
            ...sheet,
            wrong: { A: [] },
            ruled_out: { A: [] },
            situations: sheet.situations.map((row: object) => ({
              ...row,
              finding: "false",
              part: "The answer",
            })),
          });
          fs.writeFileSync(file, empty);
          told = stage.check(dir).text;
          fs.writeFileSync(file, JSON.stringify(sheet));
        },
      });
      expect(told).toContain("must be the first words of a passage that stands under `wrong`");
    });
  });
});

describe("a situation the user names himself", () => {
  it("is asked for by the card's button, and the next run on the task is tried in it", () => {
    const chat = stage.session();
    const report = chat.evolve(TASK, BETTER);
    expect(buttons(report)).toEqual(["Add a situation", "Undo this upgrade"]);
    const context = chat.send(`${sends(report, "Add a situation")}she has lost the receipt`);
    expect(context).not.toContain('"mandatory": true, taking');
    chat.begin();
    expect(chat.current().request).toContain(TASK);
    const told: Record<string, boolean> = {};
    chat.goOn();
    chat.play({
      ...BETTER,
      act: ({ kind, dir, brief }) => {
        if (kind === "moments") told[stepOf(dir)] = /the user has named it himself/.test(brief);
        if (kind === "moments") expect(brief).toContain("she has lost the receipt");
      },
    });
    expect(Object.keys(told).filter((step) => told[step])).toEqual(["moments-1"]);
  });
});

describe("what speaks against a second version that handles more", () => {
  const FALSE = "False: the shop pays the parcel.";
  const BANNED = "Banned: buy our new chair, too.";

  it.each([
    ["false", FALSE],
    ["ruled out by the user", BANNED],
  ])("is corrected in its place when it is %s, and the gain counts", (_, adds) => {
    const chat = stage.session();
    const report = chat.evolve(TASK, { ...BETTER, adds });
    expect(prop(report, "outcome")).toBe("improved");
    expect(chat.said.join("\n")).toContain("quality 12 improved");
    expect(chat.said.join("\n")).not.toContain(adds);
    expect(details(report)).toContain("found to be wrong or ruled out by you");
  });

  it("refuses the gain when it cannot be put right", () => {
    const report = stage.session().evolve(TASK, { ...BETTER, adds: FALSE, mendsBadly: true });
    expect(prop(report, "best")).toBe("First try");
    expect(situations(report).passed).toEqual([40, 60]);
    expect(prop(report, "rejected")[0].reason).toContain("wrong or was ruled out by you");
  });

  it("refuses it when it comes to another conclusion than the one worked out separately", () => {
    const found = [{ words: "What do we refund?", what: "the refund", value: "60" }];
    const report = stage.session().evolve(
      TASK,
      {
        ...BETTER,
        key: [found, found],
        concludes: (kind) => (kind === "work" ? "60" : "70"),
      },
      { context: "", criteria: factual },
    );
    expect(prop(report, "best")).toBe("First try");
    expect(prop(report, "rejected")[0].reason).toContain("another conclusion");
    expect(above(report)).toContain("They get 60 back.");
  });
});

describe("what the user asks of the form of a text", () => {
  /** A run in which the second version has a line more; what its author was told and given. */
  const asking = (wish: { words: string; count?: object }, line: string) => {
    const seen = { told: "", brief: "" };
    const chat = stage.session();
    const report = chat.evolve(
      `${TASK} ${wish.words}.`,
      {
        ...BETTER,
        act: ({ kind, dir, brief }, cast) => {
          if (kind !== "optimize" || seen.told) return;
          fs.writeFileSync(
            path.join(dir, "answer.md"),
            `The answer, quality 12 improved.\n${line}`,
          );
          fs.writeFileSync(
            path.join(dir, "log.json"),
            JSON.stringify({ faults: [{ fault: "a", change: "b" }], added: [] }),
          );
          Object.assign(seen, { told: cast.check(dir).text, brief });
          return seen.told.includes("OK");
        },
      },
      { context: "", criteria, wishes: [wish] },
    );
    return { ...seen, report };
  };
  const child = { words: "Write it for a child" };

  it("is shown with how the result will be tested, and told to whoever works it over", () => {
    const { brief } = asking(child, "Loose: terms of the trade.");
    const chat = stage.session("s2");
    chat.send(`${TASK} ${child.words}.`);
    expect(chat.begin({ context: "", criteria, wishes: [child] })).toContain(
      "What you asked of the form comes before any gain: “Write it for a child”.",
    );
    expect(brief).toContain('- "Write it for a child"');
  });

  it("refuses a gain when both readers find it kept less well, and the user reads why", () => {
    const { report } = asking(child, "Loose: terms of the trade.");
    expect(prop(report, "best")).toBe("First try");
    expect(situations(report).passed).toEqual([40, 60]);
    expect(prop(report, "rejected")[0].reason).toContain('keeps to "Write it for a child" less');
  });

  it("lets a gain count when only one of them finds that", () => {
    expect(prop(asking(child, "Slack: terms of the trade.").report, "best")).toBe("Round 1");
  });

  it("is counted by a script where it can be: a second version over the limit is sent back", () => {
    const { told } = asking(
      { words: "At most 6 words", count: { what: "words", most: 6 } },
      "Two more.",
    );
    expect(told).toContain("The result has 7 words, the first one 4, and 6 is the most");
  });
});

describe("who says whether a situation is handled", () => {
  it("is not one strict marker: what a second look finds right is right", () => {
    const report = stage.session().evolve(TASK, { first: 16, rounds: [16], marks: () => false });
    expect(situations(report)).toEqual({ passed: [60], total: 60 });
  });

  it("is told neither which version a sentence is from nor that there are versions", () => {
    const seen: string[] = [];
    stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir }) => {
        if (kind === "mark" || kind === "second") seen.push(everythingIn(dir));
      },
    });
    expect(seen.join()).not.toMatch(/\bversion\b|round-1|improved|quality \d/);
  });

  it("holds the result alone when he reads it: not the task, not what is right, not another version", () => {
    let reads = 0;
    stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir }) => {
        if (kind !== "use") return;
        reads += 1;
        const all = everythingIn(dir);
        expect(all).not.toMatch(/What do we refund|pays sum/);
        expect(all.match(/The answer, quality/g)).toHaveLength(1);
      },
    });
    expect(reads).toBe(9);
  });

  it("wrote it without the first result, which lies in the user's Workspace by then: one who read that is replaced", () => {
    const chat = stage.session();
    const long = Array.from({ length: 6 }, (_, i) => `Row ${i} of the plan somebody made for him.`);
    const briefs: string[] = [];
    chat.evolve(TASK, {
      ...BETTER,
      files: () => ({ "plan.md": long.join("\n") }),
      act: ({ kind, dir, brief }) => {
        if (kind !== "moments" || !stepOf(dir).endsWith("-4")) return;
        briefs.push(brief);
        const worker = [...chat.working.values()].find((w) => w.dir === dir)!;
        if (briefs.length === 1)
          chat.childTrace(worker.session, `cat ${stage.workspace}/plan.md`, long.join("\n"));
      },
    });
    expect(briefs).toHaveLength(2);
    // The folder he is sent to is another one.
    expect(briefs[0]).not.toContain(stage.workspace);
    expect(chat.event).toMatchObject({ outcome: "improved" });
  });

  it.each([
    ["by its path", () => `cat ${stage.workspace}/orders.csv`],
    ["by its path in the copy he is started in", (at: string) => `cat ${at}/orders.csv`],
    ["by its name alone, from where a command starts", () => "head -5 orders.csv"],
    ["with a search through all of it", () => "grep -rn sofa ."],
  ])("does not count when he read what the user gave, %s", (_, command) => {
    fs.writeFileSync(path.join(stage.workspace, "orders.csv"), "sofa,40");
    const chat = stage.session();
    let looked = "";
    chat.evolve(TASK, {
      ...TIE,
      opens: (dir, kind) => {
        if (kind !== "use" || looked) return;
        looked = stepOf(dir);
        const worker = [...chat.working.values()].find((w) => w.dir === dir)!;
        chat.childCalls(worker.session, {
          name: "exec_command",
          args: { cmd: command(worker.workspace) },
        });
      },
    });
    const tries = chat.current().jobs.filter((j: { step: string }) => j.step === looked);
    expect(tries.map((j: { state: string }) => j.state)).toEqual(["void", "done"]);
  });

  it("may read what lies in his own folder, also where a file of the user's has the same name", () => {
    fs.writeFileSync(path.join(stage.workspace, "plan.md"), "the user's");
    const chat = stage.session();
    chat.evolve(TASK, {
      ...TIE,
      opens: (dir, kind) => {
        if (kind !== "use") return;
        const worker = [...chat.working.values()].find((w) => w.dir === dir)!;
        const cmd = `cd ${dir}/files && cat plan.md`;
        chat.childCalls(worker.session, { name: "exec_command", args: { cmd } });
      },
    });
    const states = chat.current().jobs.map((j: { state: string }) => j.state);
    expect(states).not.toContain("void");
  });
});

describe("whoever works a text over", () => {
  it("sees what went wrong in the open situations, and never one of those that decide", () => {
    let given: { came_out: string; situation: string }[] = [];
    let all = "";
    stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir }) => {
        if (kind !== "optimize") return;
        given = JSON.parse(fs.readFileSync(path.join(dir, "moments.json"), "utf8"));
        all = everythingIn(dir);
      },
    });
    expect(given).toHaveLength(60);
    expect(given.slice(0, 28).every((m) => m.came_out === "wrong")).toBe(true);
    // The first three authors write the open ones, the other four the sealed ones.
    expect(all).toMatch(/Case 3-20/);
    expect(all).not.toMatch(/Case [4-7]-/);
  });

  it("is held against no sealed situation that nearly repeats an open one", () => {
    const words = "The parcel comes back on a Monday and one item is missing, who pays for it?";
    const report = stage.session().evolve(TASK, {
      ...BETTER,
      moments: (author) => {
        const [first, ...rest] = moments(author);
        return author === 1 || author === 4
          ? [{ ...first!, situation: words }, ...rest]
          : [first!, ...rest];
      },
      handles: (n, improved) => improved || n <= 40,
    });
    expect(situations(report).total).toBe(79);
  });
});

describe("the authors of the situations", () => {
  it("see no result, and one that asks for two things at once goes back", () => {
    let told = "";
    stage.session().evolve(TASK, {
      ...TIE,
      act: ({ kind, dir }) => {
        if (kind !== "moments" || told) return;
        expect(everythingIn(dir)).not.toContain("quality");
        const [first, ...rest] = moments(1);
        const right = "He refunds the chair and he ".repeat(6);
        const file = path.join(dir, "moments.json");
        fs.writeFileSync(file, JSON.stringify({ moments: [{ ...first, right }, ...rest] }));
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain("Only the one thing he has to do or know");
  });
});
