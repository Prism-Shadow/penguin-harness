// @vitest-environment jsdom
/**
 * A Floe reply on a real page: what the reader does to it survives the rest of the stream, its
 * buttons only ever fill the composer, and a report's buttons belong to its card.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { A2uiActionsProvider } from "../src/components/content/a2ui/actions";
import type { A2uiActions, A2uiDrafts } from "../src/components/content/a2ui/actions";
import { FloeReply } from "../src/components/content/floe";
import { click, mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

/** Mounts a reply and returns how to let more of its text arrive. */
async function reply(text: string, options: Partial<A2uiActions> & { streaming?: boolean } = {}) {
  const { streaming = false, ...actions } = options;
  let put: (next: { text: string; streaming: boolean }) => void = () => {};
  const value: A2uiActions = { interactive: true, fill: () => {}, lang: "en", ...actions };
  function Host() {
    const [now, setNow] = useState({ text, streaming });
    put = setNow;
    return createElement(A2uiActionsProvider, { value, children: createElement(FloeReply, now) });
  }
  await mount(createElement(Host));
  return {
    arrive: (more: string, going = true) => act(async () => put({ text: more, streaming: going })),
  };
}

const page = () => document.body;
const button = (name: string) =>
  [...page().querySelectorAll("button")].find((el) => el.textContent?.trim() === name);

/** Sets an input the way a person does, so React hears it. */
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const CALCULATOR = `<State nights={3} />
<Card title="Hotel budget">
  <Slider label="Nights" bind="nights" min={1} max={10} />
  <Stat label="Total" value={nights * 180} format="usd" />
</Card>
`;

describe("a reply still being written", () => {
  it("keeps the slider where the reader put it, and the figure with it", async () => {
    const { arrive } = await reply(CALCULATOR, { streaming: true });
    const slider = page().querySelector<HTMLInputElement>("input[type=range]")!;
    await type(slider, "5");
    expect(page().textContent).toContain("$900");
    await arrive(`${CALCULATOR}\nCity tax is paid at the desk.`);
    await arrive(`${CALCULATOR}\nCity tax is paid at the desk.\n`, false);
    expect(page().querySelector("input[type=range]")).toBe(slider);
    expect(slider.value).toBe("5");
    expect(page().textContent).toContain("$900");
    expect(page().textContent).toContain("City tax");
  });

  it("never shows a tag, however the text is cut", async () => {
    const { arrive } = await reply("", { streaming: true });
    for (let end = 1; end <= CALCULATOR.length; end += 7) {
      await arrive(CALCULATOR.slice(0, end));
      expect(page().textContent).not.toMatch(/<\/?(State|Card|Slider|Stat)\b/);
    }
  });
});

describe("a button in a reply", () => {
  const ASK = `<Button label="Compare them" send="Compare the two plans" />`;

  it("fills the composer", async () => {
    const fill = vi.fn();
    await reply(ASK, { fill });
    await act(async () => button("Compare them")!.click());
    expect(fill).toHaveBeenCalledExactlyOnceWith("Compare the two plans");
  });

  it("is closed once the conversation has moved on, while a calculator still works", async () => {
    await reply(`${ASK}\n\n${CALCULATOR}`, { interactive: false });
    expect(button("Compare them")!.disabled).toBe(true);
    await type(page().querySelector<HTMLInputElement>("input[type=range]")!, "2");
    expect(page().textContent).toContain("$360");
  });
});

describe("a form in a reply", () => {
  const FORM = `<Form submit="Use these">
  <Input label="City" bind="city" required />
</Form>`;

  it("waits for its required answer, then puts the answers in the composer", async () => {
    const fill = vi.fn();
    await reply(FORM, { fill });
    expect(button("Use these")!.disabled).toBe(true);
    await type(page().querySelector<HTMLInputElement>("input")!, "Boston");
    await act(async () => button("Use these")!.click());
    expect(fill).toHaveBeenCalledOnce();
    expect(fill.mock.calls[0]![0]).toContain("Boston");
  });

  it("lets a pick answer at once outside it, and only with the rest inside it", async () => {
    const fill = vi.fn();
    const pick = `<Choice label="Plan" options={["Monthly", "Yearly"]} />`;
    await reply(pick, { fill });
    await act(async () => button("Yearly")!.click());
    expect(fill.mock.calls).toEqual([["Yearly"]]);
    await unmountAll();
    await reply(`<Form submit="Use these">\n${pick}\n</Form>`, { fill });
    await act(async () => button("Yearly")!.click());
    expect(fill).toHaveBeenCalledOnce();
  });

  it("comes back half filled in after a reload", async () => {
    const kept = new Map<string, unknown>();
    const drafts: A2uiDrafts = {
      load: (key) => kept.get(key),
      save: (key, state) => void kept.set(key, state),
      clear: (key) => void kept.delete(key),
    };
    await reply(FORM, { drafts, draftScope: "session-1" });
    await type(page().querySelector<HTMLInputElement>("input")!, "Boston");
    await unmountAll();
    await reply(FORM, { drafts, draftScope: "session-1" });
    expect(page().querySelector<HTMLInputElement>("input")!.value).toBe("Boston");
  });
});

/** Opens a report's evidence: the points, the check and the causes. */
const openDetails = () => click(button("Details")!);

describe("the buttons a self-evolution report ends with", () => {
  const evolution = (outcome: string, values: string) =>
    `<Evolution phase="done" outcome="${outcome}" versions={["V1", "V2"]} scores={[{ name: "Total", values: ${values}, max: 100, total: true }]} />`;
  const MISSED = `<Button label="Add to the standard" send="The standard missed: " />`;
  const UNDO = `<Button label="Undo this upgrade" send="Undo this upgrade (v4 to v5)" anytime />`;

  it("stand in the card, undo without a box, and each only fills the composer", async () => {
    const fill = vi.fn();
    await reply(`${evolution("improved", "[60, 100]")}\n\n${MISSED}\n\n${UNDO}`, { fill });
    const card = page().querySelector('[data-floe="Evolution"]')!;
    const [missed, undo] = [button("Add to the standard")!, button("Undo this upgrade")!];
    expect(card.contains(missed) && card.contains(undo)).toBe(true);
    expect(page().querySelectorAll(".floe")).toHaveLength(1);
    // The theme draws an edge on a button that has a box, and none on a quiet one.
    expect(missed.dataset["variant"]).toBe("secondary");
    expect(undo.dataset["variant"]).toBeUndefined();
    await act(async () => undo.click());
    expect(fill).toHaveBeenCalledExactlyOnceWith("Undo this upgrade (v4 to v5)");
  });

  it("leave the undo of a named upgrade open after the next message, and close the rest", async () => {
    const fillAnytime = vi.fn();
    const report = evolution("improved", "[60, 100]");
    await reply(`${report}\n\n${MISSED}\n\n${UNDO}`, { interactive: false, fillAnytime });
    expect(button("Add to the standard")!.disabled).toBe(true);
    await act(async () => button("Undo this upgrade")!.click());
    expect(fillAnytime).toHaveBeenCalledExactlyOnceWith("Undo this upgrade (v4 to v5)");

    // An undo that does not say so, and a page with no composer, stay closed.
    await unmountAll();
    await reply(`${report}\n\n${UNDO.replace(" anytime", "")}`, {
      interactive: false,
      fillAnytime,
    });
    expect(button("Undo this upgrade")!.disabled).toBe(true);
    await unmountAll();
    await reply(`${report}\n\n${UNDO}`, { interactive: false });
    expect(button("Undo this upgrade")!.disabled).toBe(true);
  });

  it("say that the upgrade was taken back once its undo ran, and close it", async () => {
    let printed: string | undefined;
    let changed = () => {};
    const later = {
      subscribe: (listener: () => void) => {
        changed = listener;
        return () => {};
      },
      resultOf: (text: string) => (text === "Undo this upgrade (v4 to v5)" ? printed : undefined),
    };
    const sent = async (output: string) => {
      printed = output;
      await act(async () => changed());
    };
    await reply(`${evolution("improved", "[60, 100]")}\n\n${MISSED}\n\n${UNDO}`, {
      interactive: false,
      fillAnytime: () => {},
      later,
    });
    await sent("Nothing was undone: a later version is in use. Tell the user so in one sentence.");
    expect(page().textContent).not.toContain("undone later");
    expect(button("Undo this upgrade")!.disabled).toBe(false);
    await sent("Undone: the Agent is back at version 4 (it was 5).");
    expect(page().textContent).toContain("undone later");
    expect(button("Undo this upgrade")!.disabled).toBe(true);
    // The report itself stays the record it was.
    expect(page().textContent).toContain("It scored higher this time");
  });

  it("follow a run that was rolled back too, whose outcome is said as plainly", async () => {
    await reply(`${evolution("rolled_back", "[72, 68]")}\n\n${MISSED}`);
    const verdict = page().querySelector("[data-outcome]")!;
    expect(verdict.getAttribute("data-outcome")).toBe("rolled_back");
    expect(verdict.closest(".floe")!.contains(button("Add to the standard")!)).toBe(true);
    await openDetails();
    expect(page().textContent).toContain("not adopted");
  });
});

describe("a self-evolution report in rounds", () => {
  const rounds = (rest: string) =>
    `<Evolution phase="done" versions={["First", "Round 1"]} best="Round 1" scores={[{ name: "Total", values: [60, 88], max: 100, total: true }]} ${rest} />`;
  const better = `better={[{ what: "Floor", before: "two thirds", after: "one half" }]}`;

  it("says that the result is better and the reader's, and apart from it that the lesson was not kept", async () => {
    await reply(
      rounds(
        `outcome="rolled_back" agent={{ from: 4, to: 4 }} ${better} check={{ from: 80, to: 64 }}`,
      ),
    );
    const text = page().textContent!;
    expect(text).toContain("You have a better result; the Agent stays on v4");
    expect(text).toContain("did not help on another task");
    expect(text).not.toContain("Rolled back");
    // The gain comes before the reasons of the version: score, words, chart.
    expect(text.indexOf("88")).toBeLessThan(text.indexOf("two thirds"));
    expect(text.indexOf("one half")).toBeLessThan(text.indexOf("Score by round"));
  });

  it("hands over the better result first, with nothing about the version and nothing still running", async () => {
    await reply(
      `<Evolution phase="verify" agent={{ from: 4, to: 4 }} versions={["First", "Round 1"]} best="Round 1" ${better} scores={[{ name: "Total", values: [60, 88], max: 100, total: true }]} />`,
    );
    const text = page().textContent!;
    expect(text).toContain("The gain is confirmed");
    expect(text).toContain("two thirds");
    expect(text).toContain("Score by round");
    expect(text).toContain("The next step is to check whether this also helps on other tasks");
    expect(text).not.toMatch(/v4|Running|Upgraded|Unchanged/);
    expect(page().querySelector('[role="progressbar"]')).toBeNull();
  });

  it("then tells only what became of the version", async () => {
    const after = (rest: string) =>
      reply(
        `<Evolution phase="done" versions={["First", "Round 1"]} best="Round 1" ${rest} />\n\n<Button label="Undo this upgrade" send="Undo this upgrade (v4 to v5)" anytime />`,
      );
    await after(
      `outcome="improved" agent={{ from: 4, to: 5 }} check={{ name: "Another firm", from: 64, to: 87 }} lesson={{ kind: "skill", name: "settlement", summary: "Look the rule up first." }}`,
    );
    let text = page().textContent!;
    expect(text).toContain("The Agent moved up from v4 to v5");
    // In the open: there is little else to read.
    for (const said of ["settlement", "Another firm", "Higher"]) expect(text).toContain(said);
    expect(text).not.toMatch(/Score|Details/);
    expect(button("Undo this upgrade")).toBeDefined();
    await unmountAll();

    await after(`outcome="rolled_back" agent={{ from: 4, to: 4 }} check={{ from: 87, to: 64 }}`);
    text = page().textContent!;
    expect(text).toContain("The Agent stays on v4");
    expect(text).toContain("did not help on another task");
    expect(text).toContain("Unchanged");
    await unmountAll();

    await after(`outcome="rolled_back" agent={{ from: 4, to: 4 }}`);
    expect(page().textContent).toContain("was not finished");
  });

  it("opens how the run was checked inside the card, before its buttons", async () => {
    await reply(
      `${rounds(`outcome="improved" agent={{ from: 4, to: 5 }}`)}\n\n<Details title={{ en: "How this was checked", zh: "这是怎么核对的" }}>\n\n- Two fresh judges.\n\n</Details>\n\n<Button label="Add to the standard" send="The standard missed: " />`,
    );
    const card = page().querySelector('[data-floe="Evolution"]')!;
    expect(card.textContent).toContain("How this was checked");
    expect(card.contains(button("Add to the standard")!)).toBe(true);
  });

  it("keeps the first result, the one in use and the change where all rounds have no room", async () => {
    const values = [4, 98, 65, 67, 85, 89, 96];
    const names = values.map((_, i) => (i === 0 ? "First" : `Round ${i}`));
    const heads = async (count: number, width: number) => {
      const box = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockReturnValue(new DOMRect(0, 0, width, 200));
      // A layout: each column of the table as it is drawn takes 50 px.
      const table = vi
        .spyOn(HTMLElement.prototype, "offsetWidth", "get")
        .mockImplementation(function (this: HTMLElement) {
          return this.querySelectorAll("thead th").length * 50;
        });
      try {
        await reply(
          `<Evolution phase="done" outcome="improved" versions={${JSON.stringify(names.slice(0, count))}} best="${names[count - 1]}" scores={[{ name: "Total", values: ${JSON.stringify(values.slice(0, count))}, max: 100, total: true }]} />`,
        );
        await openDetails();
        return [...page().querySelectorAll(".floe-table thead th")].map((el) => el.textContent);
      } finally {
        await unmountAll();
        box.mockRestore();
        table.mockRestore();
      }
    };
    expect(await heads(7, 736)).toEqual(["Criterion", ...names, "Change"]);
    expect(await heads(7, 334)).toEqual(["Criterion", "First", "Round 6", "Change"]);
    expect(await heads(3, 334)).toEqual(["Criterion", "First", "Round 1", "Round 2", "Change"]);
    expect(await heads(3, 240)).toEqual(["Criterion", "First", "Round 2", "Change"]);
  });

  it("calls its line the best so far only while no refused result stands above it", async () => {
    const run = (values: string) =>
      `<Evolution phase="done" outcome="rolled_back" versions={["First", "Round 1", "Round 2"]} best="First" scores={[{ name: "Total", values: ${values}, max: 100, total: true }]} />`;
    await reply(run("[70, 60, 65]"));
    expect(page().textContent).toContain("Total, best so far");
    await unmountAll();
    await reply(run("[70, 90, 65]"));
    expect(page().textContent).not.toContain("best so far");
  });

  it("names the harder task, and never calls its score the reader's", async () => {
    await reply(rounds(`outcome="improved" task="A clerk in Suzhou" ${better}`));
    const text = page().textContent!;
    expect(text).toContain("harder task: A clerk in Suzhou");
    expect(text).toContain("Score by round on the harder task");
    expect(text).not.toContain("in your result");
  });
});

describe("what a self-evolution report says about its scores", () => {
  const report = (more: string) =>
    `<Evolution phase="done" outcome="improved" agent={{ from: 1, to: 2 }} versions={["V1", "V2", "V3"]} scores={[
      { name: "Total", values: [58, 86, 86], max: 100, total: true },
      { name: "Clear replies", values: [13, 16, 16], max: 20 },
      { name: "Refund fees", values: [45, 70, 70], max: 80, measured: true }]} ${more} />`;
  const rows = () => [...page().querySelectorAll("tr")].map((row) => row.textContent);

  it("says once why an attempt that scored as high was not adopted", async () => {
    const why = "Fell from 100 to 15 on the other task";
    await reply(report(`rejected={[{ version: "V2", reason: "${why}" }]}`));
    expect(page().textContent).not.toContain(why);
    await openDetails();
    expect(page().textContent!.split(why)).toHaveLength(2);
    expect(page().textContent).toContain(`Attempt 1${why}`);
    await unmountAll();
    await reply(report(`rejected={["V2"]}`));
    await openDetails();
    expect(page().textContent).not.toContain("Why not adopted");
  });

  it("shows why nothing was adopted without opening anything, the deciding attempt's reason", async () => {
    const run = (rejected: string) =>
      `<Evolution phase="done" outcome="rolled_back" agent={{ from: 1, to: 1 }} versions={["V1", "V2", "V3"]} rejected={${rejected}} scores={[{ name: "Total", values: [90, 17, 67], max: 100, total: true }]} />`;
    await reply(
      run(`[{ version: "V2", reason: "It scored 17" }, { version: "V3", reason: "It scored 67" }]`),
    );
    expect(page().textContent).toContain("Attempt 2It scored 67");
    expect(page().textContent).not.toContain("It scored 17");
    await openDetails();
    expect(page().textContent).toContain("Attempt 1It scored 17");
  });

  it("explains blind judging in the details, only where versions were compared", async () => {
    const run = (outcome: string) =>
      `<Evolution phase="done" outcome="${outcome}" versions={["V1", "V2"]} scores={[{ name: "Total", values: [66, 100], max: 100, total: true }]} />`;
    for (const outcome of ["improved", "rolled_back"]) {
      await reply(run(outcome));
      expect(page().textContent).not.toMatch(/blind|without knowing/i);
      await openDetails();
      expect(page().textContent).toContain("without knowing which answer");
      await unmountAll();
    }
    await reply(run("kept"));
    await openDetails();
    expect(page().textContent).not.toMatch(/blind|without knowing/i);
  });

  it("says a check that held at a low score is not worse, not that it passed", async () => {
    await reply(
      report(`check={{ name: "Other task", from: 33.3, to: 33.3, max: 100, kind: "sibling" }}`),
    );
    await openDetails();
    expect(page().textContent).toContain("Not worse");
    expect(page().textContent).not.toContain("Passed");
  });

  it("draws situations handled, without a word of points or judges", async () => {
    await reply(
      `<Evolution phase="done" outcome="rolled_back" agent={{ from: 4, to: 4 }} versions={["First", "Round 1"]} best="First" situations={{ passed: [58, 60], total: 80 }} rejected={[{ version: "Round 1", reason: "Not enough" }]} causes={["No name is given."]} />`,
    );
    expect(page().textContent).toContain("Situations handled58of 80");
    await openDetails();
    expect(page().textContent).toContain("Round 1Not enough");
    expect(page().textContent).toContain("Situations the first result did not handle");
    expect(page().textContent).not.toMatch(/points|judge|score/i);
  });

  it("tells the points of another task apart from the situations beside them", async () => {
    await reply(
      `<Evolution phase="done" outcome="improved" versions={["First", "Round 1"]} best="Round 1" situations={{ passed: [58, 73], total: 80 }} check={{ from: 70, to: 85, max: 100, kind: "sibling" }} />`,
    );
    await openDetails();
    expect(page().textContent).toContain("of 80");
    expect(page().textContent).toContain("70→85 of 100 points");
  });

  it("says of a result that was good already what was put right in it, and what was left", async () => {
    const good = (rest: string) =>
      `<Evolution phase="done" outcome="kept" agent={{ from: 4, to: 4 }} versions={["First"]} best="First" situations={{ passed: [57], total: 60 }} ${rest} />`;
    const left = `causes={["No name is given."]}`;
    await reply(
      good(
        `better={[{ what: "She asks when the money arrives", before: "In a week.", after: "In 14 days." }]} ${left}`,
      ),
    );
    const text = page().textContent!;
    expect(text).toContain("Corrected");
    expect(text).toContain("What was corrected");
    expect(text).toContain("In 14 days.");
    expect(text).toContain("Situations still not handled");
    expect(text).toContain("No name is given.");
    expect(text).not.toContain("Unchanged");
    await unmountAll();
    await reply(good(left));
    expect(page().textContent).toContain("Unchanged");
    expect(page().textContent).toContain("No name is given.");
  });

  it("keeps what trials measured apart from what judges decided", async () => {
    await reply(report(`trials={{ passed: [9, 12, 14], total: 16 }}`));
    expect(page().textContent).toContain("14 of 16 trials passed, 9 before");
    await openDetails();
    expect(rows().slice(1)).toEqual(
      [
        "Total of 100588686↑+28",
        "Measured: every version ran the same 16 trials",
        "Trials passed 9/1612/1614/16↑+5",
        "Refund fees of 80457070↑+25",
        "Scored by judges",
        "Clear replies of 20131616↑+3",
      ].map((row) => row.replace("↑", "")),
    );
    await unmountAll();
    await reply(report(""));
    await openDetails();
    expect(rows().join()).toContain("Measured by running it");
    expect(rows().join()).toContain("Scored by judges");
  });

  it("says in the open, and over the table, that every point is opinion when nothing was measured", async () => {
    const plain = (marks: readonly string[], outcome = "improved") =>
      `<Evolution phase="done" outcome="${outcome}" versions={["V1", "V2"]} scores={[
        { name: "Total", values: [66, 100], max: 100, total: true },
        { name: "Amount", values: [46, 80], max: 80 ${marks[0]} },
        { name: "Clear", values: [20, 20], max: 20 ${marks[1]} }]} />`;
    const label = "All points are the judges' opinion";
    const said = () => rows().filter((row) => row!.includes("opinion"));
    await reply(plain([", judged: true", ", judged: true"]));
    expect(page().textContent).toContain(`${label}. No test could be run.`);
    await openDetails();
    expect(rows()[1]).toBe(label);
    expect(said()).toEqual([label]);
    // An older report marks one row or none: the others are no more verified for that.
    for (const marks of [
      ["", ", judged: true"],
      ["", ""],
    ]) {
      await unmountAll();
      await reply(plain(marks));
      expect(page().textContent).toContain(`${label}. No test was run.`);
      await openDetails();
      expect(said()).toEqual([label]);
    }
    // A version that was kept had reviewers and no judges.
    await unmountAll();
    await reply(plain([", judged: true", ", judged: true"], "kept"));
    await openDetails();
    expect(said()).toEqual(["All points are the reviewers' opinion"]);
  });
});

describe("the chart of a self-evolution report", () => {
  const SCORES = [
    { name: "Total", values: [60, 90, 100], max: 100, total: true },
    // Ties the total in the last version, and the other criterion in all three.
    { name: "Legal basis", values: [40, 40, 40], max: 40 },
    { name: "Clear writing", values: [20, 20, 20], max: 20 },
    { name: "Amount owed", values: [0, 30, 40], max: 40 },
  ];
  const REPORT = `<Evolution phase="done" outcome="improved" agent={{ from: 4, to: 5 }} versions={["V1", "V2", "V3"]} scores={${JSON.stringify(SCORES)}} />`;

  /** The height a drawn point stands at, read off the plot's own axis: 0 to 100. */
  function drawnShares(name: string, top = "100"): number[] {
    const tick = (value: string) => {
      const label = [...page().querySelectorAll('[data-part="axis"]')].find(
        (el) =>
          el.textContent === value && el.previousElementSibling?.matches('[data-part="grid"]'),
      )!;
      return Number(label.previousElementSibling!.getAttribute("y1"));
    };
    const [zero, full] = [tick("0"), tick(top)];
    const line = page().querySelector(`[data-score="${name}"]`)!;
    return [...line.querySelectorAll('[data-part="point"]')].map((point) => {
      // A square of the point's size, or a path that starts straight above or beside its centre.
      const y = point.hasAttribute("y")
        ? Number(point.getAttribute("y")) + Number(point.getAttribute("height")) / 2
        : centreOf(point.getAttribute("d")!);
      return ((zero - y) / (zero - full)) * 100;
    });
  }

  /** The heights a drawn line goes through. */
  const lineOf = (name: string): number[] =>
    [
      ...page()
        .querySelector(`[data-score="${name}"] [data-part="series"]`)!
        .getAttribute("d")!
        .matchAll(/[ML][\d.]+,([\d.]+)/g),
    ].map((match) => Number(match[1]));

  /** The centre of a point's outline: a diamond and a triangle start at the top, a circle beside. */
  function centreOf(d: string): number {
    const ys = [...d.matchAll(/[ML]-?[\d.]+,(-?[\d.]+)/g)].map((match) => Number(match[1]));
    if (d.includes("a")) return ys[0]!;
    // The triangle reaches 0.8 as far down as up.
    const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    return ys.length === 4 ? (top + bottom) / 2 : top + (bottom - top) / 1.8;
  }

  /** Picks what the total is held against, in the menu beside it. */
  async function compareWith(name: string) {
    await click(page().querySelector('[aria-haspopup="listbox"]')!);
    await click(
      [...page().querySelectorAll('[role="option"]')].find((el) => el.textContent === name)!,
    );
  }

  it("draws every score at its own height, however many tie", async () => {
    const box = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 600, 200));
    try {
      await reply(REPORT);
      for (const { name, values, max, total } of SCORES) {
        if (total !== true) await compareWith(name);
        const drawn = drawnShares(name);
        expect(drawn).toHaveLength(values.length);
        drawn.forEach((share, i) => expect(share).toBeCloseTo((values[i]! / max) * 100, 5));
      }
    } finally {
      box.mockRestore();
    }
  });

  it("marks the axis of situations in situations, the unit of the values in it", async () => {
    const box = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 600, 200));
    try {
      await reply(
        `<Evolution phase="done" outcome="rolled_back" versions={["First", "Round 1"]} best="First" situations={{ passed: [58, 60], total: 80 }} rejected={["Round 1"]} />`,
      );
      expect(page().textContent).toContain("Situations handled, of 80");
      const axis = [...page().querySelectorAll('[data-part="axis"][text-anchor="end"]')];
      expect(axis.map((el) => el.textContent)).toEqual(["0", "20", "40", "60", "80"]);
      drawnShares("Situations handled", "80").forEach((share, i) =>
        expect((share * 80) / 100).toBeCloseTo([58, 60][i]!, 5),
      );
      // The refused round is a point of its own: no line leads there.
      expect(lineOf("Situations handled")).toHaveLength(1);
    } finally {
      box.mockRestore();
    }
  });

  it("keeps the line of the best result level through weaker rounds, and every round's point", async () => {
    const box = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 600, 200));
    try {
      const totals = [4.3, 97.9, 64.9, 66.9, 85.2, 89.4, 97.9];
      const names = ["First", ...[1, 2, 3, 4, 5, 6].map((n) => `Round ${n}`)];
      await reply(
        `<Evolution phase="done" outcome="improved" agent={{ from: 1, to: 2 }} versions={${JSON.stringify(names)}} best="Round 6" rejected={["Round 2", "Round 3"]} scores={[{ name: "Total", values: ${JSON.stringify(totals)}, max: 100, total: true }]} />`,
      );
      const lines = page().querySelectorAll('[data-score="Total"] [data-part="series"]');
      expect(lines).toHaveLength(1);
      const heights = [...lines[0]!.getAttribute("d")!.matchAll(/[ML][\d.]+,([\d.]+)/g)].map(
        (match) => Number(match[1]),
      );
      // The page's y grows downwards.
      heights.slice(1).forEach((y, i) => expect(y).toBeLessThanOrEqual(heights[i]!));
      const drawn = drawnShares("Total");
      expect(drawn).toHaveLength(totals.length);
      totals.forEach((value, i) => expect(drawn[i]).toBeCloseTo(value, 5));
    } finally {
      box.mockRestore();
    }
  });

  it("keeps the first value clear of the axis in a narrow card, whatever it is", async () => {
    const box = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 240, 200));
    try {
      for (const first of [0, 25, 49.2, 50.5, 100]) {
        await reply(
          `<Evolution phase="done" outcome="improved" versions={["V1", "V2", "V3"]} rejected={["V2"]} scores={[{ name: "Total", values: [${first}, 56.2, 76.4], max: 100, total: true }]} />`,
        );
        const [value] = page().querySelectorAll('[data-part="label"]');
        const axis = [...page().querySelectorAll('[data-part="axis"][text-anchor="end"]')];
        const right = Math.max(...axis.map((el) => Number(el.getAttribute("x"))));
        // The names under neighbouring columns stay apart, 8 px at the most for a character.
        const names = [...page().querySelectorAll('[data-part="axis"][text-anchor="middle"]')].map(
          (el) => ({ x: Number(el.getAttribute("x")), half: el.textContent!.length * 4 }),
        );
        for (const [i, name] of names.slice(1).entries())
          expect(name.x - name.half).toBeGreaterThan(names[i]!.x + names[i]!.half);
        // 9 px holds a figure in every theme's face at this size.
        expect(Number(value!.getAttribute("x")) - value!.textContent!.length * 9).toBeGreaterThan(
          right,
        );
        await unmountAll();
      }
    } finally {
      box.mockRestore();
    }
  });

  it("holds one criterion at a time against the total, and puts it away again", async () => {
    const box = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 600, 200));
    const drawn = () =>
      [...page().querySelectorAll("[data-score]")].map((el) => el.getAttribute("data-score"));
    try {
      await reply(REPORT);
      expect(drawn()).toEqual(["Total"]);
      await compareWith("Legal basis");
      await compareWith("Amount owed");
      expect(drawn()).toEqual(["Total", "Amount owed"]);
      await compareWith("None");
      expect(drawn()).toEqual(["Total"]);
    } finally {
      box.mockRestore();
    }
  });
});

describe("a chart in a reply", () => {
  it("has its numbers as a table for a screen reader before anyone opens it", async () => {
    await reply(
      `<Chart kind="bar" title="Orders" x={["North", "East"]} series={[{ name: "Q1", values: [820, null] }]} />`,
    );
    const cells = [...page().querySelectorAll("td")].map((cell) => cell.textContent);
    expect(cells).toEqual(["North", "820", "East", "—"]);
    expect(button("Show table")!.getAttribute("aria-expanded")).toBe("false");
  });
});
