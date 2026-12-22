/** The whole-reply check: every problem of every block, for tests, scripts and measurements. */
import { evaluate } from "./evaluate.js";
import { parseFloe } from "./parser.js";
import { resolve } from "./resolve.js";
import { scopeOf } from "./scope.js";
import type { FloeNode, FloeProblem, FloeReport, FloeScope } from "./types.js";

function problemsOf(node: FloeNode, scope: FloeScope, line: number): FloeProblem[] {
  if (node.type === "text") {
    return node.parts.flatMap((part): FloeProblem[] => {
      if (typeof part === "string") return [];
      const { problem } = evaluate(part.expr, scope);
      return problem === undefined
        ? []
        : [
            {
              ...problem,
              message: `{${part.source}}: ${problem.message}`,
              severity: "error",
              line,
            },
          ];
    });
  }
  return [
    ...resolve(node, scope).problems,
    ...node.children.flatMap((child) => problemsOf(child, scope, node.line)),
  ];
}

export function check(text: string): FloeReport {
  const doc = parseFloe(text);
  const scope = scopeOf(doc);
  const blocks = doc.nodes.filter((node) => node.type === "element");
  const perBlock = blocks.map((block) => problemsOf(block, scope, block.line));
  const problems = [...doc.problems, ...perBlock.flat()].sort((a, b) => a.line - b.line);
  const isError = (problem: FloeProblem) => problem.severity === "error";
  return {
    ok: !problems.some(isError),
    blocks: blocks.length,
    validBlocks: perBlock.filter((found) => !found.some(isError)).length,
    problems,
  };
}
