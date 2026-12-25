import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BETTER, SKILL, SLOW, TASK, above, onStage, prop, row, stage } from "./play";
import { factual, lessonMeta, skillLesson, type Script } from "./stage";

vi.setConfig(SLOW);
onStage({ scored: true });

describe("a lesson", () => {
  it("that does worse on another task is not kept, and the user still gets the better result", () => {
    const before = stage.bytes();
    const report = stage.session().evolve(TASK, { ...BETTER, with: 4 });
    expect(report).toContain("quality 12 improved");
    expect(report).toContain("Your result went from 67 to 83 of 100 points");
    expect(report).toContain("You keep the better result above.");
    expect(prop(report, "check")).toMatchObject({
      name: "Another refund 1",
      from: 67,
      to: 50,
      kind: "sibling",
    });
    expect(report).not.toContain("saved");
    expect(stage.bytes()).toEqual(before);
  });

  it("is written and tried while the gain is being confirmed, and thrown away with a refused one", () => {
    const seen: string[] = [];
    const given: Record<string, string> = {};
    let judged = 0;
    const chat = stage.session();
    const { meta, text } = skillLesson();
    const report = chat.evolve(TASK, {
      ...BETTER,
      rounds: [12, 14],
      confirms: [0, -10, 0, 0],
      act: ({ kind, dir, lesson, task }) => {
        if (kind === "judge" && task === 0) judged += 1;
        if (kind === "lesson") {
          const nth = seen.push(fs.readFileSync(path.join(dir, "after", "answer.md"), "utf8"));
          fs.writeFileSync(path.join(dir, "lesson.json"), lessonMeta(dir, meta));
          fs.writeFileSync(path.join(dir, "lesson.md"), `${text} Lesson number ${nth}.`);
          expect(stage.check(dir).text).toContain("OK");
          return true;
        }
        if (kind === "work" && lesson)
          seen.push((given[path.basename(dir)] = /Lesson number \d/.exec(lesson)![0]));
      },
    });
    expect(prop(report, "outcome")).toBe("improved");
    expect(judged).toBe(5);
    expect(seen.filter((x) => x.includes("quality"))).toEqual([
      expect.stringContaining("quality 12"),
      expect.stringContaining("quality 14"),
    ]);
    expect(stage.read(SKILL)).toContain("Lesson number 2.");
    const { check, jobs } = chat.current();
    expect(check.helps).toBe(true);
    // The tries that count were made with the lesson that counts.
    const tries = jobs.filter(
      (j: { step: string }) => /with-\d$/.test(j.step) && j.step.includes("-with-"),
    );
    expect(tries).toHaveLength(4);
    for (const { id } of tries) expect(given[`task-${id}`]).toBe("Lesson number 2");
  });

  describe("that makes the answers to another task much longer", () => {
    /** With the first text its worker writes three times as much; the second text is `better` or not. */
    const play = (better: boolean) => {
      const briefs: string[] = [];
      const chat = stage.session();
      const report = chat.evolve(TASK, {
        ...BETTER,
        act: ({ kind, brief, lesson }, cast) => {
          if (kind === "lesson") briefs.push(brief);
          if (kind !== "work" || !lesson || (better && briefs.length > 1)) return;
          cast.answer = `The answer, quality 14.\n${"One more thing to think of. ".repeat(40)}`;
          return true;
        },
      });
      return { chat, report, briefs };
    };

    it("is written once more, and its author hears how much longer they got", () => {
      const { chat, report, briefs } = play(true);
      expect(briefs).toHaveLength(2);
      expect(briefs[0]).not.toContain("the second text");
      expect(briefs[1]).toMatch(/had \d{3} characters, without it \d\d/);
      expect(prop(report, "outcome")).toBe("improved");
      // Nobody has judged the long ones.
      const judged = chat.current().jobs.filter((j: { step: string }) => /try-/.test(j.step));
      expect(judged).toHaveLength(4);
    });

    it("does not keep the better result from the user, whoever is the first to see that", () => {
      const chat = stage.session();
      // The judges of the gain are the last to end, and whoever still waits sees that at once.
      chat.othersLook = true;
      chat.next = (ids) => {
        const judges = chat
          .current()
          .crew.filter((w: { turns: string[][] }) => /confirm/.test(w.turns.flat().join()))
          .map((w: { subagent: string }) => w.subagent);
        return Math.max(...ids.map((id, i) => (judges.includes(id) ? i + 1 : 0)));
      };
      let lessons = 0;
      chat.send(TASK);
      chat.start();
      const script: Script = {
        ...BETTER,
        act: ({ kind, lesson }, cast) => {
          if (kind === "lesson") lessons += 1;
          if (kind !== "work" || !lesson || lessons > 1) return;
          cast.answer = `The answer, quality 14.\n${"One more thing to think of. ".repeat(40)}`;
          return true;
        },
      };
      chat.until(() => chat.said.some((text) => text.includes('phase="verify"')), script);
      expect(chat.said.at(-1)).toContain("quality 12 improved");
      chat.play(script);
      expect(lessons).toBe(2);
      expect(chat.event).toMatchObject({ outcome: "improved" });
    });

    it("is not kept when that happens again, even if judges like them better", () => {
      const before = stage.bytes();
      const { report, briefs } = play(false);
      expect(briefs).toHaveLength(2);
      expect(prop(report, "outcome")).toBe("rolled_back");
      expect(report).toMatch(/only got longer \(\d\d → \d{3,4} characters\)/);
      expect(report).toMatch(
        /The Agent stays at version 4:[^\n]*You keep the better result above\./,
      );
      expect(stage.bytes()).toEqual(before);
    });
  });

  it("is tried on the task itself where there is no other of its kind", () => {
    const report = stage.session().evolve(TASK, { ...BETTER, alone: true });
    expect(prop(report, "check")).toMatchObject({ kind: "retest", from: 67, to: 83 });
    expect(stage.version()).toBe(5);
  });

  it.each(["Learned to check dates with a command.", "学会了用命令核对日期。"])(
    "that is summed up as news about the Agent and not as an instruction is sent back: %s",
    (summary) => {
      const { told, report } = handedIn({ meta: { summary } });
      expect(told).toContain("must be an instruction");
      expect(report).toContain(skillLesson().meta.summary);
      expect(report).not.toContain(summary);
    },
  );

  it("that repeats this case's figures is sent back to its author", () => {
    const { told } = handedIn({ more: " The result is 1234.5." }, `${TASK} It says 1,234.50.`);
    expect(told).toContain("repeats figures of this one case");
    expect(stage.read(SKILL)).not.toContain("1234.5");
  });

  it("that names more causes than the card has room for is sent back", () => {
    const { told, report } = handedIn({ meta: { causes: [1, 2, 3, 4, 5] } });
    expect(told).toContain("needs 1 to 4");
    expect(prop(report, "causes")).toEqual(["The dates were worked out in the head."]);
  });

  /** A run whose author first hands in a lesson that is wrong somewhere. */
  function handedIn(wrong: { meta?: object; more?: string }, task = TASK) {
    let told = "";
    const report = stage.session().evolve(task, {
      ...BETTER,
      act: ({ kind, dir }) => {
        if (kind !== "lesson" || told) return;
        const { meta, text } = skillLesson();
        const lesson = lessonMeta(dir, { ...meta, ...wrong.meta });
        fs.writeFileSync(path.join(dir, "lesson.json"), lesson);
        fs.writeFileSync(path.join(dir, "lesson.md"), `${text}${wrong.more ?? ""}`);
        told = stage.check(dir).text;
      },
    });
    return { told, report };
  }
});

describe("who gets to see what", () => {
  it("the first result is asked for in the user's words, without a hint at scores or the mode", () => {
    let brief = "";
    stage.session().evolve(TASK, {
      ...BETTER,
      act: (job) => {
        if (job.kind === "work" && job.task === 0) brief ||= job.brief;
      },
    });
    expect(brief).toContain(TASK);
    expect(brief).not.toMatch(/the amount is right|points|score|evolution|judge/i);
  });

  it("a judge can tell neither the version, the round, the lesson's name nor the order", () => {
    const seen: string[] = [];
    const orders: string[] = [];
    stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir, brief }) => {
        if (kind !== "judge") return;
        const texts = ["A", "B"].map((l) =>
          fs.readFileSync(path.join(dir, l, "answer.md"), "utf8"),
        );
        orders.push(texts.join());
        seen.push(brief);
      },
    });
    expect(seen.join()).not.toMatch(/refund-dates|round-\d|base-|version 4|with(out)?-\d/);
    // The two who confirm the gain read the results in opposite orders.
    expect(orders[1]).not.toBe(orders[2]);
  });

  it("a subagent that does two jobs in a row has seen nothing in the first that could sway the second", () => {
    const found = [{ words: "What do we refund", what: "the refund", value: "60" }];
    const chat = stage.session();
    chat.evolve(
      TASK,
      {
        ...{ ...BETTER, rounds: [12, 14], confirms: [0, -10, 0, 0] },
        ...{ key: [found, found], checkKey: [found, found], concludes: () => "60" },
      },
      { context: "", criteria: factual },
    );
    const did: Record<string, string[]> = {};
    for (const { worker, step } of chat.current().jobs) if (worker) (did[worker] ??= []).push(step);
    const several = Object.values(did).filter((steps) => steps.length > 1);
    expect(several.length).toBeGreaterThan(0);
    // Whoever made a result judges none, but may say what was learned from it.
    const made = several.filter((steps) => steps.some((s) => /base|round|lesson|with/.test(s)));
    for (const steps of made)
      expect(steps.map((s) => s.replace(/[-~\d]+$/, "")).sort()).toEqual(["lesson", "round"]);
    // Nobody judges the same results twice.
    for (const steps of several.filter((x) => !made.includes(x)))
      expect(steps.filter((s) => /^(review|settle|score|confirm)/.test(s))).toHaveLength(1);
  });

  it("a reviewer gets the answer only after writing down what is correct", () => {
    const seen: [string, string[]][] = [];
    const opens: Script["opens"] = (dir, kind) => {
      if (kind === "review") seen.push([stage.check(dir).text, fs.readdirSync(dir)]);
    };
    stage.session().evolve(TASK, { ...BETTER, opens }, { context: "", criteria: factual });
    expect(seen.length).toBeGreaterThan(0);
    for (const [refused, files] of seen) {
      expect(refused).toContain("expected is empty");
      expect(files).not.toContain("work");
    }
  });
});

describe("the trial of a lesson", () => {
  const trial = (tries: number[]) => {
    let nth = 0;
    const chat = stage.session();
    const report = chat.evolve(TASK, {
      ...BETTER,
      act: ({ kind, lesson }, cast) => {
        if (kind !== "work" || !lesson) return;
        cast.answer = `The answer, quality ${tries[nth++ % tries.length]}.`;
        return true;
      },
    });
    return { chat, report };
  };

  it("needs four tries on either side, and at least 5 points more on average", () => {
    const { chat, report } = trial([8, 8, 8, 12]);
    expect(prop(report, "check")).toMatchObject({ from: 67, to: 71 });
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(above(chat.said.at(-1)!)).toBe(
      "The Agent stays at version 4: with what worked here, another task did not come out at least 5 points better (67 → 71). You keep the better result above.",
    );
    expect(stage.version()).toBe(4);
    const tries = chat.current().jobs.map((j: { step: string }) => j.step);
    for (const side of ["with", "without"])
      expect(tries.filter((s: string) => s.startsWith(`case-1-${side}-`))).toHaveLength(4);
  });

  it("is passed by one that brings that much", () => {
    const { report } = trial([8, 12, 8, 12]);
    expect(prop(report, "check")).toMatchObject({ from: 67, to: 75 });
    expect(prop(report, "outcome")).toBe("improved");
  });

  describe("comes after somebody has read it who has nothing but it and that task", () => {
    const step = "Then work out the difference with a command";
    const why = "No command that says what is right is there.";

    it("whose word on a step he cannot carry out goes back to the author, once", () => {
      const authors: string[] = [];
      const read: string[] = [];
      const given: string[] = [];
      const { meta, text } = skillLesson();
      const chat = stage.session();
      const report = chat.evolve(TASK, {
        ...BETTER,
        cannot: [[{ step, why }], [{ step, why }]],
        act: ({ kind, dir, brief, lesson }) => {
          if (kind === "read") read.push(brief);
          if (kind === "work" && lesson) given.push(lesson);
          if (kind !== "lesson") return;
          authors.push(brief);
          fs.writeFileSync(path.join(dir, "lesson.json"), lessonMeta(dir, meta));
          fs.writeFileSync(path.join(dir, "lesson.md"), `${text} Text ${authors.length}.`);
          expect(stage.check(dir).text).toContain("OK");
          return true;
        },
      });
      expect(read).toHaveLength(1);
      expect(read[0]).toContain(text);
      expect(read[0]).toContain("Another customer, number 1");
      expect(read[0]).not.toMatch(/quality|points|score of/);
      expect(authors).toHaveLength(2);
      expect(authors[1]).toContain(`- "${step}": ${why}`);
      expect(given).toHaveLength(4);
      for (const lesson of given) expect(lesson).toContain("Text 2.");
      expect(prop(report, "outcome")).toBe("improved");
      expect(stage.read(SKILL)).toContain("Text 2.");
    });

    it("who is asked again when he names a step that is not in it", () => {
      let told = "";
      stage.session().evolve(TASK, {
        ...BETTER,
        act: ({ kind, dir }) => {
          if (kind !== "read") return;
          const cannot = [{ step: "Ask the shop", why }];
          fs.writeFileSync(path.join(dir, "read.json"), JSON.stringify({ cannot }));
          told = stage.check(dir).text;
        },
      });
      expect(told).toContain("must be words of the text, copied exactly");
    });
  });
});
