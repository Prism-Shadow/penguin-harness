import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BETTER, SLOW, TASK, details, onStage, prop, stage } from "./play";
import { evolve, own, program, sized, standard } from "./program";
import { criteria, type Script } from "./stage";

vi.setConfig(SLOW);
onStage();

/** A run of a task with something asked of the form. */
const wishing = (said: string, wish: object, script: Script) => {
  const chat = stage.session();
  const setup = { context: "", criteria, wishes: [{ words: said, ...wish }] };
  return { chat, report: chat.evolve(`${TASK} ${said}.`, script, setup) };
};

describe("what the user asks of the form", () => {
  it.each([
    [
      "words he never said",
      { words: "in a friendly tone" },
      "must be the user's own words, copied exactly",
    ],
    [
      "a number he never named",
      { words: "Keep it short", count: { what: "words", most: 100 } },
      "leave it out where the user named none",
    ],
  ])("is written down in his words: %s are sent back", (_, wish, why) => {
    const chat = stage.session();
    chat.send(`${TASK} Keep it short.`);
    expect(chat.begin({ context: "", criteria, wishes: [wish] })).toContain(why);
    expect(chat.begin({ context: "", criteria, wishes: [{ words: "Keep it short" }] })).toContain(
      "Keep it short",
    );
  });

  describe("and can be counted", () => {
    /** An improved answer with so many more words than the first; what its author is told. */
    const handedIn = (said: string, count: object, more: number) => {
      const told: string[] = [];
      const { report } = wishing(
        said,
        { count },
        {
          ...BETTER,
          first: 8,
          act: ({ kind, dir }, cast) => {
            if (kind !== "optimize" || told.length > 0) return;
            const words = fs.readFileSync(path.join(dir, "answer.md"), "utf8").trim();
            fs.writeFileSync(path.join(dir, "answer.md"), `${words}${" more".repeat(more)}`);
            fs.writeFileSync(
              path.join(dir, "log.json"),
              JSON.stringify({ faults: [{ fault: "a", change: "b" }], added: [] }),
            );
            told.push(cast.check(dir).text);
          },
        },
      );
      return { told: told[0], report };
    };

    /** A first result of 100 characters without white space and an improved one of `now`. */
    const grown = (now: number, said = "Keep it short", count: object = { what: "words" }) => {
      const length = (text: string) => text.replace(/\s/g, "").length;
      const script: Script = {
        ...BETTER,
        concludes: (kind) =>
          kind === "optimize"
            ? "x".repeat(now - length("The answer, quality 12 improved. It is ."))
            : "x".repeat(100 - length("The answer, quality 8. It is .")),
      };
      return wishing(said, { count }, script).report;
    };

    it.each([
      ["says nothing of a result that is a tenth longer", 110, null],
      [
        "says by how much one is that grew more",
        125,
        "It is 25% longer than the first result (100",
      ],
    ])("%s", (_, now, says) => {
      const report = grown(now);
      expect(prop(report, "outcome")).not.toBe("rolled_back");
      expect(prop(report, "best")).toBe("Round 1");
      if (says) expect(report).toContain(says);
      else expect(report).not.toContain("longer than the first result");
    });

    it("takes none that is more than a quarter longer, and says that this was the reason", () => {
      const report = grown(126);
      expect(prop(report, "best")).toBe("First try");
      expect(report).toContain(
        "One version was sent back for its length: it was 26% longer than the first result (100 → 126 characters, white space not counted); you had asked: “Keep it short”.",
      );
    });

    it.each([
      ["lets it use the room he gave", 6, "OK"],
      ["holds it to his number", 7, "10 is the most it may have"],
    ])("%s", (_, more, says) => {
      const { told } = handedIn("At most 10 words", { what: "words", most: 10 }, more);
      expect(told).toContain(says);
    });
  });

  const short = { ...standard, wishes: [{ words: TASK.slice(0, 20), count: { what: "lines" } }] };
  const longer = (source: string, lines: number) => `${source}${"# more\n".repeat(lines)}`;

  it("is kept by a program: the start is the best of those not much longer than the first", () => {
    const files = (kind: string, nth: number) => {
      // The second is right nearly everywhere and three times as long, the third in fewer cases.
      const small = kind !== "work" ? "n < 10" : ["yes", "n < 10", "n < 10 || n > 30"][nth]!;
      const { "calc.awk": source } = program(small ?? "yes");
      return { "calc.awk": longer(source!, kind === "work" && nth === 1 ? 30 : 0) };
    };
    const seen: string[] = [];
    const { chat, report } = evolve(
      {
        files,
        opens: (dir, kind) => {
          if (kind === "optimize")
            seen.push(fs.readFileSync(path.join(dir, "best/files/calc.awk"), "utf8"));
        },
      },
      short,
    );
    expect(own(chat).chosen).toMatchObject({ fit: 3 });
    expect(seen[0]).toContain("n > 30");
    expect(details(report)).toContain("that keeps to what you asked of the form (3 of the 4 do)");
  });

  it.each([
    [
      "he asked for short: fewer lines with more on them are no shorter",
      { words: TASK.slice(0, 20), count: { what: "lines" } },
      [501, 11],
      "The result has 501 characters, white space not counted, the first one 400, and 500 is the most it may have",
    ],
    [
      "he set a limit in lines: a line more",
      { words: "20 lines at most", count: { what: "lines", most: 20 } },
      [410, 21],
      "The result has 21 lines, the first one 10, and 20 is the most it may have",
    ],
    [
      "he set a limit in lines: more on them than on ordinary ones",
      { words: "20 lines at most", count: { what: "lines", most: 20 } },
      [801, 20],
      "The result has 801 characters, white space not counted, the first one 400, and 800 is the most it may have",
    ],
  ])("sends back a better program where %s", (_, wish, [characters, lines], says) => {
    let told = "";
    const { report } = evolve(
      {
        files: (kind) => sized(kind === "work" ? "yes" : "n < 10", 400),
        act: ({ kind, dir }, cast) => {
          if (kind !== "optimize" || told) return;
          const { "calc.awk": source } = sized("n < 10", characters!, lines);
          fs.writeFileSync(path.join(dir, "answer.md"), "quality 16 improved. It is in calc.awk.");
          fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ faults: [], added: [] }));
          fs.writeFileSync(path.join(dir, "files/calc.awk"), source!);
          told = cast.check(dir).text;
        },
      },
      { ...standard, wishes: [wish] },
      `${TASK} 20 lines at most.`,
    );
    expect(told).toContain(says);
    // What was handed in after that is taken, so nobody hears of the length.
    expect(prop(report, "outcome")).toBe("improved");
    expect(report).not.toContain("sent back for its length");
  });

  it("lets a program have the lines he allows, however short the first one was", () => {
    const { report } = evolve(
      { files: (kind) => (kind === "optimize" ? sized("n < 10", 720, 18) : sized("yes", 400)) },
      {
        ...standard,
        wishes: [{ words: "20 lines at most", count: { what: "lines", most: 20 } }],
      },
      `${TASK} 20 lines at most.`,
    );
    expect(report).toContain(
      "It is 80% longer than the first result (400 → 720 characters, white space not counted); it stays within your “20 lines at most”.",
    );
  });

  it("does not hold a program to any length where he asked for none", () => {
    const { report } = evolve({
      files: (kind) => (kind === "optimize" ? sized("n < 10", 1600, 40) : sized("yes", 400)),
    });
    expect(prop(report, "best")).toBe("Round 1");
    expect(report).not.toContain("longer than the first result");
  });

  describe("and only a reader can tell", () => {
    const play = (line: string) => {
      const faults: string[] = [];
      const wish = { words: "Write it for a child" };
      let round = 0;
      const { chat, report } = wishing(wish.words, wish, {
        ...BETTER,
        rounds: [12, 13],
        opens: (dir, kind) => {
          if (kind === "optimize")
            faults.push(fs.readFileSync(path.join(dir, "faults.json"), "utf8"));
        },
        act: ({ kind, dir }) => {
          if (kind !== "optimize" || round++ > 0) return;
          const text = `The answer, quality 12 improved.\n${line} terms of the trade.`;
          fs.writeFileSync(path.join(dir, "answer.md"), text);
          fs.writeFileSync(
            path.join(dir, "log.json"),
            JSON.stringify({ faults: [{ fault: "a", change: "b" }], added: [] }),
          );
          expect(stage.check(dir).text).toContain("OK");
          return true;
        },
      });
      return { chat, report, faults };
    };

    it("does not count a gain that both judges find to keep it less well, and the next round hears why", () => {
      const { chat, report, faults } = play("Loose:");
      expect(chat.heard).toContain(
        "keeps to “Write it for a child” less well than the first one, so it does not count",
      );
      expect(JSON.parse(faults[1]!).asked_for_and_kept_less_well).toEqual([
        {
          asked: "Write it for a child",
          why_it_was_kept_less_well: ["the last line does not", "the last line does not"],
        },
      ]);
      expect(prop(report, "rejected")[0].reason).toContain("Write it for a child");
      expect(prop(report, "best")).toBe("Round 2");
    });

    it("lets a gain count when only one of the two judges finds that", () => {
      const { report } = play("Slack:");
      expect(prop(report, "best")).toBe("Round 1");
      expect(prop(report, "outcome")).toBe("improved");
    });
  });
});
