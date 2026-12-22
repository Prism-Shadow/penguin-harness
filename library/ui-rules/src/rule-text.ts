/** The rules in words, written from the records the scan runs on. */
import { rulesFor } from "./rules/index.js";
import type { Rule, Surface } from "./types.js";

/** One rule for one surface: a line of what and why, and the line to write. */
export function describeRule(rule: Rule, surface: Surface): string {
  const advice = rule.level === "advice" ? " (advice)" : "";
  return `- **${rule.id}**${advice}: ${rule.says}. ${rule.why} Write ${rule.instead[surface]}.`;
}

/** The rules of a surface as a Markdown list, worst first: all of them, or those that are given. */
export function describeRules(
  surface: Surface,
  rules: readonly Rule[] = rulesFor(surface),
): string {
  return rules.map((rule) => describeRule(rule, surface)).join("\n");
}
