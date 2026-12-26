/**
 * Given the package's sources, the list of components in the penguin-plugin Skill says what they say.
 * Given an Agent that reads a file whole, the list is short enough for that.
 * Given the charts, none takes a click handler, which the list's introduction promises.
 */
import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
// @ts-expect-error -- a plain .mjs script, without declarations
import { TARGET, pageComponents } from "../scripts/gen-page-components.mjs";

let list: string;
beforeAll(() => {
  list = pageComponents();
  // The type checker reads the whole package: seconds, and many more on a busy machine.
}, 120_000);

it("the list in the Skill is up to date", () => {
  expect(
    readFileSync(TARGET, "utf8").replaceAll("\r\n", "\n") === list,
    "Run: node packages/ui/scripts/gen-page-components.mjs",
  ).toBe(true);
});

it("the list is short enough to be read whole", () => {
  expect(Buffer.byteLength(list)).toBeLessThan(30_000);
});

it("no chart takes a click handler", () => {
  const charts = [...list.matchAll(/^- \*\*\w+Chart\*\* .*$/gm)].map(([line]) => line);
  expect(charts).toHaveLength(4);
  for (const line of charts) expect(line).not.toMatch(/\bon[A-Z]\w*\??:|…attributes/);
});
