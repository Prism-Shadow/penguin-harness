import { describe, expect, it } from "vitest";
import { says } from "../scripts/answer-rule";
import cases from "./fixtures/answer-rule-cases.json";

describe("an output gives an expected value", () => {
  it.each(cases)("$name: $counts", ({ output, what, value, counts }) => {
    expect(says(output, value, what)).toBe(counts);
  });
});
