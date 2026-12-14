/**
 * A running download's speed as its row reads it (lib/downloads/download-words.ts).
 *
 * - Given a speed of ten or more of its unit, it reads whole: the tenth of a jittery reading
 *   says nothing, and the line keeps its room beside the amount in a narrow column.
 * - Given less than ten, it keeps one decimal, and a whole figure drops the ".0".
 * - Given a speed that rounds to a thousand of its unit, it reads in the next unit.
 */
import { describe, expect, it } from "vitest";
import { speedFigure } from "../src/lib/downloads/download-words";

const KB = 1024;
const MB = KB * 1024;

describe("a download's speed", () => {
  it("reads whole from ten of its unit up", () => {
    expect(speedFigure(491.7 * KB)).toBe("492KB");
    expect(speedFigure(45.27 * KB)).toBe("45KB");
    expect(speedFigure(123.4 * MB)).toBe("123MB");
  });

  it("keeps one decimal below ten, and drops a trailing .0", () => {
    expect(speedFigure(1.23 * MB)).toBe("1.2MB");
    expect(speedFigure(2 * MB)).toBe("2MB");
    expect(speedFigure(700)).toBe("700B");
  });

  it("reads in the next unit once it rounds to a thousand of its own", () => {
    expect(speedFigure(999.7 * KB)).toBe("1MB");
    expect(speedFigure(1000)).toBe("1KB");
  });
});
