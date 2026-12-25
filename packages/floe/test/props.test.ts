import { describe, expect, it } from "vitest";
import {
  checkFloe,
  createScope,
  evolutionVersions,
  parseFloe,
  resolveProps,
  type FloeElement,
  type FloeName,
  type FloePropsMap,
  type FloeValue,
} from "../src/index.js";

/** The props of the first element of that name, for what the reader changed. */
function props<Name extends FloeName>(
  name: Name,
  text: string,
  changes: Record<string, FloeValue> = {},
): FloePropsMap[Name] | null {
  const doc = parseFloe(text);
  const find = (nodes: typeof doc.nodes): FloeElement | undefined => {
    for (const node of nodes) {
      if (node.kind !== "element") continue;
      const found = node.name === name ? node : find(node.children);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return resolveProps(find(doc.nodes) as FloeElement<Name>, createScope(doc, changes)).props;
}

const problems = (text: string): string[] => checkFloe(text).issues.map(({ code }) => code);

describe("a Stat", () => {
  it("shows what changed when it knows the value before", () => {
    expect(
      props("Stat", '<Stat label="Rent" value={1200} from={1000} format="usd" better="down" />'),
    ).toEqual({
      label: "Rent",
      value: 1200,
      from: 1000,
      format: "usd",
      better: "down",
    });
  });

  it("reads a figure written as text", () => {
    expect(props("Stat", '<Stat label="Rent" value="$1,200.50" from="$1,000" />')).toMatchObject({
      value: 1200.5,
      from: 1000,
      format: "usd",
      digits: 2,
    });
    expect(props("Stat", "<Stat label='Next train'>10:42</Stat>")).toMatchObject({
      value: "10:42",
    });
  });

  it("keeps where a figure is from, and only a real address", () => {
    expect(
      props("Stat", '<Stat value={1} source="BLS" href="https://www.bls.gov/x" asOf="Nov 2026" />'),
    ).toMatchObject({ source: "BLS", href: "https://www.bls.gov/x", asOf: "Nov 2026" });
    const bad = '<Stat value={1} source="BLS" href="javascript:alert(1)" />';
    expect(props("Stat", bad)).not.toHaveProperty("href");
    expect(problems(bad)).toEqual(["bad_value"]);
  });

  it("shows an unknown figure as unknown", () => {
    expect(props("Stat", '<Stat label="Rent" value={null} />')).toMatchObject({ value: "—" });
  });
});

describe("a Chart's data", () => {
  const sales = { x: ["Jan", "Feb"], series: [{ name: "Sales", values: [3, 5] }] };

  it.each([
    '<Chart x={["Jan", "Feb"]} series={[{name: "Sales", values: [3, 5]}]} />',
    '<Chart x={["Jan", "Feb"]} series={[{label: "Sales", data: [3, 5]}]} />',
    '<Chart x={["Jan", "Feb"]} series={{Sales: [3, 5]}} />',
    '<Chart title="Sales" x={["Jan", "Feb"]} y={[3, 5]} />',
    '<Chart data={[{month: "Jan", Sales: 3}, {month: "Feb", Sales: 5}]} x="month" y="Sales" />',
    '<Chart data={[{month: "Jan", Sales: 3}, {month: "Feb", Sales: 5}]} />',
    '<Chart data={[{month: "Jan", v: 3}, {month: "Feb", v: 5}]} x="month" series={[{key: "v", name: "Sales"}]} />',
  ])("is one shape however it was written: %s", (text) => {
    expect(props("Chart", text)).toMatchObject(sales);
    expect(checkFloe(text).ok).toBe(true);
  });

  it("follows the state", () => {
    const text =
      '<State n={2} /><Chart x={range(1, n)} series={[{name: "a", values: map(range(1, n), i => i * 10)}]} />';
    expect(props("Chart", text)).toMatchObject({ x: [1, 2], series: [{ values: [10, 20] }] });
    expect(props("Chart", text, { n: 3 })).toMatchObject({
      x: [1, 2, 3],
      series: [{ values: [10, 20, 30] }],
    });
  });

  it("draws a record that ends before a forecast does", () => {
    const text = '<Chart x={["a", "b", "c"]} series={[{name: "s", values: [1, 2]}]} />';
    expect(props("Chart", text)).toMatchObject({ series: [{ values: [1, 2, null] }] });
    expect(checkFloe(text).ok).toBe(true);
  });

  it("names a series with more values than places to put them", () => {
    const text = '<Chart x={["a"]} series={[{name: "s", values: [1, 2]}]} />';
    expect(props("Chart", text)).toMatchObject({ series: [{ values: [1] }] });
    expect(checkFloe(text)).toMatchObject({ ok: false, issues: [{ code: "uneven_series" }] });
  });

  it("names the points of a scatter", () => {
    const text =
      '<Chart kind="scatter" data={[{city: "Oslo", rent: 10, pay: 20}, {city: "Rome", rent: 7, pay: 11}]} x="rent" y="pay" />';
    expect(props("Chart", text)).toMatchObject({
      x: [10, 7],
      labels: ["Oslo", "Rome"],
      series: [{ values: [20, 11] }],
    });
  });

  it("is nothing to draw without data, and the author is told how to write it", () => {
    expect(props("Chart", '<Chart title="Sales" />')).toBeNull();
    expect(checkFloe('<Chart title="Sales" />').issues[0]!.message).toContain("series={[");
  });
});

describe("a control", () => {
  it("changes the state it is bound to, whichever way that was written", () => {
    for (const text of [
      '<Slider label="Nights" bind="nights" min={1} max={10} />',
      "<Slider label='Nights' bind={nights} min={1} max={10} />",
      "<State nights={1} /><Slider label='Nights' value={nights} min={1} max={10} />",
    ]) {
      expect(props("Slider", text)).toMatchObject({ bind: "nights", min: 1, max: 10, step: 1 });
    }
  });

  it("is told when its share would read a hundred times too small", () => {
    const slider = (format: string): string =>
      `<Slider bind="rate" min={0.1} max={0.25} step={0.005} format="${format}" />`;
    expect(problems(slider("percent"))).toEqual(["percent_of_one"]);
    expect(problems(slider("ratio"))).toEqual([]);
  });

  it("works without a name", () => {
    const doc = parseFloe('<Toggle label="Lunch" value />');
    const { bind } = props("Toggle", '<Toggle label="Lunch" value />')!;
    expect(createScope(doc).get(bind)).toBe(true);
    expect(createScope(doc, { [bind]: false }).get(bind)).toBe(false);
  });

  it("answers with a pick that nothing else could read", () => {
    expect(props("Choice", '<Choice label="Next?" options={["A"]} />')?.send).toBe(true);
    expect(props("Choice", '<Choice label="Next?" bind="next" options={["A"]} />')?.send).toBe(
      false,
    );
  });

  it("takes options as words or with a value", () => {
    expect(
      props(
        "Select",
        '<Select bind="a" options={["One", {label: "Two", value: 2, description: "more"}]} />',
      ),
    ).toMatchObject({
      options: [
        { label: "One", value: "One" },
        { label: "Two", value: 2, description: "more" },
      ],
    });
  });
});

describe("a Button", () => {
  it("computes what it sets from the state as it is now", () => {
    const text = "<State n={1} /><Button set={{n: n + 1}}>More</Button>";
    expect(props("Button", text)).toEqual({ label: "More", set: { n: 2 } });
    expect(props("Button", text, { n: 5 })).toEqual({ label: "More", set: { n: 6 } });
  });

  it("closes with the question unless it says it can be pressed at any time", () => {
    expect(props("Button", '<Button label="Undo" send="Undo it" />')).toEqual({
      label: "Undo",
      send: "Undo it",
    });
    const { ok, issues } = checkFloe('<Button label="Undo" send="Undo it" anytime />');
    expect({ ok, issues }).toEqual({ ok: true, issues: [] });
    expect(props("Button", '<Button label="Undo" send="Undo it" anytime />')?.anytime).toBe(true);
  });

  it("is reported when it would do nothing", () => {
    expect(problems("<Button onClick={() => go()}>Go</Button>")).toEqual([
      "bad_expression",
      "button_does_nothing",
    ]);
  });
});

describe("names a model brings from elsewhere", () => {
  it("are read as what they mean here", () => {
    expect(props("Callout", '<Callout type="error" title="Stop">x</Callout>')).toMatchObject({
      tone: "danger",
    });
    expect(props("Step", '<Step title="a" status="in_progress" />')).toMatchObject({
      status: "now",
    });
    expect(props("Chart", '<Chart type="pie" data={[{name: "a", value: 1}]} />')).toMatchObject({
      kind: "donut",
    });
  });

  it("are named when they mean nothing here", () => {
    const { ok, issues } = checkFloe('<Card title="a" style={{color: "red"}} titel="b">x</Card>');
    expect(ok).toBe(true);
    expect(issues.map(({ message }) => message).join()).toMatch(
      /theme decides[^]*did you mean `title`\?/,
    );
  });
});

describe("a text written once per language", () => {
  const label = (written: string, lang: "en" | "zh") => {
    const doc = parseFloe(`<Button label={${written}} send="undo" />`);
    const button = doc.nodes[0] as FloeElement<"Button">;
    return resolveProps(button, createScope(doc), lang).props?.label;
  };

  it("is the reader's own, or the one there is", () => {
    const both = '{en: "Undo", zh: "撤销"}';
    expect(label(both, "en")).toBe("Undo");
    expect(label(both, "zh")).toBe("撤销");
    expect(label('{zh: "撤销"}', "en")).toBe("撤销");
  });
});

describe("an Evolution", () => {
  const block = (rest: string): string =>
    `<Evolution phase="done" scores={[{name: "Total", values: [60, 100], max: 100, total: true}]} versions={["V1", "V2"]} ${rest} />`;

  it("keeps apart a criterion scored by opinion and one nobody could verify", () => {
    const rows = props(
      "Evolution",
      `<Evolution phase="done" outcome="kept" versions={["V1"]} scores={[
        {name: "Amount", values: [40], max: 40},
        {name: "Tone", values: [20], max: 20, judged: true},
        {name: "Fare", values: [0], max: 40, unverified: true}]} />`,
    )?.scores.map(({ judged, unverified }) => [judged, unverified]);
    expect(rows).toEqual([
      [false, false],
      [true, false],
      [false, true],
    ]);
  });

  it("leaves out what it does not know", () => {
    const read = props(
      "Evolution",
      '<Evolution phase="verify" agent={{from: 4}} check={{name: "Clerk", from: 70}} />',
    );
    expect(read).toEqual({
      phase: "verify",
      versions: [],
      scores: [],
      better: [],
      causes: [],
      rejected: [],
      check: { name: "Clerk", from: 70, max: 100, kind: "sibling" },
    });
  });

  it("knows which attempts were not adopted", () => {
    expect(props("Evolution", block('outcome="improved"'))?.rejected).toEqual([]);
    expect(props("Evolution", block('outcome="rolled_back"'))?.rejected).toEqual([1]);
    const three = '<Evolution phase="done" outcome="improved" versions={["V1", "V2", "V3"]} />';
    expect(props("Evolution", three)?.rejected).toEqual([1]);
  });

  it("says why an attempt was not adopted, when the report does", () => {
    const read = (rejected: string) =>
      evolutionVersions(
        props(
          "Evolution",
          `<Evolution phase="done" outcome="improved" agent={{from: 1, to: 2}} versions={["V1", "V2", "V3"]} rejected={${rejected}} />`,
        )!,
        "en",
      ).map(({ rejected, reason }) => [rejected, reason]);
    const why = "Fell from 100 to 15 on the other task";
    expect(read(`[{version: "V2", reason: "${why}"}]`)).toEqual([
      [false, undefined],
      [true, why],
      [false, undefined],
    ]);
    // The form without a reason still means the same, alone or beside one with it.
    expect(read('["V2"]')[1]).toEqual([true, undefined]);
    expect(read('[{version: "V2"}, {version: "V9", reason: "no such version"}]')).toEqual(
      read('["V2"]'),
    );
  });

  it("reads situations handled as the one figure of each version, and points where there are any", () => {
    const read = (more: string) =>
      props(
        "Evolution",
        `<Evolution phase="done" outcome="improved" versions={["First", "Round 1"]} situations={{passed: [29, 35], total: 40}} ${more} />`,
      )!;
    expect(read("").situations).toBe(true);
    expect(read("").scores).toMatchObject([{ values: [29, 35], max: 40, total: true }]);
    const both = read(`scores={[{name: "Total", values: [60, 70], max: 100, total: true}]}`);
    expect(both.situations).toBeUndefined();
    expect(both.scores).toMatchObject([{ values: [60, 70], max: 100 }]);
  });

  it("counts whole trials, and never guesses one", () => {
    const read = (trials: string) =>
      props(
        "Evolution",
        `<Evolution phase="done" outcome="improved" versions={["V1", "V2", "V3"]} trials={${trials}} />`,
      )?.trials;
    expect(read("{passed: [9, null, 14], total: 16}")).toEqual({
      passed: [9, null, 14],
      total: 16,
    });
    expect(read("{passed: [9, 17, 13.5], total: 16}")).toEqual({
      passed: [9, null, null],
      total: 16,
    });
    expect(read("{passed: [9, 12, 14]}")).toBeUndefined();
    expect(read("{passed: [], total: 16}")).toBeUndefined();
  });

  it("is named by the Agent's own versions; an attempt never gets a number of theirs", () => {
    const names = (rest: string, lang: "en" | "zh" = "en") =>
      evolutionVersions(props("Evolution", `<Evolution ${rest} />`)!, lang).map(
        ({ name, rejected }) => (rejected ? `${name}, not adopted` : name),
      );
    const two = 'phase="done" versions={["V1", "V2"]}';
    const three = 'phase="done" versions={["V1", "V2", "V3"]}';
    expect(names(`${two} outcome="improved" agent={{from: 4, to: 5}}`)).toEqual(["v4", "v5"]);
    expect(names(`${three} outcome="improved" agent={{from: 7, to: 8}}`)).toEqual([
      "v7",
      "Attempt 1, not adopted",
      "v8",
    ]);
    expect(names(`${three} outcome="rolled_back" agent={{from: 4, to: 4}}`)).toEqual([
      "v4",
      "Attempt 1, not adopted",
      "Attempt 2, not adopted",
    ]);
    // Still being judged: not a version yet, and not turned down either.
    expect(names('phase="verify" versions={["V1", "V2"]} agent={{from: 4, to: 4}}', "zh")).toEqual([
      "v4",
      "第 1 次尝试",
    ]);
    expect(names(`${two} outcome="improved"`)).toEqual(["V1", "V2"]);
  });

  it("calls a round what the run calls it, and rejects only what is listed", () => {
    const rounds = (names: string, rest: string) =>
      evolutionVersions(
        props("Evolution", `<Evolution phase="done" versions={${names}} ${rest} />`)!,
        "en",
      ).map(({ name, round, rejected }) => [name, round, rejected]);
    const zh = '["初版", "第 1 轮", "第 3 轮"]';
    expect(
      rounds(
        zh,
        'outcome="improved" agent={{from: 1, to: 2}} best="第 3 轮" rejected={["第 1 轮"]}',
      ),
    ).toEqual([
      ["初版", undefined, false],
      ["第 1 轮", 1, true],
      ["第 3 轮", 3, false],
    ]);
    // Helped, and yet nothing was adopted: the Agent stayed, the round was not turned down.
    expect(rounds('["First", "Round 1"]', 'outcome="rolled_back" best="First"')).toEqual([
      ["First", undefined, false],
      ["Round 1", 1, false],
    ]);
  });

  it("reads what is better only where all three parts are written", () => {
    const read = props(
      "Evolution",
      `<Evolution phase="done" outcome="improved" task="A clerk in Suzhou" versions={["First", "Round 1"]} best="Round 9"
        better={[{what: "Floor", before: "two thirds", after: "one half"}, {what: "Steps", after: "in order"}]} />`,
    );
    expect(read?.better).toEqual([{ what: "Floor", before: "two thirds", after: "one half" }]);
    expect(read?.task).toBe("A clerk in Suzhou");
    expect(read).not.toHaveProperty("best");
  });

  it("has no outcome before it is over", () => {
    expect(
      props("Evolution", '<Evolution phase="review" outcome="improved" />'),
    ).not.toHaveProperty("outcome");
  });
});
