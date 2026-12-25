import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SLOW, above, details, onStage, prop, stage, total } from "./play";
import { authors, evolve, improve, inWords, json, own, program, right, said } from "./program";
import { type Trial } from "./stage";

vi.setConfig(SLOW);
onStage();

describe("a program that is improved", () => {
  it("becomes better, and the report counts what it gained and lost on tests nobody had seen", () => {
    const { chat, report } = evolve();
    expect(prop(report, "outcome")).toBe("improved");
    expect(total(report)).toHaveLength(2);
    expect(above(report)).toMatch(
      /on 74 new test inputs it gets \d\d right that the first got wrong, and 0 wrong/,
    );
    // The start, the first result, its score, the better result, what became of the version.
    expect(chat.said).toHaveLength(5);
    // No other task has the kind, so the lesson was tried on this one.
    expect(prop(report, "check")).toMatchObject({ kind: "retest" });
  });

  it("begins to get better from the best of several first ones, and the user hears how many there were", () => {
    const seen: string[] = [];
    const { chat, report } = evolve({
      // The third of them is right up to thirty.
      files: (kind, nth) =>
        program(kind === "work" ? (nth === 2 ? "n < 10 || n > 30" : "yes") : "n < 10"),
      act: ({ kind, dir }) => {
        if (kind !== "optimize") return;
        for (const name of ["best", "first"])
          seen.push(fs.readFileSync(path.join(dir, name, "files", "calc.awk"), "utf8"));
      },
    });
    expect(seen[0]).toContain("n > 30");
    expect(seen[1]).not.toContain("n > 30");
    expect(chat.heard).toContain("quality 16");
    const [first, ...others] = chat.current().cases[0].chosen.passed;
    expect(Math.max(...others)).toBeGreaterThan(first);
    expect(details(report)).toMatch(/done 4 times at once[^\n]*began with the best of them/);
  });

  it("is improved by somebody who has the open tests in full, while the ones that decide are seen by nobody", () => {
    const seen: string[] = [];
    let open: string[] = [];
    const { chat } = evolve({
      act: ({ kind, dir }) => {
        if (kind === "optimize")
          open = json(dir, "trials.json").map((t: { stdin: string[] }) => t.stdin[0]);
        if (!["work", "lesson", "optimize", "case"].includes(kind)) return;
        for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true }))
          if (entry.isFile() && (kind !== "optimize" || entry.name === "BRIEF.md"))
            seen.push(fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8"));
      },
    });
    const sets = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
    const sealed = json(sets, "held-2.json").trials.map((t: Trial) => t.stdin[0]);
    expect(open).toHaveLength(38);
    expect(sealed).toHaveLength(74);
    expect(open.filter((n) => sealed.includes(n))).toEqual([]);
    expect(seen.length).toBeGreaterThan(10);
    expect(seen.join("\n")).not.toMatch(/from ten on four times it|"stdin"/);
  });

  it("is not confirmed on a test that nearly repeats one it was improved on", () => {
    const sets = authors();
    sets[0]!.push(said("We bought 12 chairs for the big room last week"));
    sets[2]!.push(said("We bought 15 chairs for the big room last week"));
    sets[3]!.push(said("How much would it be if my sister came along with 16"));
    const { chat } = evolve({ ...inWords, trials: sets });
    const run = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
    const sealed = json(run, "held-2.json").trials.map((t: Trial) => t.stdin[0]);
    expect(sealed).toContain("How much would it be if my sister came along with 16");
    expect(sealed.join("\n")).not.toContain("big room");
  });

  it("is not tried on a set whose inputs are nearly one sentence: its author is asked once more, then another", () => {
    const told: string[] = [];
    const { chat, report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "trials" || told.length > 0) return;
        const trials = authors()[0]!.map(({ hard }, i) => ({
          ...said(`We need ${i + 10} chairs for the big room`),
          hard,
        }));
        fs.writeFileSync(path.join(dir, "trials.json"), JSON.stringify({ trials }));
        told.push(cast.check(dir).text, cast.check(dir).text);
        return true;
      },
    });
    expect(told[0]).toContain("too much alike");
    expect(told[1]).toMatch(/^OK/);
    const steps = chat.current().jobs.map((j: { step: string }) => j.step);
    expect(steps).toContain("trials-3");
    expect(steps).not.toContain("trials-4");
    const run = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
    expect(JSON.stringify(json(run, "trials.json"))).not.toContain("big room");
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("goes back to its author when it gets something wrong that the first got right, and says what", () => {
    let told = "";
    let failing: Record<string, unknown>[] = [];
    const { report } = evolve({
      act: ({ kind, dir }) => {
        if (kind !== "optimize") return;
        fs.writeFileSync(path.join(dir, "answer.md"), "quality 16 improved. It is in calc.awk.");
        fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ faults: [], added: [] }));
        // From ten on it is right now, but every small number comes out wrong.
        fs.writeFileSync(path.join(dir, "files", "calc.awk"), program("!yes")["calc.awk"]);
        told = stage.check(dir).text;
        failing = json(dir, "failing.json");
      },
    });
    expect(told).toContain("the first result gets these right and yours does not");
    expect(failing.length).toBeGreaterThan(5);
    for (const { the_first_result_gets_it_right, input } of failing) {
      expect(the_first_result_gets_it_right).toBe(true);
      expect(Number(input)).toBeLessThan(10);
    }
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("goes back to its author when nothing was changed, and nobody is asked to confirm it", () => {
    const told: string[] = [];
    const { chat, report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize" || told.length === 2) return;
        improve(dir, null);
        told.push(cast.check(dir).text);
        return true;
      },
    });
    for (const text of told)
      expect(text).toContain("the files are those of the result you started");
    const [first, second] = own(chat).rounds;
    expect(first).toMatchObject({ lost: true });
    expect(own(chat).confirmations).toHaveLength(1);
    expect(own(chat).confirmations[0].step).toBe(second.step);
    // The round after it is held against the tests that were sealed for the one that came to nothing.
    const sets = fs.readdirSync(path.join(chat.scratchpad, "evolve", chat.current().run, "trials"));
    expect(sets.filter((name) => name.startsWith("held"))).toHaveLength(1);
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("goes back to its author as long as an open test fails, whatever his log says", () => {
    let told = "";
    let objected = "";
    evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        const faults = [{ fault: "large numbers", change: "all tests pass now" }];
        improve(dir, "n < 10 || n > 60", { faults });
        told = cast.check(dir).text;
        const wrong_trials = json(dir, "failing.json").map(({ id }: { id: string }) => ({ id }));
        improve(dir, null, { faults, wrong_trials });
        objected = cast.check(dir).text;
      },
    });
    expect(told).toMatch(/NOT DONE YET[^]*t\d+[^]* still fail/);
    expect(objected).toMatch(/NOT DONE YET[^]*`why` is empty/);
  });

  it("goes back when its author has packed much into one line, and is not taken as it is when he stops", () => {
    let told = "";
    let kept = "";
    const { report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        improve(dir, `n < 10${" || n < 10".repeat(20)}`);
        told = cast.check(dir).text;
        const good = path.join(dir, "last-good", "calc.awk");
        kept = fs.existsSync(good) ? fs.readFileSync(good, "utf8") : "";
        return true;
      },
    });
    expect(told).toMatch(/NOT DONE YET[^]*calc\.awk, line \d+ has \d+ characters[^]*more than 160/);
    expect(kept).not.toContain("n < 10 || n < 10");
    expect(prop(report, "outcome")).not.toBe("improved");
  });

  it("may have a line as long as the longest one it began with", () => {
    const long = (small: string) => program(`${small}${" || n < 0".repeat(30)}`);
    let told = "";
    evolve({
      files: (kind) => long(kind === "work" ? "yes" : "n < 10"),
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        improve(dir, `n < 10${" || n < 0".repeat(29)}`);
        told = cast.check(dir).text;
      },
    });
    expect(told).not.toContain("characters, and no line");
  });

  it("may not have more lines too long to read than the one it began with", () => {
    // Shorter than the longest there was, but one more of them.
    const long = (n: number) => `${"#".repeat(n)}\n`;
    let told = "";
    evolve({
      files: (kind) => {
        const { "calc.awk": code } = program(kind === "work" ? "yes" : "n < 10");
        return { "calc.awk": long(300) + code };
      },
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize" || told) return;
        improve(dir, "n < 10");
        const file = path.join(dir, "files", "calc.awk");
        fs.writeFileSync(file, long(200) + long(200) + fs.readFileSync(file, "utf8"));
        told = cast.check(dir).text;
      },
    });
    expect(told).toMatch(/2 lines have more than 160 characters[^]* it is 1/);
  });

  it("goes back when fewer of the inputs nobody shows its author come out right, whatever the open tests say", () => {
    const told: string[] = [];
    const shown: string[] = [];
    const { chat, report } = evolve({
      // He begins with one that knows more of the limit than the first.
      files: (kind, nth) =>
        program(kind !== "work" ? "n < 10" : nth === 2 ? "n < 10 || n > 350" : "yes"),
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        // Everything he sees comes out right, and of the rest less than before.
        improve(dir, "n < 10 || n > 299");
        told.push(cast.check(dir).text);
        for (const t of [...json(dir, "trials.json"), ...json(dir, "failing.json")])
          shown.push(...(t.stdin ?? t.input));
        improve(dir, "n < 10");
        told.push(cast.check(dir).text);
      },
    });
    expect(told[0]).toMatch(
      /NOT DONE YET[^]*of \d+ more inputs that nobody shows you, yours gets \d+/,
    );
    expect(told[1]).toContain("OK");
    const hidden = json(
      path.join(chat.scratchpad, "evolve", chat.current().run),
      "trials/guard.json",
    );
    for (const { stdin } of hidden.trials) expect(shown).not.toContain(stdin[0]);
    expect(prop(report, "outcome")).toBe("improved");
    expect(own(chat).guard.kept).toBeGreaterThan(40);
  });

  it.each([
    ["the one it began with had lost", "n < 10 && (n * 4) % 1 == 0 || n > 70"],
    ["it loses itself", "yes"],
  ])(
    "has to get right again what the first gets right and %s, and its author is shown it",
    (_, second) => {
      /** Small numbers only the guard set has. */
      const lost = (n: string) => Number(n) < 10 && Number(n) % 0.25 !== 0;
      const seen: string[][] = [];
      let told = "";
      const { report } = evolve({
        files: (kind, nth) => program(kind !== "work" ? "n < 10" : nth === 2 ? second : "yes"),
        act: ({ kind, dir }, cast) => {
          if (kind !== "optimize") return;
          const now = () =>
            json(dir, "trials.json").map((t: { stdin: string[] }) => t.stdin[0]) as string[];
          seen.push(now().filter(lost));
          improve(dir, "n < 10 && (n * 4) % 1 == 0");
          told = cast.check(dir).text;
          seen.push(now().filter(lost));
          improve(dir, "n < 10");
          expect(cast.check(dir).text).toContain("OK");
        },
      });
      expect(told).toMatch(/NOT DONE YET[^]*the first result gets these right and yours does not/);
      expect(seen[0]).toEqual([]);
      expect(seen[1]!.length).toBeGreaterThan(5);
      expect(prop(report, "outcome")).toBe("improved");
    },
  );
});
