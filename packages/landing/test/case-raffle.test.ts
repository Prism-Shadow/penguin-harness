/**
 * Who wins in the raffle of the use cases.
 *
 * - Given earlier winners, a draw picks as many others as are asked for, each once.
 * - Given fewer guests left than prizes, everybody left wins and nobody twice.
 * - Given a pasted guest list, its names are read, each once and without blank lines.
 */
import { describe, expect, it } from "vitest";
import { namesIn, pick } from "../src/cases/raffle/draw";

const people = Array.from({ length: 30 }, (_, i) => `Guest ${i + 1}`);

describe("the raffle", () => {
  it("never draws a guest twice", () => {
    const won = [["Guest 1"], ["Guest 2", "Guest 3"], []];
    for (let n = 0; n < 200; n++) {
      const drawn = pick(people, won, 5);
      expect(new Set([...won.flat(), ...drawn]).size).toBe(8);
      expect(people).toEqual(expect.arrayContaining(drawn));
    }
  });

  it("stops when nobody is left", () => {
    expect(pick(["A", "B", "C"], [["A"], [], []], 5).sort()).toEqual(["B", "C"]);
  });

  it("reads a guest list", () => {
    expect(namesIn("  Ada \n\nBen\r\nAda\n")).toEqual(["Ada", "Ben"]);
  });
});
