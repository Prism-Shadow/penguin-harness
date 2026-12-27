/** What the user reads of a result's worth: only what a test or a judge bears out. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { behaviour, programAnswer, withoutFolders } from "../hooks/shown.mjs";
import { BETTER, onStage, prop, SLOW, stage, TASK } from "./play";
import { evolve, program } from "./program";
import { lessonMeta, skillLesson } from "./stage";

vi.setConfig(SLOW);
onStage({ scored: true });

describe("an answer that says some folder was left as it was", () => {
  const says = { ...BETTER, concludes: () => "60. The Workspace remains untouched" };

  it("reaches neither a judge nor the user with it", () => {
    const seen: string[] = [];
    const chat = stage.session();
    chat.evolve(TASK, {
      ...says,
      act: ({ kind, dir }) => {
        if (kind === "judge") seen.push(fs.readFileSync(path.join(dir, "A/answer.md"), "utf8"));
      },
    });
    expect(seen).not.toHaveLength(0);
    expect(`${seen.join()}${chat.said.join()}`).toContain("It is 60.");
    expect(`${seen.join()}${chat.said.join()}`).not.toContain("untouched");
  });

  it("keeps it when the task is about folders", () => {
    const chat = stage.session();
    chat.evolve(`${TASK} Tidy up the folder, too.`, says);
    expect(chat.said.join()).toContain("The Workspace remains untouched");
  });

  it.each([
    ["Saved as a.md (in the scratchpad folder, Workspace unchanged).", "Saved as a.md."],
    ["All limits were checked, and the Workspace was not modified.", "All limits were checked."],
    ["已核对各项金额，工作区未改动。", "已核对各项金额。"],
    ["意见已保存到 `a.md`（位于指定的目录下，工作区未改动）。", "意见已保存到 `a.md`。"],
    ["The folder has three files.\n\nNothing in the Workspace was changed.\n\nDone.", null],
    ["```\nworkspace unchanged\n```", "```\nworkspace unchanged\n```"],
  ])("loses only that remark: %s", (text, left) => {
    expect(withoutFolders(text, TASK)).toBe(left ?? "The folder has three files.\n\nDone.");
  });
});

describe("the words that come with a program", () => {
  const TEXT = `Here is \`bot.py\` (100 lines, standard library only).

It supports:
- two orders at once
- corrections

Run it with:

\`\`\`bash
python3 bot.py  # handles stdin
\`\`\`

It remembers what was said. Verified with 40 inputs. The total comes last.

Limits:
- It does not understand dates in words.`;

  it("say where it is, how to start it and what it does not do, and nothing of how it behaves", () => {
    expect(behaviour(TEXT)).toEqual([
      "It supports:",
      "- two orders at once",
      "- corrections",
      "It remembers what was said.",
      "Verified with 40 inputs.",
    ]);
    expect(programAnswer(TEXT, [])).toBe(`Here is \`bot.py\` (100 lines, standard library only).

Run it with:

\`\`\`bash
python3 bot.py  # handles stdin
\`\`\`

The total comes last.

Limits:
- It does not understand dates in words.`);
  });

  it("lose the sentence a judge found wrong, which he names by its first words", () => {
    const wrong = [{ part: "The total comes" }];
    expect(programAnswer("It is in `a.py`. The total comes last.", wrong)).toBe("It is in `a.py`.");
  });

  it("are shown without praise from the first result on, which keeps its author's words for the judges", () => {
    const seen: string[] = [];
    const { chat } = evolve({
      concludes: (kind) =>
        kind === "work" ? "in calc.awk. It handles all numbers" : "in calc.awk",
      act: ({ kind, dir }) => {
        if (kind === "review") seen.push(fs.readFileSync(path.join(dir, "work/answer.md"), "utf8"));
      },
    });
    expect(chat.said.join("\n")).toContain("quality 16. It is in calc.awk.");
    expect(chat.said.join("\n")).not.toContain("handles all numbers");
    expect(seen.join()).toContain("It handles all numbers.");
  });

  it("go back to their author with praise, and reach the user without what a judge found wrong", () => {
    let told = "";
    const { chat, report } = evolve({
      first: 4,
      adds: "False: the sum is always there.",
      act: ({ kind, dir }) => {
        if (kind !== "optimize" || told) return;
        fs.writeFileSync(path.join(dir, "files/calc.awk"), program("n < 10")["calc.awk"]);
        fs.writeFileSync(path.join(dir, "answer.md"), "It is in calc.awk. It handles all numbers.");
        fs.writeFileSync(path.join(dir, "log.json"), '{"faults":[],"added":[]}');
        stage.check(dir);
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain('that it was tested: "It handles all numbers."');
    expect(prop(report, "outcome")).toBe("improved");
    expect(chat.said.join("\n")).toContain("quality 16 improved");
    expect(chat.said.join("\n")).not.toMatch(/the sum is always there/);
  });
});

describe("what the card says", () => {
  it("is better about a program are numbers from tests, by the kind of input", () => {
    const { report } = evolve();
    const better = prop(report, "better");
    expect(better.length).toBeGreaterThan(0);
    for (const row of better) {
      expect(row.what).toMatch(/^In the \d+ test inputs (with|where|right|of) /);
      expect(Number.parseInt(row.after)).toBeGreaterThan(Number.parseInt(row.before));
    }
  });

  it("was wrong with a program is what tests show, with their number, and no reader's word alone", () => {
    const { report } = evolve({
      act: ({ kind, dir }) => {
        if (kind !== "review") return;
        const failed = JSON.parse(fs.readFileSync(path.join(dir, "failed-trials.json"), "utf8"));
        const causes = [
          { cause: "It has no comments.", trials: [] },
          { cause: "The limit was left out.", trials: failed.map((t: { id: string }) => t.id) },
        ];
        const file = path.join(dir, "review.json");
        const sheet = JSON.parse(fs.readFileSync(file, "utf8"));
        fs.writeFileSync(file, JSON.stringify({ ...sheet, causes }));
      },
    });
    const causes = prop(report, "causes");
    expect(causes).toHaveLength(1);
    expect(causes[0]).toMatch(
      /^The limit was left out \(in (\d+) test inputs; \1 of them come out right now\)$/,
    );
    // That is what the tests show, and no more.
    expect(report).toMatch(/\n\/>\n\nOther wordings of the same thing can still fail\.\n/);
  });

  it("is better about a text is not said where a judge doubts the place it rests on", () => {
    const { meta, text } = skillLesson();
    const row = (what: string, words: string) => ({
      what,
      before: "missing",
      after: "there",
      words,
    });
    const report = stage.session().evolve(TASK, {
      ...BETTER,
      first: 4,
      rounds: [16],
      with: 16,
      adds: "The way: 3 times 20.\nClaim: the shop pays the parcel.",
      act: ({ kind, dir }) => {
        if (kind !== "lesson") return;
        const better = [row("The sum", "The way: 3"), row("The parcel", "Claim: the shop pays")];
        fs.writeFileSync(path.join(dir, "lesson.json"), lessonMeta(dir, { ...meta, better }));
        fs.writeFileSync(path.join(dir, "lesson.md"), text);
        expect(stage.check(dir).text).toContain("OK");
        return true;
      },
    });
    expect(prop(report, "better")).toEqual([
      { what: "The sum", before: "missing", after: "there" },
    ]);
  });

  it("goes back to the author of the lesson when it does not stand in the better result", () => {
    let told = "";
    stage.session().evolve(TASK, {
      ...BETTER,
      act: ({ kind, dir }) => {
        if (kind !== "lesson" || told) return;
        const { meta, text } = skillLesson();
        const better = [{ ...meta.better[0]!, words: "The parcel is free" }];
        fs.writeFileSync(path.join(dir, "lesson.json"), JSON.stringify({ ...meta, better }));
        fs.writeFileSync(path.join(dir, "lesson.md"), text);
        told = stage.check(dir).text;
      },
    });
    expect(told).toContain('"The sum": its `words` do not stand in after/');
  });
});
