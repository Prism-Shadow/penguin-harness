import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createFloeParser,
  createScope,
  markdownOf,
  parseFloe,
  resolveProps,
  toFallback,
  type FloeDoc,
  type FloeElement,
  type FloeNode,
} from "../src/index.js";

const DIR = path.join(import.meta.dirname, "replies");
const REPLIES = readdirSync(DIR).map((file) => ({
  file,
  text: readFileSync(path.join(DIR, file), "utf8"),
}));

const walk = (nodes: readonly FloeNode[]): FloeNode[] =>
  nodes.flatMap((node) => [node, ...(node.kind === "element" ? walk(node.children) : [])]);

/** The tree as nested names and texts. */
const shape = (nodes: readonly FloeNode[]): unknown[] =>
  nodes.map((node) =>
    node.kind === "markdown"
      ? node.parts.map((part) => (typeof part === "string" ? part : "{}")).join("")
      : node.children.length === 0
        ? node.name
        : [node.name, ...shape(node.children)],
  );

const first = (text: string): FloeElement => {
  const node = walk(parseFloe(text).nodes).find((each) => each.kind === "element");
  if (node?.kind !== "element") throw new Error("no element");
  return node;
};

const textOf = (doc: FloeDoc): string =>
  walk(doc.nodes)
    .filter((node) => node.kind === "markdown")
    .map((node) => markdownOf(node, createScope(doc)))
    .join("|");

describe("every prefix of a reply", () => {
  it.each(REPLIES)(
    "$file: gives a tree that resolves, and reads as the whole does at the end",
    ({ text }) => {
      const parser = createFloeParser();
      for (let end = 0; end <= text.length; end++) {
        const doc = parser.update(text.slice(0, end));
        const scope = createScope(doc);
        for (const node of walk(doc.nodes)) {
          if (node.kind === "markdown") markdownOf(node, scope);
          else resolveProps(node, scope);
        }
      }
      expect(parser.finish()).toEqual(parseFloe(text));
    },
  );

  it.each(REPLIES)(
    "$file: a node keeps its place and its kind once it has appeared",
    ({ text }) => {
      const parser = createFloeParser();
      const seen = new Map<string, string>();
      for (let end = 0; end <= text.length; end++) {
        const doc = parser.update(text.slice(0, end));
        const now = walk(doc.nodes);
        expect(new Set(now.map(({ id }) => id)).size).toBe(now.length);
        // A tag that never got its `/>` may give up text it seemed to hold; nothing else moves.
        if (text.includes("Missing quote")) continue;
        for (const node of now) {
          const kind = node.kind === "markdown" ? "markdown" : node.name;
          expect(seen.get(node.id) ?? kind).toBe(kind);
          seen.set(node.id, kind);
        }
        for (const id of seen.keys()) expect(now.some((node) => node.id === id)).toBe(true);
      }
    },
  );

  it.each(REPLIES)(
    "$file: a closed block is the same object for the rest of the stream",
    ({ text }) => {
      const parser = createFloeParser();
      const closed = new Map<string, FloeNode>();
      for (let end = 0; end <= text.length; end++) {
        for (const node of walk(parser.update(text.slice(0, end)).nodes)) {
          if (closed.has(node.id)) expect(node).toBe(closed.get(node.id));
          else if (!node.open) closed.set(node.id, node);
        }
      }
    },
  );

  it.each(REPLIES)("$file: the pieces it arrives in make no difference", ({ text }) => {
    const whole = parseFloe(text);
    for (const size of [1, 2, 3, 7, 40, 333]) {
      const parser = createFloeParser();
      for (let end = size; end < text.length + size; end += size) parser.update(text.slice(0, end));
      expect(parser.finish()).toEqual(whole);
    }
  });

  it("never shows half a tag, half an attribute or half an expression", () => {
    const text = 'Hi\n\n<Card title="Budget {x}">\n  Total: {nights * 180}\n</Card>\nBye';
    const parser = createFloeParser();
    for (let end = 0; end <= text.length; end++) {
      const doc = parser.update(text.slice(0, end));
      expect(textOf(doc)).not.toMatch(/[<{]/);
      const card = doc.nodes[1];
      if (card?.kind === "element" && card.attrs.title !== undefined) {
        expect(card.attrs.title).toEqual({ op: "value", value: "Budget {x}" });
      }
    }
  });

  it("gives the finished items of a list that is still being written", () => {
    const text = '<Chart x={["Jan", "Feb"]} series={[{name: "Sales", values: [120, 15';
    const chart = parseFloe(text, { done: false }).nodes[0] as FloeElement<"Chart">;
    expect(chart.tagDone).toBe(false);
    const { props } = resolveProps(chart, createScope({ state: [] }));
    expect(props).toMatchObject({
      x: ["Jan", "Feb"],
      series: [{ name: "Sales", values: [120, null] }],
    });
  });
});

describe("reading a reply", () => {
  it("opens a block at the start of a line and leaves everything else to Markdown", () => {
    const doc = parseFloe("Use <Card> in text.\n\n<Card>\nInside\n</Card>\n\nAfter");
    expect(shape(doc.nodes)).toEqual(["Use <Card> in text.", ["Card", "Inside"], "After"]);
  });

  it("keeps code as code, inside a block and outside", () => {
    const doc = parseFloe(
      "```jsx\n<Card>\n```\n<Card>\n  `<Stat>` is {1 + 1}\n\n  ```js\n  const a = {b};\n  ```\n</Card>",
    );
    expect(shape(doc.nodes)).toEqual([
      "```jsx\n<Card>\n```",
      ["Card", "`<Stat>` is {}\n\n```js\nconst a = {b};\n```"],
    ]);
  });

  it("takes a block's indentation off its text, so a list stays a list", () => {
    const doc = parseFloe("<Card>\n      - one\n        - two\n</Card>");
    expect(shape(doc.nodes)).toEqual([["Card", "- one\n  - two"]]);
  });

  it("reads LaTeX braces as LaTeX", () => {
    const doc = parseFloe("<Card>$x_{1} = \\frac{a}{b}$</Card>");
    expect(textOf(doc)).toBe("$x_{1} = \\frac{a}{b}$");
  });

  it("puts blocks on one line side by side in the tree", () => {
    const doc = parseFloe('<Row><Badge>New</Badge> <Stat label="a" value={1}/></Row>');
    expect(shape(doc.nodes)).toEqual([["Row", ["Badge", "New"], "Stat"]]);
  });

  it("shows a block under a condition written the JSX way", () => {
    const doc = parseFloe(
      "<Card>\n{n > 3 && (\n <Callout>Many</Callout>\n)}\n{n > 3 ? <Badge>a</Badge> : <Badge>b</Badge>}\nEnd</Card>\n<State n={5} />",
    );
    const scope = createScope(doc);
    const hidden = walk(doc.nodes)
      .filter((node) => node.kind === "element")
      .map((node) => [node.name, resolveProps(node, scope).hidden]);
    expect(hidden).toEqual([
      ["Card", false],
      ["Callout", false],
      ["Badge", false],
      ["Badge", true],
      ["State", false],
    ]);
    expect(textOf(doc)).toBe("Many|a|b|End");
  });
});

describe("a mistake costs only its own place", () => {
  it("ends a text without a closing quote at its line", () => {
    const doc = parseFloe('<Card title="Budget>\n\nBody\n</Card>\nAfter');
    expect(shape(doc.nodes)).toEqual([["Card", "Body"], "After"]);
    expect(doc.issues.map(({ code }) => code)).toContain("quote_not_closed");
  });

  it("repairs a bracket that was not closed and says so", () => {
    const doc = parseFloe('<Chart x={["a", "b"} series={[{name: "s", values: [1, 2]}]} />\nAfter');
    const chart = doc.nodes[0] as FloeElement<"Chart">;
    expect(resolveProps(chart, createScope(doc)).props).toMatchObject({ x: ["a", "b"] });
    expect(doc.issues).toMatchObject([{ code: "brace_not_closed", level: "warning" }]);
    expect(shape(doc.nodes)).toEqual(["Chart", "After"]);
  });

  it("does not let a missing brace swallow the rest of the reply", () => {
    const doc = parseFloe('<Stat label="Rent" value={1200 format="usd" />\n\nThe rest is here.');
    expect(shape(doc.nodes)).toEqual(["Stat", "The rest is here."]);
  });

  it("closes what was left open at its parent's end, and names it", () => {
    const doc = parseFloe("<Card>\n<Steps>\n<Step>One\n</Steps>\n</Card>\nAfter");
    expect(shape(doc.nodes)).toEqual([["Card", ["Steps", ["Step", "One"]]], "After"]);
    expect(doc.issues).toMatchObject([{ code: "not_closed", component: "Step", line: 3 }]);
  });

  it("closes a tag that holds nothing although its slash is missing", () => {
    const doc = parseFloe(
      '<Row>\n<Stat label="a" value={1}>\n<Stat label="b" value={2}>\n</Row>\nAfter',
    );
    expect(shape(doc.nodes)).toEqual([["Row", "Stat", "Stat"], "After"]);
    const loose = parseFloe('<Stat label="a" value={1}>\n\nA paragraph.');
    expect(shape(loose.nodes)).toEqual(["Stat", "A paragraph."]);
  });

  it("leaves an unknown component as text and names the closest one", () => {
    const doc = parseFloe("<Cards title='x'>\nText");
    expect(shape(doc.nodes)).toEqual(["<Cards title='x'>\nText"]);
    expect(doc.issues[0]!.message).toContain("use <Card>");
  });

  it("leaves out a loop over components and says how to write it", () => {
    const doc = parseFloe(
      "<Card>\n{items.map((i) => <Stat label={i} value={1} />)}\nText\n</Card>",
    );
    expect(shape(doc.nodes)).toEqual([["Card", "Text"]]);
    expect(doc.issues).toMatchObject([{ code: "jsx_in_braces" }]);
  });

  it("reads a reply that no language was meant for", () => {
    const junk = [
      "<",
      "</",
      "<Card",
      "<Card title",
      "<Card title=",
      "<Card title={",
      "{",
      "</Card>",
      "`",
      "<Card><Card>",
      "<Card>{",
    ];
    for (const text of junk) {
      expect(() => toFallback(`${text}\n${text}`)).not.toThrow();
      expect(parseFloe(text).done).toBe(true);
    }
  });
});

describe("long replies", () => {
  it("costs about as much per character at the end as at the start", () => {
    const block = REPLIES.find(({ file }) => file === "savings.md")!.text;
    const time = (copies: number): number => {
      const text = block.repeat(copies);
      const parser = createFloeParser();
      const from = performance.now();
      for (let end = 0; end <= text.length; end += 8) parser.update(text.slice(0, end));
      return (performance.now() - from) / text.length;
    };
    const best = (copies: number): number => Math.min(time(copies), time(copies), time(copies));
    // 16 times the text; quadratic work would be 16 times the cost per character.
    expect(best(64) / best(4)).toBeLessThan(10);
  });
});
