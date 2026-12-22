import { describe, expect, it } from "vitest";
import {
  check,
  createFloeParser,
  hasFloe,
  parseFloe,
  resolve,
  scopeOf,
  textOf,
  type FloeElement,
  type FloeNode,
} from "../src/index.js";

/** The tree as an outline: names, and texts in quotes. */
function outline(text: string, done = true): unknown[] {
  const doc = parseFloe(text, { done });
  const scope = scopeOf(doc);
  const line = (node: FloeNode): unknown => {
    if (node.type === "text") return textOf(node, scope);
    return node.children.length === 0 ? node.name : { [node.name]: node.children.map(line) };
  };
  return doc.nodes.map(line);
}

function first(
  text: string,
  done = true,
): { element: FloeElement; props: Record<string, unknown> } {
  const doc = parseFloe(text, { done });
  const element = doc.nodes.find((node): node is FloeElement => node.type === "element")!;
  return { element, props: resolve(element, scopeOf(doc)).props as Record<string, unknown> };
}

describe("where a block starts", () => {
  it("reads a tag at the start of a line, between paragraphs of prose", () => {
    expect(outline("Before.\n<Card>\n  Inside.\n</Card>\nAfter.")).toEqual([
      "Before.",
      { Card: ["Inside."] },
      "After.",
    ]);
  });

  it.each([
    ["in a sentence", "Use a <Card> here."],
    ["in a code fence", "```jsx\n<Card>x</Card>\n```"],
    ["in an indented code block", "Code:\n\n    <Card>x</Card>"],
    ["with an unknown name", "<Widget>\nhi\n</Widget>"],
    ["of a generic type", "<State, Action> is the type."],
    ["in lower case", "<details>\nhi\n</details>"],
  ])("leaves a tag %s as text", (_, text) => {
    expect(outline(text)).toEqual([text]);
    expect(hasFloe(text)).toBe(false);
  });

  it("reads several tags on one line", () => {
    expect(outline('<Row><Stat label="A" value={1} /><Stat label="B" value={2} /></Row>')).toEqual([
      { Row: ["Stat", "Stat"] },
    ]);
  });
});

describe("text inside a component", () => {
  it("is Markdown without the component's own indentation", () => {
    expect(
      outline("<Card>\n    - a\n      - b\n\n    ```\n    x\n      y\n    ```\n</Card>"),
    ).toEqual([{ Card: ["- a\n  - b\n\n```\nx\n  y\n```"] }]);
  });

  it("shows expressions as their values, and code and LaTeX as written", () => {
    const text =
      "<Card>\nSum {1 + 2}, ${2 * 90}, `{a}`, $\\frac{1}{2}$, x^{2}, \\{kept\\} {/* gone */}!\n</Card>";
    expect(outline(text)).toEqual([
      { Card: ["Sum 3, $180, `{a}`, $\\frac{1}{2}$, x^{2}, {kept}!"] },
    ]);
  });

  it("shows a brace that holds no expression as written", () => {
    expect(outline("<Card>\nThe set {a, b} and {later}.\n</Card>")).toEqual([
      { Card: ["The set {a, b} and {later}."] },
    ]);
  });

  it("keeps the text of a badge in a table cell", () => {
    expect(outline('<Card>\n| A | <Badge tone="success">ok</Badge> |\n| - | - |\n</Card>')).toEqual(
      [{ Card: ["| A | ok |\n| - | - |"] }],
    );
  });
});

describe("a tag the author got wrong", () => {
  it("ends a step where the next one starts", () => {
    expect(outline('<Steps>\n<Step title="A">one\n<Step title="B">two\n</Steps>\nEnd.')).toEqual([
      { Steps: [{ Step: ["one"] }, { Step: ["two"] }] },
      "End.",
    ]);
  });

  it("ends an empty component at its tag, with or without a slash", () => {
    expect(outline("<Stat value={1}>\n<Stat value={2}></Stat>\nNext.")).toEqual([
      "Stat",
      "Stat",
      "Next.",
    ]);
    expect(check('<Stat label="A" value={2}></Stat>').problems).toEqual([]);
  });

  it("closes what is open inside when the outer one closes", () => {
    const text = "<Card>\n<Row>\nx\n</Card>\nAfter.";
    expect(outline(text)).toEqual([{ Card: [{ Row: ["x"] }] }, "After."]);
    expect(check(text).problems.map((each) => each.code)).toEqual(["unclosed"]);
  });

  it("loses one attribute to a missing quote, not the rest of the reply", () => {
    const text = '<Card title="Budget>\n  Rent is due.\n\n  Food too.\n</Card>\nAfter.';
    expect(outline(text).at(-1)).toBe("After.");
    expect(JSON.stringify(outline(text))).toContain("Food too.");
    expect(check(text).problems.map((each) => each.code)).toEqual(["bad-tag"]);
  });

  it("keeps a list whose closing brace is missing", () => {
    const { props } = first(
      '<Chart x={["a", "b"]} series={[{name: "n", values: [1, 2]}] />\n\nAfter.',
    );
    expect(props["series"]).toEqual([{ name: "n", values: [1, 2] }]);
  });

  it("names an attribute the component does not have, with the ones it has", () => {
    const [problem] = check('<Stat label="A" value={1} colour="red" />').problems;
    expect(problem).toMatchObject({ code: "unknown-attribute", severity: "warning" });
    expect(problem!.message).toMatch(/no `colour`.*label, value/);
  });
});

describe("a block still arriving", () => {
  it("holds back what may become a tag", () => {
    expect(outline("Hi.\n<Sli", false)).toEqual(["Hi."]);
    expect(outline("Hi.\n<Slippery", false)).toEqual(["Hi.\n<Slippery"]);
  });

  it("shows the block before its tag is complete, without the unfinished attribute", () => {
    const { element, props } = first('<Card title="Hotel" subtitle="Two peo', false);
    expect(element.tagDone).toBe(false);
    expect(props).toMatchObject({ title: "Hotel" });
    expect(props).not.toHaveProperty("subtitle");
  });

  it("grows a chart by its finished entries only", () => {
    const start = '<Chart x={["Q1", "Q2", "Q3"]} series={[{name: "Sales", values: [12, 15, 1';
    expect(first(start, false).props["series"]).toEqual([{ name: "Sales", values: [12, 15] }]);
    expect(first(`${start}8, 4`, false).props["series"]).toEqual([
      { name: "Sales", values: [12, 15, 18] },
    ]);
  });

  it("reports nothing missing until the tag is complete", () => {
    const missing = (text: string) => {
      const doc = parseFloe(text, { done: false });
      return resolve(doc.nodes[0] as FloeElement, scopeOf(doc)).problems.map((p) => p.attribute);
    };
    expect(missing('<Stat label="A" ')).toEqual([]);
    expect(missing('<Stat label="A" />')).toEqual(["value"]);
  });
});

describe("a caller that holds the whole message", () => {
  it("continues where the last text ended, keeping finished nodes", () => {
    const parser = createFloeParser();
    const before = parser.update("<Card>\nx\n</Card>\nAnd");
    const after = parser.update("<Card>\nx\n</Card>\nAnd more", true);
    expect(after.nodes[0]).toBe(before.nodes[0]);
    expect(after).toEqual(parseFloe("<Card>\nx\n</Card>\nAnd more"));
  });

  it("starts over when the message was rewritten", () => {
    const parser = createFloeParser();
    parser.update("<Card>\nx\n</Card>", true);
    expect(parser.update("Something else", true)).toEqual(parseFloe("Something else"));
  });
});
