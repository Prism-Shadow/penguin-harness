// @vitest-environment jsdom
/**
 * A block that is one fence reaches the parser with its code cut short (`cutFence` in the kit's
 * markdown.tsx). With the chat's grammar as with the kit's own:
 *
 * - Given a reply that is a fence, at every length while it is written and once it is closed,
 * - When it is drawn,
 * - Then the grammar's plugins get the tree that the parser makes of the whole source, positions
 *   included, which the arriving words are placed by.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { expect, it } from "vitest";
import { Markdown } from "@prismshadow/penguin-kit";
import { REMARK_PLUGINS } from "../src/lib/markdown/markdown-plugins";
import { documentGrammar } from "../src/lib/document-grammar";

const CODE =
  'const a = "**not bold**"; // ~~old~~ [1]\n\n\tcost $5 and $6, \\[ x \\]\n``` no close\n| a | b |\n';
const FENCES = {
  "a title": '```ts title="a.ts" {1,3}\n' + CODE + "```\n",
  tildes: "~~~~js\n" + CODE + "~~~\n~~~~\n",
  "no language": "```\n" + CODE + "```",
  "in a list": "- one\n\n  ```ts\n  const b\n  ```\n- two\n",
};

type Seen = { tree: unknown; source: string }[];

for (const [name, source] of Object.entries(FENCES)) {
  it(`gives the grammar the parser's own tree at every length: ${name}`, () => {
    for (let end = 3; end <= source.length; end++) {
      let seen: Seen = [];
      const look = () => (tree: unknown, file: { value: unknown }) => {
        seen.push(JSON.parse(JSON.stringify({ tree, source: String(file.value) })));
      };
      renderToStaticMarkup(
        React.createElement(
          Markdown,
          { pipeline: documentGrammar, streaming: end < source.length, remarkPlugins: [look] },
          source.slice(0, end),
        ),
      );
      const got = seen;
      expect(got.length, `drawn at ${end}`).toBeGreaterThan(0);
      seen = [];
      for (const block of got) {
        ReactMarkdown({ remarkPlugins: [...REMARK_PLUGINS, look], children: block.source });
      }
      expect(got, JSON.stringify(source.slice(0, end).slice(-12))).toEqual(seen);
    }
  });
}
