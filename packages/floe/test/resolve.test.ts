import { describe, expect, it } from "vitest";
import {
  check,
  parseFloe,
  resolve,
  scopeOf,
  type FloeChanges,
  type FloeComponentName,
  type FloeElement,
  type FloeNode,
  type FloeProps,
} from "../src/index.js";

function find(nodes: readonly FloeNode[], name: string): FloeElement | undefined {
  for (const node of nodes) {
    if (node.type === "text") continue;
    const found = node.name === name ? node : find(node.children, name);
    if (found !== undefined) return found;
  }
  return undefined;
}

function propsOf<N extends FloeComponentName>(
  name: N,
  text: string,
  changes: FloeChanges = {},
): FloeProps[N] {
  const doc = parseFloe(text);
  return resolve(find(doc.nodes, name) as FloeElement<N>, scopeOf(doc, changes)).props;
}

describe("a reply's state", () => {
  const text = `<State nights={3} total={nights * 180} />
<Slider label="Nights" bind="nights" min={1} max={10} />
<Stat label="Total" value={total} />`;

  it("starts at the declared values and follows what the reader changes", () => {
    expect(propsOf("Slider", text).value).toBe(3);
    expect(propsOf("Stat", text).value).toBe(540);
    expect(propsOf("Stat", text, { nights: 5 }).value).toBe(900);
  });

  it("starts at the control's own value when nothing declares it", () => {
    const undeclared = `<Slider label="N" bind="n" min={2} max={9} />\n<Stat label="S" value={n * 2} />`;
    expect(propsOf("Stat", undeclared).value).toBe(4);
  });

  it("gives a control without a name a state of its own", () => {
    const doc = parseFloe(
      '<Slider label="A" min={1} max={5} />\n<Slider label="B" min={1} max={5} />',
    );
    const [a, b] = doc.nodes as FloeElement<"Slider">[];
    const { bind } = resolve(a!, scopeOf(doc)).props;
    const scope = scopeOf(doc, { [bind]: 4 });
    expect(resolve(a!, scope).props).toMatchObject({ value: 4, bound: false });
    expect(resolve(b!, scope).props.value).toBe(1);
  });

  it("has no value for names that depend on each other", () => {
    expect(
      propsOf("Stat", '<State a={b + 1} b={a + 1} />\n<Stat label="A" value={a} />'),
    ).not.toHaveProperty("value");
  });
});

describe("the props a component gets", () => {
  it("works out a change from the figure before", () => {
    expect(
      propsOf("Stat", '<Stat label="Rent" value={1900} from={2100} format="usd" />').delta,
    ).toBe(-200);
    expect(propsOf("Stat", '<Stat label="Rent" value="up a lot" from="low" />')).not.toHaveProperty(
      "delta",
    );
  });

  it("numbers the points of a chart that names none", () => {
    expect(propsOf("Chart", '<Chart series={[3, 1, 2]} title="Runs" />')).toMatchObject({
      kind: "line",
      x: [1, 2, 3],
      series: [{ name: "Runs", values: [3, 1, 2] }],
    });
  });

  it("holds a slider inside its range", () => {
    const text = '<Slider label="N" bind="n" min={1} max={10} />';
    expect(propsOf("Slider", text, { n: 99 }).value).toBe(10);
    expect(propsOf("Slider", text, { n: "x" }).value).toBe(1);
  });

  it("matches a picked option by its value or its label", () => {
    const text =
      '<Choice label="Plan" bind="plan" multiple options={["A", {value: 2, label: "Two", note: "n"}]} />';
    expect(propsOf("Choice", text, { plan: ["A", "2"] }).picked).toEqual(["A", 2]);
    expect(propsOf("Choice", text, { plan: "Two" }).picked).toEqual([2]);
    expect(propsOf("Choice", text, { plan: "gone" }).picked).toEqual([]);
  });

  it("reads another word for the same thing", () => {
    expect(propsOf("Callout", '<Callout type="info">x</Callout>').tone).toBe("note");
    expect(propsOf("Step", '<Steps><Step status="in-progress">x</Step></Steps>').state).toBe(
      "active",
    );
    expect(
      propsOf("Chart", '<Chart kind="pie" x={["a"]} series={[{name: "s", values: [1]}]} />').kind,
    ).toBe("donut");
  });

  it("gives a button the values its press sets, for the state as it is", () => {
    const text = "<State n={2} />\n<Button set={{n: n + 1}}>More</Button>";
    expect(propsOf("Button", text, { n: 7 }).set).toEqual({ n: 8 });
  });

  it("drops an outcome from a run that has not ended", () => {
    expect(
      propsOf("Evolution", '<Evolution phase="verify" outcome="improved" />'),
    ).not.toHaveProperty("outcome");
  });
});

describe("a value that is wrong", () => {
  it.each([
    ["a wrong word", '<Card tone="loud">x</Card>', /one of neutral, info/],
    ["text for a number", '<Slider label="N" min="low" max={9} />', /wants a number/],
    ["a name nobody declares", '<Stat label="A" value={nope * 2} />', /<State nope=/],
    [
      "series and x of different length",
      '<Chart x={["a","b"]} series={[{name:"s",values:[1]}]} />',
      /1 values for 2/,
    ],
    [
      "a function that does not exist",
      '<Stat label="A" value={roundup(2)} />',
      /functions are round/,
    ],
    ["a loop", '<Stat label="A" value={xs.map(x => x)} />', /write the values out/],
  ])("%s: says how to write it", (_, text, message) => {
    const report = check(text);
    expect(report).toMatchObject({ ok: false, blocks: 1, validBlocks: 0 });
    expect(report.problems.map((each) => each.message).join("\n")).toMatch(message);
  });

  it("leaves the rest of the block standing", () => {
    const text = '<Card title="Kept" tone="loud"><Stat label="A" value={1} /></Card>';
    expect(propsOf("Card", text)).toEqual({ title: "Kept", tone: "neutral" });
    expect(propsOf("Stat", text).value).toBe(1);
  });
});
