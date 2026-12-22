/** What a repository has agreed to live with only ever shrinks, and each agreement is about one place. */
import { expect, it } from "vitest";
import { baselineOf, compare, lowered } from "../src/baseline.js";
import { scan } from "../src/index.js";

const RED = ".a { color: #c00 }\n";
const PINK = ".a { color: #c0a }\n";
const REASON = "the brand's own red";
const ALLOWED = `/* ui-allow fixed-color: ${REASON} */\n.b { color: #c00 }\n`;
const now = (text: string) =>
  baselineOf([scan([{ path: "a.css", text }], { surface: "app-plain" })]);
const lines = (places: readonly { line: string }[]) => places.map((p) => p.line);

it("holds the line of each problem, and of each exception under the reason it gives", () => {
  expect(now(RED + RED + ALLOWED)).toEqual({
    findings: { "a.css fixed-color": [".a { color: #c00 }", ".a { color: #c00 }"] },
    allowed: { "a.css fixed-color": { [REASON]: [".b { color: #c00 }"] } },
  });
});

it("lets what is agreed to through and stops one more", () => {
  expect(compare(now(RED), now(RED)).over).toEqual([]);
  expect(compare(now(RED), now(RED + RED)).over).toEqual([
    { path: "a.css", rule: "fixed-color", reason: "", line: ".a { color: #c00 }" },
  ]);
  expect(compare(now(ALLOWED), now(ALLOWED + ALLOWED)).unlisted).toHaveLength(1);
});

it("does not let a new fault take the place of one that is gone", () => {
  expect(lines(compare(now(RED), now(PINK)).over)).toEqual([".a { color: #c0a }"]);
  // Under one comment: a table of 34 colours with one swapped still counts 34.
  const table = (second: string) =>
    `/* ui-allow fixed-color: ${REASON} */\n.b {\n  color: #c00;\n  border-color: ${second};\n}\n`;
  const swapped = compare(now(table("#a00")), now(table("#0a0")));
  expect(lines(swapped.unlisted)).toEqual(["border-color: #0a0;"]);
  expect(lines(swapped.stale)).toEqual(["border-color: #a00;"]);
  // In the same file: one comment and its place gone, another written elsewhere.
  const elsewhere = ALLOWED.replace(".b", ".c");
  expect(lines(compare(now(ALLOWED), now(elsewhere)).unlisted)).toEqual([".c { color: #c00 }"]);
  // The same line for another reason is another agreement.
  const other = ALLOWED.replace(REASON, "matches the poster behind it");
  expect(compare(now(ALLOWED), now(other)).unlisted).toHaveLength(1);
});

it("knows a place by its text: lines added above it, or a new indent, change nothing", () => {
  const above = ".z {\n  margin: 0;\n}\n".repeat(40);
  for (const text of [
    above + RED + ALLOWED,
    RED + above + ALLOWED,
    RED + above + ALLOWED.replace(".b {", "  .b  {"),
  ]) {
    const { over, unlisted, stale } = compare(now(RED + ALLOWED), now(text));
    expect([over, unlisted, stale]).toEqual([[], [], []]);
  }
});

it("names an exception nobody has agreed to", () => {
  expect(compare(now(""), now(ALLOWED)).unlisted).toEqual([
    { path: "a.css", rule: "fixed-color", reason: REASON, line: ".b { color: #c00 }" },
  ]);
});

it("asks for an entry that is no longer found to go", () => {
  expect(compare(now(RED + RED), now(RED)).stale).toHaveLength(1);
  expect(compare(now(ALLOWED), now("")).stale).toHaveLength(1);
});

it("comes down to what is found and never takes a new place in", () => {
  expect(lowered(now(RED + RED), now(RED))).toEqual(now(RED));
  expect(lowered(now(RED), now(RED + RED + ALLOWED))).toEqual(now(RED));
  expect(lowered(now(RED), now(PINK))).toEqual({ findings: {}, allowed: {} });
  expect(lowered(now(RED + ALLOWED), now(""))).toEqual({ findings: {}, allowed: {} });
});
