/** How run times read in tool results: a reader without a clock needs the size, not the digits. */
import { describe, expect, it } from "vitest";
import { afterRunTime, runTimeText } from "../src/environment/tools/background/index.js";
import { resultForExit } from "../src/environment/tools/command/index.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

describe("run times in tool results", () => {
  it.each([
    [400, "under 1 s"],
    [42 * SECOND, "42 s"],
    [3 * MINUTE + 5 * SECOND, "3 min 5 s"],
    [2 * MINUTE, "2 min"],
    [130 * MINUTE, "2 h 10 min"],
  ])("%i ms reads as %s", (ms, text) => {
    expect(runTimeText(ms)).toBe(text);
  });

  it("a short run is not timed, so repeated short commands give identical results", () => {
    expect(afterRunTime(200)).toBe("");
    expect(resultForExit({ code: 0, signal: null }, 200).note).toBeUndefined();
    expect(resultForExit({ code: 1, signal: null }, 200)).toEqual(
      resultForExit({ code: 1, signal: null }, 900),
    );
  });

  it("a long run names its exit and its time, also when it succeeded", () => {
    const { note } = resultForExit({ code: 0, signal: null }, 84 * SECOND);
    expect(note).toContain("exit code: 0");
    expect(note).toContain("1 min 24 s");
  });
});
