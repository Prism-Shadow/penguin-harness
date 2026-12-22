/** What a repository has agreed to live with only ever shrinks. */
import { expect, it } from "vitest";
import { baselineOf, compare, lowered } from "../src/baseline.js";
import { scan } from "../src/index.js";

const RED = ".a { color: #c00 }\n";
const ALLOWED = "/* ui-allow fixed-color: the brand's own red */\n.b { color: #c00 }\n";
const now = (text: string) =>
  baselineOf([scan([{ path: "a.css", text }], { surface: "app-plain" })]);

it("counts problems by file and rule, and exceptions by comment", () => {
  expect(now(RED + RED + ALLOWED)).toEqual({
    findings: { "a.css": { "fixed-color": 2 } },
    allowed: { "a.css fixed-color": 1 },
  });
});

it("lets the agreed number through and stops one more", () => {
  expect(compare(now(RED), now(RED)).over.size).toBe(0);
  expect([...compare(now(RED), now(RED + RED)).over]).toEqual(["a.css fixed-color"]);
});

it("names an exception nobody has agreed to", () => {
  expect(compare(now(""), now(ALLOWED)).unlisted).toEqual(["a.css fixed-color"]);
});

it("asks for an entry that is too high to come down", () => {
  expect(compare(now(RED + RED), now(RED)).stale).toEqual(["a.css fixed-color"]);
});

it("comes down to what is found and never goes up", () => {
  expect(lowered(now(RED + RED), now(RED))).toEqual(now(RED));
  expect(lowered(now(RED), now(RED + RED + ALLOWED))).toEqual(now(RED));
  expect(lowered(now(RED + ALLOWED), now(""))).toEqual({ findings: {}, allowed: {} });
});
