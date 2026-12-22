/** What a repository has agreed to live with only ever shrinks. */
import { expect, it } from "vitest";
import { baselineOf, compare, lowered } from "../src/baseline.js";
import { scan } from "../src/index.js";

const RED = ".a { color: #c00 }\n";
const ALLOWED = "/* ui-allow fixed-color: the brand's own red */\n.b { color: #c00 }\n";
const now = (text: string) =>
  baselineOf([scan([{ path: "a.css", text }], { surface: "app-plain" })]);

it("counts problems by file and rule, and exceptions by what each comment covers", () => {
  expect(now(RED + RED + ALLOWED)).toEqual({
    findings: { "a.css": { "fixed-color": 2 } },
    allowed: { "a.css fixed-color": [1] },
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

it("stops one more place under a comment that is agreed to", () => {
  const more = ALLOWED.replace("color: #c00", "color: #c00; border-color: #c00");
  expect(now(more).allowed).toEqual({ "a.css fixed-color": [2] });
  expect(compare(now(ALLOWED), now(more)).unlisted).toEqual(["a.css fixed-color"]);
  expect(compare(now(more), now(ALLOWED)).stale).toEqual(["a.css fixed-color"]);
  expect(lowered(now(more), now(ALLOWED))).toEqual(now(ALLOWED));
  expect(lowered(now(ALLOWED), now(more))).toEqual(now(ALLOWED));
  // One comment that covers less does not pay for another that covers more.
  expect(compare(now(more + more), now(ALLOWED + more + ALLOWED)).unlisted).toHaveLength(1);
  expect(compare(now(more + ALLOWED), now(ALLOWED + more)).unlisted).toEqual([]);
  expect(compare(now(more + ALLOWED), now(ALLOWED + more)).stale).toEqual([]);
});
