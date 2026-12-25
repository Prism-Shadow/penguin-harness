/**
 * What an evolution report concludes from its scores: which versions it compares, why the Agent
 * stayed as it was, and that nothing unknown is ever read as zero.
 */
import { describe, expect, it } from "vitest";
import { parseFloe, createScope, resolveProps } from "@prismshadow/floe";
import type { FloeElement, FloeEvolutionProps } from "@prismshadow/floe";
import {
  checkHeld,
  evolutionView as viewOf,
  totalScore,
} from "../src/components/content/floe/evolution/evolution-model";
import {
  bestSoFar,
  countTicks,
  placeOf,
} from "../src/components/content/floe/evolution/score-path";

/** The report as the script writes it, read by the language itself. */
function report(attributes: string): FloeEvolutionProps {
  const doc = parseFloe(`<Evolution ${attributes} />`);
  const node = doc.nodes[0] as FloeElement;
  return resolveProps(node, createScope(doc)).props as FloeEvolutionProps;
}

const evolutionView = (props: FloeEvolutionProps) => viewOf(props, "en");

const total = (values: string) =>
  `scores={[{ name: "Total", values: ${values}, max: 100, total: true }]}`;

describe("the line of the best result", () => {
  it("never falls, and ends at the result in use", () => {
    expect(bestSoFar([4.3, 97.9, 64.9, 85.2, 97.9], 4)).toEqual([4.3, 97.9, 97.9, 97.9, 97.9]);
    // What was tried after it led nowhere, so no line leads there.
    expect(bestSoFar([48, 61, 55, 89, 72], 3)).toEqual([48, 61, 61, 89, null]);
  });

  it("leaves out a score above the result in use, which was not taken", () => {
    expect(bestSoFar([78, 82, 80, 79], 2)).toEqual([78, 78, 80, null]);
    expect(bestSoFar([78, 74, 82, 70], 0)).toEqual([78, null, null, null]);
    expect(bestSoFar([null, 60, 80], 2)).toEqual([null, 60, 80]);
  });

  it("does not go through a refused result that no later one was made from", () => {
    expect(bestSoFar([58, 60, 73], 2, [false, true, false])).toEqual([58, 58, 73]);
  });
});

describe("the axis of a count", () => {
  it("goes by round numbers up to how many there were", () => {
    expect(countTicks(80)).toEqual([0, 20, 40, 60, 80]);
    expect(countTicks(14)).toEqual([0, 5, 10, 14]);
    expect(countTicks(3)).toEqual([0, 1, 2, 3]);
  });

  it("leaves out a round number that stands too close to its end", () => {
    expect(countTicks(82)).toEqual([0, 20, 40, 60, 82]);
  });
});

describe("where a middle score is written", () => {
  it("is off the line: under a weaker one, over the best, beside a line that goes on rising", () => {
    expect(placeOf(60, 80, 90)).toBe("under");
    expect(placeOf(80, 80, 80)).toBe("above");
    expect(placeOf(82, 78, 78)).toBe("above");
    expect(placeOf(61, 61, 89)).toBe("beside");
  });
});

describe("an evolution report", () => {
  it("compares the first version with the adopted one, stepping over a rejected attempt", () => {
    const view = evolutionView(
      report(
        `phase="done" outcome="improved" versions={["V1", "V2", "V3"]} rejected={["V2"]} ${total("[58, 54, 91]")}`,
      ),
    );
    expect(view.total).toEqual({ from: 58, to: 91, max: 100 });
    expect(view.versions.map(({ rejected }) => rejected)).toEqual([false, true, false]);
  });

  it("judges a run that adopted none by its last attempt, the one its check belongs to", () => {
    const run = (values: string) =>
      evolutionView(
        report(
          `phase="done" outcome="rolled_back" versions={["V1", "V2", "V3"]} check={{ from: 95, to: 87, max: 100, kind: "sibling" }} ${total(values)}`,
        ),
      );
    // The first attempt scored higher than the last, but it is not what decided.
    expect(run("[87, 98, 88]")).toMatchObject({ reason: "check", total: { from: 87, to: 88 } });
    expect(run("[72, 60, 72]")).toMatchObject({
      reason: "not_higher",
      total: { from: 72, to: 72 },
    });
    expect(run("[72, 60, null]").shownIndex).toBe(1);
  });

  it("blames the check only when the score rose and the check fell", () => {
    const base = `phase="done" outcome="rolled_back" versions={["V1", "V2"]} ${total("[60, 88]")}`;
    const fell = `check={{ from: 80, to: 64, max: 100, kind: "sibling" }}`;
    const held = `check={{ from: 80, to: 80, max: 100, kind: "sibling" }}`;
    expect(evolutionView(report(`${base} ${fell}`)).reason).toBe("check");
    // Two judges may disagree while both means hold: the card must not invent the reason.
    expect(evolutionView(report(`${base} ${held}`)).reason).toBe("not_confirmed");
  });

  it("compares the first result with the one in use, whichever round that was", () => {
    const run = (best: string, values: string, check = "") =>
      evolutionView(
        report(
          `phase="done" outcome="rolled_back" versions={["First", "Round 1", "Round 2"]} best="${best}" ${check} ${total(values)}`,
        ),
      );
    const worse = "check={{ from: 80, to: 64, max: 100 }}";
    expect(run("Round 1", "[60, 88, 70]", worse)).toMatchObject({
      betterOnly: true,
      reason: "check",
      total: { from: 60, to: 88 },
    });
    // The report does not say why the version stayed, so the card has no reason to give.
    expect(run("Round 1", "[60, 88, 70]")).not.toHaveProperty("reason");
    // The first result stands: one score, and why no round took its place.
    expect(run("First", "[60, 58, 59]")).toMatchObject({
      betterOnly: false,
      reason: "not_higher",
      total: { from: 60 },
    });
    expect(run("First", "[60, 80, 59]").reason).toBe("not_confirmed");
  });

  it("leaves an unknown score out instead of counting it as zero", () => {
    const view = evolutionView(
      report(`phase="done" outcome="improved" versions={["V1", "V2"]} ${total("[null, 80]")}`),
    );
    expect(view.total).toEqual({ to: 80, max: 100 });
    const score = { max: 50, total: false, judged: false, unverified: false, measured: false };
    expect(
      totalScore([
        { ...score, name: "A", values: [10, 40] },
        { ...score, name: "B", values: [null, 50] },
      ])?.values,
    ).toEqual([null, 90]);
  });

  it("holds a retest to a higher bar than another task", () => {
    const same = { from: 70, to: 70, max: 100 };
    expect(checkHeld({ ...same, kind: "sibling" })).toBe(true);
    expect(checkHeld({ ...same, kind: "retest" })).toBe(false);
    expect(checkHeld({ to: 70, max: 100, kind: "sibling" })).toBeUndefined();
  });
});
