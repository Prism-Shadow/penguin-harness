/**
 * What an evolution report concludes from its scores: which versions it compares, why the Agent
 * stayed as it was, and that nothing unknown is ever read as zero.
 */
import { describe, expect, it } from "vitest";
import { parseFloe, createScope, resolveProps } from "@prismshadow/floe";
import type { FloeElement, FloeEvolutionProps } from "@prismshadow/floe";
import {
  checkHeld,
  evolutionView,
  spread,
  spreadColumns,
  totalScore,
} from "../src/components/content/floe/evolution/evolution-model";

/** The report as the script writes it, read by the language itself. */
function report(attributes: string): FloeEvolutionProps {
  const doc = parseFloe(`<Evolution ${attributes} />`);
  const node = doc.nodes[0] as FloeElement;
  return resolveProps(node, createScope(doc)).props as FloeEvolutionProps;
}

const total = (values: string) =>
  `scores={[{ name: "Total", values: ${values}, max: 100, total: true }]}`;

describe("an evolution report", () => {
  it("compares the first version with the adopted one, stepping over a rejected attempt", () => {
    const view = evolutionView(
      report(
        `phase="done" outcome="improved" versions={["V1", "V2", "V3"]} rejected={["V2"]} ${total("[58, 54, 91]")}`,
      ),
    );
    expect(view.total).toEqual({ from: 58, to: 91, max: 100 });
    expect([...view.rejected]).toEqual([1]);
  });

  it("shows the best attempt of a run that adopted none, and says the score did not rise", () => {
    const view = evolutionView(
      report(
        `phase="done" outcome="rolled_back" versions={["V1", "V2", "V3"]} ${total("[72, 60, 72]")}`,
      ),
    );
    expect(view.reason).toBe("not_higher");
    expect(view.total).toEqual({ from: 72, to: 72, max: 100 });
    expect([...view.rejected]).toEqual([1, 2]);
  });

  it("blames the check only when the score rose and the check fell", () => {
    const base = `phase="done" outcome="rolled_back" versions={["V1", "V2"]} ${total("[60, 88]")}`;
    const fell = `check={{ from: 80, to: 64, max: 100, kind: "sibling" }}`;
    const held = `check={{ from: 80, to: 80, max: 100, kind: "sibling" }}`;
    expect(evolutionView(report(`${base} ${fell}`)).reason).toBe("check");
    // Two judges may disagree while both means hold: the card must not invent the reason.
    expect(evolutionView(report(`${base} ${held}`)).reason).toBe("not_confirmed");
  });

  it("leaves an unknown score out instead of counting it as zero", () => {
    const view = evolutionView(
      report(`phase="done" outcome="improved" versions={["V1", "V2"]} ${total("[null, 80]")}`),
    );
    expect(view.total).toEqual({ to: 80, max: 100 });
    const score = { max: 50, total: false, judged: false, unverified: false };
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

describe("scores that tie", () => {
  it("are drawn side by side, inside the plot at both edges", () => {
    expect(spread([10, 10, 10], 6, 10, 100)).toEqual([10, 16, 22]);
    expect(spread([100, 100], 6, 10, 100)).toEqual([100, 94]);
    expect(spread([50, null, 80], 6, 10, 100)).toEqual([50, null, 80]);
  });

  it("stay level when the score did not change, whatever room another line needs", () => {
    // Full marks in both versions; the total joins them in the second.
    const [before, after] = spreadColumns(
      [
        [60, 10],
        [10, 10],
      ],
      6,
      10,
      100,
    );
    expect(after).toEqual([10, 16]);
    expect(before).toEqual([60, 16]);
  });

  it("make room for the total, which stays exactly where its score puts it", () => {
    expect(spread([32, 28, 28, 34], 6, 10, 100)).toEqual([32, 26, 20, 38]);
    // Three criteria above a total near the top: closer together, never outside the plot.
    expect(spread([16, 10, 10, 10], 6, 10, 100)).toEqual([16, 14, 12, 10]);
  });
});
