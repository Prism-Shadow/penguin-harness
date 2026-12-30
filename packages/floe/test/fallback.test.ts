import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createScope,
  formatChange,
  formatFigure,
  formText,
  missingAnswers,
  parseFloe,
  readAnswers,
  toFallback,
  type FloeElement,
} from "../src/index.js";

const reply = (name: string): string =>
  readFileSync(path.join(import.meta.dirname, "replies", name), "utf8");

describe("a reply where blocks cannot be drawn", () => {
  it("is unchanged when it has none", () => {
    const text = "A `<Card>` tag, a < b, and\n\n```\n x \n```\n";
    expect(toFallback(text)).toBe(text);
  });

  it("reads as text, with every figure", () => {
    expect(toFallback(reply("savings.md"))).toMatchSnapshot();
  });

  it("speaks the language of the reply", () => {
    expect(toFallback(reply("trip-zh.md"))).toMatchSnapshot();
  });

  it("gives the trials each version passed and why an attempt was turned down", () => {
    const text = toFallback(
      `<Evolution phase="done" outcome="improved" agent={{from: 1, to: 2}} versions={["V1", "V2", "V3"]}
  scores={[{name: "Total", values: [62, 80, 88], max: 100, total: true}, {name: "Fees", values: [34, 45, 53], max: 60, measured: true}]}
  trials={{passed: [9, 12, 14], total: 16}} rejected={[{version: "V2", reason: "Fell from 80 to 35 on the other task"}]} />`,
    );
    expect(text).toContain("| Trials passed | 9 / 16 | 12 / 16 | 14 / 16 | +5 |");
    expect(text).toContain("| Fees (measured) |");
    expect(text).toContain("- Attempt 1: Fell from 80 to 35 on the other task");
  });

  it("gives a self-evolution run as a sentence and a table", () => {
    expect(toFallback(reply("evolution.md"))).toMatchSnapshot();
  });

  it("never lets points that people gave read as verified", () => {
    const run = (marks: readonly [string, string], rest = 'outcome="improved"', lang?: "zh") =>
      toFallback(
        `<Evolution phase="done" ${rest} versions={["V1", "V2"]} scores={[
  {name: "Total", values: [66, 100], max: 100, total: true},
  {name: "Amount", values: [46, 80], max: 80${marks[0]}}, {name: "Clear", values: [20, 20], max: 20${marks[1]}}]} />`,
        lang === undefined ? {} : { lang },
      );
    // Nothing measured: one line over the table and no marks, however many rows the report marked.
    for (const marks of [
      [", judged: true", ", judged: true"],
      ["", ", judged: true"],
      ["", ""],
    ] as const) {
      const text = run(marks);
      expect(text).toContain("\n\nAll points are the judges' opinion\n\n| Criterion |");
      expect(text).toContain("| Amount |");
      expect(text).toContain("| Clear |");
    }
    expect(run(["", ""], 'outcome="kept"')).toContain("All points are the reviewers' opinion");
    expect(run(["", ""], 'outcome="improved"', "zh")).toContain("得分全部是评委的判断");
    expect(run(["", ""], 'outcome="kept"', "zh")).toContain("得分全部是复核者的判断");
    // A mix: every row says which it is, marked or not; the total is a sum of both.
    for (const mixed of [
      run([", measured: true", ""]),
      run([", measured: true", ", judged: true"]),
      run([", measured: true", ""], 'outcome="improved" trials={{passed: [9, 14], total: 16}}'),
    ]) {
      expect(mixed).toContain("| **Total** |");
      expect(mixed).toContain("| Amount (measured) |");
      expect(mixed).toContain("| Clear (scored by judges) |");
      expect(mixed).not.toContain("opinion");
    }
  });

  it("speaks of situations and not of points where a result was measured by them", () => {
    const run = (rest: string, lang: "en" | "zh" = "en"): string =>
      toFallback(
        `<Evolution versions={["First", "Round 1"]} agent={{from: 4, to: 4}} situations={{passed: [29, 35], total: 40}} causes={["No name is given."]} ${rest} />`,
        { lang },
      );
    const gain = run('phase="verify" best="Round 1"');
    expect(gain).toContain("The gain is confirmed (situations handled: 29 → 35 / 40).");
    expect(gain).toContain("| **Situations handled** | 29 / 40 | 35 / 40 | +6 |");
    const tie = run('phase="done" outcome="rolled_back" best="First"');
    expect(tie).toContain("(situations handled: 29 / 40)");
    for (const text of [gain, tie]) expect(text).not.toMatch(/points|judge|score/i);
    expect(run('phase="verify" best="Round 1"', "zh")).toContain("能应对的情境：29 → 35 / 40");
  });

  it("says what was put right in a result that was good already, and what was left", () => {
    const good = (rest: string, lang: "en" | "zh" = "en"): string =>
      toFallback(
        `<Evolution phase="done" outcome="kept" versions={["First"]} best="First" situations={{passed: [57], total: 60}} causes={["No name is given."]} ${rest} />`,
        { lang },
      );
    const mended = `better={[{what: "When does the money arrive", before: "in a week", after: "in 14 days"}]}`;
    expect(good(mended)).toContain("what was wrong in it is corrected");
    expect(good(mended)).toMatch(/What was corrected:[^]*in a week → in 14 days/);
    expect(good(mended)).toMatch(/Situations still not handled:[^]*No name is given/);
    expect(good(mended)).not.toContain("Nothing was changed");
    expect(good("")).toContain("Nothing was changed");
    expect(good(mended, "zh")).toContain("说错的地方已经改正");
  });

  it("says what a check found, never that its score is a pass", () => {
    const run = (check: string, outcome = "improved", lang: "en" | "zh" = "en"): string =>
      toFallback(`<Evolution phase="done" outcome="${outcome}" check={${check}} />`, { lang });
    expect(run(`{from: 33.3, to: 33.3, max: 100, kind: "sibling"}`)).toContain("(not worse)");
    expect(run(`{from: 33.3, to: 50, max: 100, kind: "sibling"}`)).toContain("(higher)");
    expect(run(`{from: 33.3, to: 20, max: 100, kind: "sibling"}`)).toContain("(worse)");
    expect(run(`{from: 80, to: 80, max: 100, kind: "retest"}`)).toContain("(not higher)");
    expect(run(`{from: 80, to: 80, max: 100, kind: "sibling"}`, "improved", "zh")).toContain(
      "（没有变差）",
    );
    // One judge may have found it worse: a run that adopted nothing gives the figures alone.
    expect(run(`{from: 80, to: 80, max: 100, kind: "sibling"}`, "rolled_back")).toMatch(
      /80 → 80 \/ 100$/,
    );
  });

  it("says that judges did not know the versions only where they compared any", () => {
    const run = (outcome: string, mark = ""): string =>
      toFallback(
        `<Evolution phase="done" outcome="${outcome}" versions={["V1", "V2"]} scores={[
          {name: "Total", values: [66, 100], max: 100, total: true},
          {name: "Fees", values: [66, 100], max: 100 ${mark}}]} />`,
        { lang: "en" },
      );
    expect(run("improved")).toContain("without knowing which answer");
    expect(run("rolled_back")).toContain("without knowing which answer");
    expect(run("kept")).not.toContain("without knowing which answer");
    // Trials gave every point.
    expect(run("improved", ", measured: true")).not.toContain("without knowing which answer");
  });

  it("shows no markup, broken blocks included", () => {
    expect(toFallback(reply("broken.md"))).not.toMatch(
      /<\/?(Card|Stat|Chart|Steps|Step|Callout|Select|Toggle|Row)/,
    );
  });

  it("shows what the reader changed", () => {
    const text =
      '<Slider label="Nights" bind="nights" min={1} max={10} />\n<Stat label="Total" value={nights * 180} format="usd" />';
    expect(toFallback(text, { changes: { nights: 4 } })).toBe(
      "- **Nights**: 4 (1–10)\n- **Total**: $720",
    );
  });
});

describe("a run that did not improve", () => {
  const run = (rest: string): string =>
    toFallback(
      `<Evolution phase="done" outcome="rolled_back" agent={{from: 4, to: 4}} versions={["V1", "V2"]} ${rest} />`,
      { lang: "en" },
    ).split("\n")[0]!;

  it("says which of the three reasons it was", () => {
    const total = (a: number, b: number): string =>
      `scores={[{name: "Total", values: [${a}, ${b}], max: 100, total: true}]}`;
    expect(run(total(80, 80))).toBe(
      "**It did not score higher this time (80 → 80 / 100). The Agent stays on v4.**",
    );
    expect(run(`${total(60, 88)} check={{from: 85, to: 85}}`)).toContain(
      "The gain was not confirmed",
    );
    expect(run(`${total(60, 90)} check={{from: 85, to: 60}}`)).toContain(
      "but lower on a similar task",
    );
  });
});

describe("a run in rounds", () => {
  const run = (rest: string, lang: "en" | "zh" = "en"): string =>
    toFallback(
      `<Evolution ${rest} ${/phase=/.test(rest) ? "" : 'phase="done"'} ${/agent=/.test(rest) ? "" : "agent={{from: 4, to: 4}}"} versions={["First", "Round 1", "Round 2"]} />`,
      { lang },
    );
  const total = (...values: number[]): string =>
    `scores={[{name: "Total", values: [${values.join(", ")}], max: 100, total: true}]}`;

  it("keeps the better result apart from the version that stays", () => {
    const text = run(
      `outcome="rolled_back" best="Round 1" rejected={["Round 2"]} ${total(60, 88, 70)} check={{from: 80, to: 64}}
  better={[{what: "Floor", before: "two thirds", after: "one half"}]}`,
    );
    expect(text).toContain("**You have a better result (60 → 88 / 100). The Agent stays on v4.");
    expect(text).toContain("did not help on another task");
    expect(text).toContain("- Floor: two thirds → one half");
    // The change is that of the result in use, not of the last round.
    expect(text).toContain("| **Total** | 60 / 100 | 88 / 100 | 70 / 100 | +28 |");
  });

  it("hands over a better result without a word on the version, and without calling itself running", () => {
    const text = run(
      `phase="verify" best="Round 1" rejected={["Round 2"]} ${total(60, 88, 70)}
  better={[{what: "Floor", before: "two thirds", after: "one half"}]}`,
    );
    expect(text).toContain("**The gain is confirmed (60 → 88 / 100). The next step is to check");
    expect(text).toContain("- Floor: two thirds → one half");
    expect(text).toContain("The judges scored without knowing");
    expect(text).not.toMatch(/running|v4/);
  });

  it("then says only what became of the version, and why", () => {
    const after = (rest: string): string => run(`best="Round 2" ${rest}`).split("\n")[0]!;
    expect(after('outcome="improved" agent={{from: 4, to: 5}} check={{from: 64, to: 87}}')).toBe(
      "**The Agent moved up from v4 to v5.**",
    );
    expect(after('outcome="rolled_back" check={{from: 87, to: 64}}')).toBe(
      "**The Agent stays on v4. What worked here did not help on another task, so it was not saved.**",
    );
    expect(after('outcome="rolled_back"')).toBe(
      "**The Agent stays on v4. The check of what worked here was not finished, so it was not saved.**",
    );
  });

  it("gives one score where the first result stands", () => {
    expect(run(`outcome="rolled_back" best="First" ${total(62, 58, 60)}`)).toContain(
      "It did not score higher this time (62 / 100)",
    );
    expect(run(`outcome="rolled_back" best="First" ${total(62, 80, 60)}`)).toContain(
      "The gain was not confirmed (62 / 100)",
    );
  });

  it("says when the scores are about another task than the reader's", () => {
    const task = 'outcome="improved" best="Round 2" task="苏州的一名文员"';
    expect(run(`${task} ${total(40, 60, 90)}`, "zh")).toContain(
      "打分的是一道更难的同类题：「苏州的一名文员」",
    );
  });
});

describe("a form", () => {
  const doc = parseFloe(reply("trip-zh.md"));
  const form = doc.nodes.find(
    (node) => node.kind === "element" && node.name === "Form",
  ) as FloeElement;

  it("names the required questions that are open", () => {
    expect(missingAnswers(form, createScope(doc))).toEqual(["mode"]);
    expect(missingAnswers(form, createScope(doc, { mode: "高铁" }))).toEqual([]);
  });

  it("becomes a message that reads back as the same answers", () => {
    const changes = { mode: "高铁", people: 3, lunch: false };
    const text = formText(form, createScope(doc, changes), "zh");
    expect(text).toBe("出行方式：高铁\n人数：3\n需要午餐：否");
    expect(readAnswers(doc, text)).toEqual(changes);
  });

  it("reads answers the reader edited, and nothing from another message", () => {
    expect(readAnswers(doc, "好的。\n人数: 5\n出行方式：飞机")).toEqual({ people: 5 });
    expect(readAnswers(doc, "换个地方吧")).toEqual({});
  });

  it("takes a picked option of a Choice that sends", () => {
    const ask = parseFloe(
      '<Choice send multiple bind="env" options={["Logs, metrics", "Traces"]} />',
    );
    expect(readAnswers(ask, "Traces, Logs, metrics")).toEqual({ env: ["Logs, metrics", "Traces"] });
    expect(readAnswers(ask, "Neither")).toEqual({});
  });
});

describe("figures", () => {
  it.each([
    [1234.5, {}, "1,234.5"],
    [1200, { format: "usd" }, "$1,200"],
    [1200.5, { format: "usd" }, "$1,200.50"],
    [-3, { format: "percent" }, "−3%"],
    [0.175, { format: "ratio" }, "17.5%"],
    [1_250_000, { format: "compact" }, "1.3M"],
    [3, { unit: "days" }, "3 days"],
    [21, { unit: "°C" }, "21°C"],
    [0.1 + 0.2, {}, "0.3"],
    [null, { format: "usd" }, "—"],
  ])("%s %o reads %s", (value, figure, text) => {
    expect(formatFigure(value, figure, "en")).toBe(text);
  });

  it("signs a difference", () => {
    expect(formatChange(100, 60, { format: "cny" }, "zh")).toEqual({
      text: "−¥40",
      direction: "down",
    });
    expect(formatChange(1, 1.5, {}, "en")).toEqual({ text: "+0.5", direction: "up" });
  });
});
