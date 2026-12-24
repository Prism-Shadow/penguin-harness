/** A whole reply checked: what its blocks are, and every problem with how to fix it. */
import { evaluate } from "./evaluate.js";
import { parseFloe } from "./parser.js";
import { resolveProps } from "./props.js";
import { createScope } from "./scope.js";
import type { FloeIssue, FloeName, FloeNode } from "./types.js";

export interface FloeReport {
  /** No block has an error. */
  ok: boolean;
  /** The blocks on the page, in order: the outermost elements, `State` left out. */
  blocks: { name: FloeName; line: number; ok: boolean }[];
  issues: FloeIssue[];
}

export function checkFloe(text: string): FloeReport {
  const doc = parseFloe(text);
  const scope = createScope(doc);
  // What the parser found outside any element: a stray closing tag, an unknown component.
  const loose = doc.issues.filter((issue) => !isElementIssue(issue, doc.nodes));
  const issues: FloeIssue[] = [...loose];
  const blocks: FloeReport["blocks"] = [];
  const visit = (node: FloeNode): FloeIssue[] => {
    if (node.kind === "markdown") {
      return node.parts.flatMap((part): FloeIssue[] => {
        if (typeof part === "string") return [];
        const { problem } = evaluate(part, scope);
        return problem === undefined ? [] : [{ level: "error", line: node.line, ...problem }];
      });
    }
    // A hidden block is checked like any other: the reader may bring it up.
    const { show: _, ...attrs } = node.attrs;
    const own = resolveProps({ ...node, attrs }, scope).issues;
    return [...node.issues, ...own, ...node.children.flatMap(visit)];
  };
  for (const node of doc.nodes) {
    const found = visit(node);
    issues.push(...found);
    if (node.kind === "element" && node.name !== "State") {
      const ok = found.every((issue) => issue.level !== "error");
      blocks.push({ name: node.name, line: node.line, ok });
    }
  }
  issues.sort((a, b) => a.line - b.line);
  return { ok: issues.every((issue) => issue.level !== "error"), blocks, issues };
}

function isElementIssue(issue: FloeIssue, nodes: readonly FloeNode[]): boolean {
  return nodes.some(
    (node) =>
      node.kind === "element" &&
      (node.issues.includes(issue) || isElementIssue(issue, node.children)),
  );
}

/** The report as lines a person or a model can act on. */
export function formatIssues(issues: readonly FloeIssue[]): string {
  return issues.map(({ line, level, message }) => `line ${line}, ${level}: ${message}`).join("\n");
}
