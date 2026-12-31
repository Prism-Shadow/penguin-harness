/**
 * A ```mermaid fence in Markdown is a diagram: a placeholder while the text streams, drawn once it
 * has settled, and its source with the reason when it carries what a diagram may not. The drawing
 * itself runs in the browser.
 */
import { createElement } from "react";
import { expect, it } from "vitest";
import { mermaidRefusal } from "../src/components/content/mermaid/mermaid-source";
import { Md } from "../src/components/content/prose/prose";
import { renderStatic } from "../src/testing";

const draw = (source: string, streaming = false) =>
  renderStatic(createElement(Md, { text: `So:\n\n\`\`\`mermaid\n${source}\n\`\`\`\n`, streaming }));

it("draws a diagram in place of its code, and neither before the text has settled", () => {
  const settled = draw("flowchart LR\n  A --> B");
  expect(settled).toContain("Diagram");
  expect(settled).not.toContain("code-block");
  const arriving = draw("flowchart LR\n  A --", true);
  expect(arriving).toContain("Composing…");
  expect(arriving).not.toContain("code-block");
});

it("shows the source and the reason of a diagram it does not draw", () => {
  const html = draw('flowchart LR\n  A --> B\n  click A "https://example.com"');
  expect(html).toContain("a click binding");
  expect(html).toContain("code-block");
  expect(html).toContain("click A");
});

it("refuses configuration, links and scripts, and nothing else", () => {
  for (const source of [
    '%%{init: {"themeCSS": "*{}"}}%%\nflowchart LR\n  A --> B',
    "---\nconfig:\n  themeCSS: x\n---\nflowchart LR",
    "---\n{config: {themeCSS: x}}\n---\nflowchart LR",
    'flowchart LR\n  link A "https://example.com"',
    "sequenceDiagram\n  A->>B: javascript:alert(1)",
    "flowchart LR\n  A[<script>]",
  ]) {
    expect(mermaidRefusal(source), source).toBeDefined();
  }
  for (const source of [
    "---\ntitle: Flow\n---\nflowchart LR\n  A --> B",
    "%% a comment\nsequenceDiagram\n  A->>B: click here",
  ]) {
    expect(mermaidRefusal(source), source).toBeUndefined();
  }
});
