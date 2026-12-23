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
import { placeOf } from "../src/components/content/floe/evolution/score-chart";

/** The report as the script writes it, read by the language itself. */
function report(attributes: string): FloeEvolutionProps {
  const doc = parseFloe(`<Evolution ${attributes} />`);
  const node = doc.nodes[0] as FloeElement;
  return resolveProps(node, createScope(doc)).props as FloeEvolutionProps;
}

const evolutionView = (props: FloeEvolutionProps) => viewOf(props, "en");

const total = (values: string) =>
  `scores={[{ name: "Total", values: ${values}, max: 100, total: true }]}`;

describe("where a middle score is written", () => {
  it("is on the side no line crosses, or beside its own stem when both are taken", () => {
    const above = { under: false, aside: false };
    const under = { under: true, aside: false };
    // The page's y grows downwards: a level of 40 stands above a point at 60.
    expect(placeOf(60, undefined, [])).toEqual(above);
    expect(placeOf(60, 40, [])).toEqual(under);
    expect(placeOf(60, 80, [])).toEqual(above);
    expect(placeOf(60, 60, [])).toEqual(above);
    // An adopted version's slope passes close: over it, under it, and on its free side.
    expect(placeOf(60, 80, [62])).toEqual(above);
    expect(placeOf(60, 80, [50])).toEqual({ under: true, aside: true });
    expect(placeOf(60, 40, [70])).toEqual({ under: false, aside: true });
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
