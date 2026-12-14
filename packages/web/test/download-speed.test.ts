/**
 * A running download's speed as its row reads it (lib/downloads/download-words.ts).
 *
 * - Given a speed of a hundred or more of its unit, it reads whole: the tenth of a jittery
 *   reading says nothing, and the line keeps its room beside the amount in a narrow column.
 * - Given less than a hundred, it keeps one decimal, and a whole figure drops the ".0".
 * - Given a speed that rounds to the end of its unit, it reads in the next unit.
 */
import { describe, expect, it } from "vitest";
import { speedFigure } from "../src/lib/downloads/download-words";

const KB = 1024;
const MB = KB * 1024;

describe("a download's speed", () => {
  it("reads whole from a hundred of its unit up", () => {
    expect(speedFigure(491.7 * KB)).toBe("492KB");
    expect(speedFigure(123.4 * MB)).toBe("123MB");
  });

  it("keeps one decimal below a hundred, and drops a trailing .0", () => {
    expect(speedFigure(1.23 * MB)).toBe("1.2MB");
    expect(speedFigure(45.27 * KB)).toBe("45.3KB");
    expect(speedFigure(2 * MB)).toBe("2MB");
    expect(speedFigure(700)).toBe("700B");
  });

  it("reads in the next unit once it rounds to the end of its own", () => {
    expect(speedFigure(1023.7 * KB)).toBe("1MB");
  });
});
