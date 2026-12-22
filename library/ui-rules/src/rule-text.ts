/** The rules in words, written from the records the scan runs on. */
import { rulesTold } from "./rules/index.js";
import type { Rule, Surface } from "./types.js";

/** One rule for one surface: a line of what and why, and the line to write. */
export function describeRule(rule: Rule, surface: Surface): string {
  const advice = rule.level === "advice" ? " (advice)" : "";
  return `- **${rule.id}**${advice}: ${rule.says}. ${rule.why} Write ${rule.instead[surface]}.`;
}

/** Every rule of a surface an Agent hears of, as a Markdown list, worst first. */
export function describeRules(surface: Surface): string {
  return rulesTold(surface)
    .map((rule) => describeRule(rule, surface))
    .join("\n");
}
