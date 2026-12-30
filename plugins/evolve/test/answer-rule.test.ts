/**
 * When a printed output gives the value a test expects. The examples are shared with the checker
 * that looks at a run from outside, which has the rule in code of its own.
 */
import { describe, expect, it } from "vitest";
import examples from "./answer-rule-cases.json" with { type: "json" };
import { says } from "../hooks/answers.mjs";

describe("an expected value in what a program prints", () => {
  it.each(examples.map((e) => [e.name, e] as const))("%s", (_, { output, what, value, counts }) => {
    expect(says(output.slice(0, 4000), value, what)).toBe(counts);
  });
});
