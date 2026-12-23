/** The records themselves: each is whole, each example is what the scan says it is. */
import { describe, expect, it } from "vitest";
import { describeRules, RULES, scan, SURFACES } from "../src/index.js";

describe.each(RULES.map((rule) => [rule.id, rule] as const))("%s", (id, rule) => {
  it("finds its bad example", () => {
    const { surface, ...file } = rule.bad;
    expect(scan([file], { surface }).findings.map((f) => f.rule)).toContain(id);
  });

  it("finds nothing in its good example, and neither does any other rule", () => {
    const { surface, ...file } = rule.good;
    expect(scan([file], { surface }).findings).toEqual([]);
  });

  it("gives every drawing to copy a size and a colour: without them it fills the page or is not there", () => {
    const written = [...Object.values(rule.instead), rule.good.text].join("\n");
    for (const [tag] of written.matchAll(/<svg\b[^>]*>/g)) {
      expect(tag).toMatch(/ width="1em" height="1em"/);
      expect(tag).toMatch(/ stroke="currentColor"/);
    }
  });

  it("says what to write instead on each of its surfaces, with something to copy", () => {
    expect(Object.keys(rule.instead).sort()).toEqual([...rule.surfaces].sort());
    for (const text of Object.values(rule.instead)) expect(text).toMatch(/`[^`]+`|^no /);
  });
});

it("names each rule once, and gives no two the same place in a message", () => {
  expect(new Set(RULES.map((rule) => rule.id)).size).toBe(RULES.length);
  expect(new Set(RULES.map((rule) => rule.weight)).size).toBe(RULES.length);
});

it("writes the rules of a surface from the records, a line each", () => {
  for (const surface of SURFACES) {
    const lines = describeRules(surface).split("\n");
    expect(lines).toHaveLength(RULES.filter((rule) => rule.surfaces.includes(surface)).length);
    expect(lines.join("\n")).not.toContain("undefined");
  }
});
