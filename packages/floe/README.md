# @prismshadow/floe

Floe is how a PenguinHarness reply carries native UI: tags in ordinary Markdown for figures, charts, steps, timelines, choices, forms and small calculators. This package is the language: the parser, the expression evaluator, each component's checked props, the text form for a surface that cannot draw, and the texts an answer puts in the message box together with their inverse. It has no runtime dependencies and draws nothing. Runs in Node 24 and in current browsers.

Nothing in a reply is executed. Expressions are parsed and evaluated by this package, over plain data, with a fixed set of functions and a step limit.

## Read a reply

```ts
import { createFloeParser, createScope, resolveProps, toFallback } from "@prismshadow/floe";

const reply = [
  "Three nights fit your budget.",
  "",
  "<State nights={3} />",
  '<Stat label="Total" value={nights * 180} format="usd" />',
].join("\n");

const parser = createFloeParser();
parser.update(reply.slice(0, 40)); // any prefix has a tree
parser.update(reply);
const doc = parser.finish(); // closed nodes stay the same objects while the text grows

const total = doc.nodes.at(-1);
if (total?.kind === "element") {
  resolveProps(total, createScope(doc)).props; // { label: "Total", value: 540, format: "usd" }
  resolveProps(total, createScope(doc, { nights: 4 })).props; // value: 720
}

toFallback(reply); // the same reply as readable text
```

`FallbackStream` gives the text form of a reply that is still arriving, for a terminal: text passes straight through and a block prints when it closes.

## Check a reply

```ts
import { checkFloe, formatIssues } from "@prismshadow/floe";

const { ok, issues } = checkFloe(
  '<Chart x={["Jan"]} series={[{name: "Sales", values: [3, 5]}]} />',
);
ok; // false
formatIssues(issues); // the line, the component, what is wrong and how to write it
```

An unknown tag is not a block: a line of HTML or JSX stays text. Code fences are never read.

The guide that teaches the language to a model is the `floe` Skill of [`@penguinharness/floe`](https://github.com/Prism-Shadow/penguin-harness/tree/main/plugins/floe).
