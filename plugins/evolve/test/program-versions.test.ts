import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SLOW, TASK, onStage, prop, row, stage, total } from "./play";
import {
  RUNS,
  authors,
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
import { type Script, type Trial } from "./stage";

vi.setConfig(SLOW);
onStage();

describe("a program made several times at once", () => {
  it("is tried on the sealed tests when its author stops with more open ones right than before", () => {
    const { chat, report } = evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        improve(dir, "n < 10 || n > 70");
        return !cast.check(dir).ok;
      },
    });
    const [round] = own(chat).confirmations;
    expect(round.tally.won).toBeGreaterThan(30);
    expect(round.tally).toMatchObject({ lost: 0 });
    expect(prop(report, "outcome")).toBe("improved");
    const { passed, total: all } = prop(report, "trials");
    expect(passed.at(-1)).toBeLessThan(all);
  });

  it.each([
    ["is put right when somebody else finds so, too", "56"],
    ["stays when he does not, and nobody can object to it again", "99"],
  ])("holds an open test against its author, and one he objects to %s", (_, value) => {
    // Two people have arrived at the same wrong value for 14.
    const [mine, ...others] = authors();
    const wrong = mine!.map((t) =>
      t.stdin[0] === "14" ? { ...trial(14, "99"), hard: t.hard } : t,
    );
    const expected: string[] = [];
    let again = "";
    const chat = stage.session();
    chat.send(TASK);
    chat.start(standard);
    const script: Script = {
      ...RUNS,
      trials: [wrong, ...others, ...authors(100)],
      confirms: [-6],
      solve: ([line], proposed) =>
        line === "14" ? (proposed ? value : "99") : right(Number(line)),
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        const open = json(dir, "trials.json");
        const at = open.find((t: { stdin: string[] }) => t.stdin[0] === "14");
        const small = expected.push(at.expected[0].value) === 1 ? "n < 10 || n > 70" : "n < 10";
        const words = "What do we refund";
        improve(dir, small, { wrong_trials: [{ id: at.id, right: ["56"], words, why: "so" }] });
        again = cast.check(dir).text;
        return true;
      },
    };
    chat.until(() => expected.length === 2, script);
    expect(expected).toEqual(["99", value]);
    if (value === "99") expect(again).toMatch(/NOT DONE YET[^]*already, and it stands/);
    else expect(again).toMatch(/^OK/);
  });

  it("is scored without waiting for a first version that is still being made, which it may yet begin with", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start(standard);
    // The third of them comes to nothing the first time, and is the best one the second time.
    let tries = 0;
    const versions = () =>
      chat.current().jobs.filter((j: { step: string }) => /^more-/.test(j.step));
    const script: Script = {
      ...RUNS,
      files: (kind, nth) =>
        program(kind === "work" ? (nth === 3 ? "n < 10 || n > 30" : "yes") : "n < 10"),
      act: ({ kind }, cast) => {
        if (kind !== "work" || (tries += 1) !== 4) return;
        cast.answer = "";
        return true;
      },
    };
    // He takes longer than anybody else.
    chat.next = (ids) => {
      const last = versions().at(-1)?.subagent;
      return Math.max(
        0,
        ids.findIndex((id) => id !== last),
      );
    };
    chat.until(() => Boolean(own(chat).first), script);
    expect(versions().at(-1).state).not.toBe("done");
    chat.until(() => chat.current().told.includes("first"), script);
    expect(own(chat).chosen).toBeUndefined();
    chat.until(() => Boolean(own(chat).rounds?.length), script);
    expect(own(chat).chosen.passed).toHaveLength(4);
    expect(own(chat).rounds[0].from).toBe(versions().at(-1).step);
  });

  it("is made where nothing shows that anybody will look at it", () => {
    const beside: string[] = [];
    const dirs: string[] = [];
    const { chat } = evolve({
      act: ({ kind, dir }) => {
        if (kind !== "work") return;
        dirs.push(dir);
        beside.push(...fs.readdirSync(dir));
      },
    });
    expect(new Set(beside)).toEqual(new Set(["files", "message.md", "skill"]));
    for (const dir of dirs) {
      expect(path.resolve(path.dirname(dir))).toBe(path.dirname(chat.scratchpad));
      expect(fs.existsSync(dir)).toBe(false);
    }
    expect(chat.briefed.join()).not.toMatch(/evolve\/jobs\/\w+\/files/);
  });

  describe("whose versions do not print the same everywhere", () => {
    /** The first is the best and goes wrong from ten to twelve; the third is right only there. */
    const apart: Partial<Script> = {
      first: 12,
      files: (kind, nth) =>
        program(kind !== "work" ? "n < 10" : nth === 2 ? "n < 10 || n > 12" : "n < 13"),
      inputs: [["10.5", "11.25"], ["10.75", "11.75"], ["2.625"]],
    };
    const play = (script: Partial<Script> = {}) => {
      const chat = stage.session();
      chat.send(TASK);
      chat.start(standard);
      chat.until(() => own(chat).rounds?.[0]?.scored, { ...RUNS, ...apart, ...script });
      return chat;
    };
    const opened = (dir: string) =>
      Object.fromEntries(
        json(dir, "trials.json").map((t: { stdin: string[]; expected: { value: string }[] }) => [
          t.stdin[0],
          t.expected[0]!.value,
        ]),
      );

    it("is improved on those inputs, with what somebody else worked out for them", () => {
      let open: Record<string, string> = {};
      const chat = play({
        act: ({ kind, dir }) => {
          if (kind === "optimize") open = opened(dir);
        },
      });
      expect(own(chat).chosen.step).toBe("base");
      // The others outvote the only one that is right here, and that decides nothing.
      expect(open).toMatchObject({ "10.5": "42", "10.75": "43", "11.25": "45", "11.75": "47" });
      expect(own(chat).found).toMatchObject({ undecided: 0, nobodys: 0 });
      expect(own(chat).found.wrong).toBeGreaterThanOrEqual(4);
    });

    it("has those decided first on which the best one parts from the first, whatever the others print", () => {
      // The best one is right everywhere, and the first alone is wrong from ten on. The other two
      // are wrong below ten, on more inputs than can be worked out beside those.
      const small = Array.from({ length: 13 }, (_, i) => String((i + 1) / 2 + 1 / 16));
      const large = Array.from({ length: 13 }, (_, i) => String(i + 10 + 1 / 16));
      const raised: string[] = [];
      const chat = play({
        files: (kind, nth) =>
          program(kind !== "work" || nth === 1 ? "n < 10" : nth === 0 ? "yes" : "n < 0"),
        inputs: [small, large, small.map((n) => `${n}5`)],
        act: ({ kind, dir }) => {
          if (kind !== "decide") return;
          for (const row of Object.values<any>(json(dir, "decided.json")))
            raised.push(row.stdin[0]);
        },
      });
      expect(own(chat).chosen.step).toBe("more-1");
      expect(raised.length).toBeLessThan(small.length * 2 + large.length);
      expect(raised).toEqual(expect.arrayContaining(large));
    });

    it("says of no more of them that the best one failed them than it says were added", () => {
      // The tests kept from its author hold 11.25 as well, and are there before a third has
      // worked out 10.5, so 11.25 is not added again.
      const [mine, ...others] = authors(300);
      const chat = play({
        guard: [[{ ...trial(11.25), hard: "limit" }, ...mine!], ...others],
        solve: ([line]) => (line === "10.5" ? "99" : right(Number(line))),
      });
      expect(own(chat).found).toMatchObject({ raised: 4, kept: 3, wrong: 3 });
    });

    it("has them decided by somebody who is told neither which version printed what nor how many did", () => {
      const sheets: string[] = [];
      const files = new Set<string>();
      play({
        act: ({ kind, dir }) => {
          if (kind !== "decide") return;
          sheets.push(fs.readFileSync(path.join(dir, "decided.json"), "utf8"));
          for (const name of fs.readdirSync(dir)) files.add(name);
        },
      });
      const rows = sheets.flatMap((s) => Object.values<any>(JSON.parse(s)));
      const row = rows.find((r) => r.stdin[0] === "10.5");
      expect([...row.printed].sort()).toEqual(["It is 31.5.", "It is 42."]);
      expect(sheets.join()).not.toMatch(/base|more-|best|chosen/);
      expect([...files].some((name) => /^(work|files|best)$/.test(name))).toBe(false);
    });

    it("leaves out what nobody can decide", () => {
      let open: Record<string, string> = {};
      const chat = play({
        solve: ([line]) => (line === "10.5" ? null : right(Number(line))),
        act: ({ kind, dir }) => {
          if (kind === "optimize") open = opened(dir);
        },
      });
      expect(open).toMatchObject({ "10.75": "43", "11.75": "47" });
      expect(Object.keys(open)).not.toContain("10.5");
      expect(own(chat).found).toMatchObject({ undecided: 1, nobodys: 0 });
    });

    it.each([
      ["when a third arrives at it, too", "99", ["99"]],
      ["not when a third arrives at something else", "45", []],
    ])("takes a value that no version has printed %s", (_, third, kept) => {
      let open: Record<string, string> = {};
      const asked: string[] = [];
      const values = ["99", third];
      const chat = play({
        solve: ([line]) => (line === "11.25" ? values.shift()! : right(Number(line))),
        act: ({ kind, dir, brief }) => {
          if (kind === "optimize") open = opened(dir);
          if (kind !== "solve") return;
          const sheet = fs.readFileSync(path.join(dir, "solved.json"), "utf8");
          if (sheet.includes("11.25")) asked.push(sheet, brief);
        },
      });
      expect(["11.25"].flatMap((line) => open[line] ?? [])).toEqual(kept);
      expect(own(chat).found).toMatchObject({ nobodys: 1, agreed: kept.length });
      // He hears neither the value nor what the versions print, nor that there is anything odd.
      expect(asked).toHaveLength(2);
      expect(asked.join()).not.toMatch(/\b99\b|It is|printed (that|it)|version/);
    });

    it("keeps these inputs from whoever writes the tests that decide", () => {
      const seen: string[] = [];
      const chat = play({
        act: ({ kind, dir }) => {
          if (kind !== "trials") return;
          for (const name of fs.readdirSync(dir))
            seen.push(name, fs.readFileSync(path.join(dir, name), "utf8"));
        },
      });
      expect(seen.join("\n")).not.toMatch(/calc\.mjs|10\.5|11\.25/);
      const run = path.join(chat.scratchpad, "evolve", chat.current().run, "trials");
      const sealed = json(run, "held-2.json").trials.map((t: Trial) => t.stdin[0]);
      expect(sealed).toHaveLength(74);
      for (const n of ["10.5", "10.75", "11.25", "11.75"]) expect(sealed).not.toContain(n);
    });

    it("does not take other words for another result", () => {
      const asked: string[] = [];
      const chat = play({
        files: (kind, nth) =>
          kind === "work"
            ? program("n < 13", ["It is ", "We refund ", "Result: ", "You get "][nth % 4])
            : program("n < 10"),
        act: ({ kind, dir }) => {
          if (kind === "decide")
            asked.push(fs.readFileSync(path.join(dir, "decided.json"), "utf8"));
        },
      });
      // All of them are wrong on these in the same way, and nothing shows it.
      expect(asked.join()).not.toMatch(/10\.5|11\.25|2\.625/);
      expect(own(chat).found).toMatchObject({ kept: 0 });
      expect(own(chat).confirmations).toHaveLength(1);
    });
  });

  it("can be taken back to where a check last found nothing lost", () => {
    let [told, kept] = ["", ""];
    evolve({
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize" || told) return;
        const file = path.join(dir, "files", "calc.awk");
        fs.writeFileSync(path.join(dir, "answer.md"), "quality 16 improved. It is in calc.awk.");
        for (const small of [
          "n < 10 || n > 299",
          "n < 10 || n > 70 && n < 80 || n > 299",
          "n > 9",
        ]) {
          fs.writeFileSync(file, program(small)["calc.awk"]);
          told = cast.check(dir).text;
        }
        kept = fs.readFileSync(path.join(dir, "last-good", "calc.awk"), "utf8");
      },
    });
    expect(told).toContain("last-good");
    expect(kept).toContain("n < 10 || n > 299");
    expect(kept).not.toContain("n > 70");
  });
});
