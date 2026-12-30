/**
 * Given a stream that is no terminal while stdout is one, when a question looks for a place, then it
 * never takes stdout: under `--json` that holds the object alone.
 */
import { afterEach, expect, it } from "vitest";
import { terminalOutput } from "../src/console-input.js";

const { isTTY } = process.stdout;
afterEach(() => {
  process.stdout.isTTY = isTTY;
});

it("asks nowhere on a stdout that was not wanted", () => {
  process.stdout.isTTY = true;
  const place = terminalOutput({ isTTY: false } as NodeJS.WriteStream);
  place?.release();
  expect(place?.stream).not.toBe(process.stdout);
});
