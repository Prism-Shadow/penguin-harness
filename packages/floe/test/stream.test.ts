import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FallbackStream, toFallback } from "../src/index.js";

const DIR = path.join(import.meta.dirname, "replies");

const print = (text: string, size: number): string => {
  const stream = new FallbackStream();
  let out = "";
  for (let i = 0; i < text.length; i += size) out += stream.push(text.slice(i, i + size));
  return out + stream.flush();
};

const lines = (text: string): string[] => text.split("\n").filter((line) => line.trim() !== "");

describe("a reply printed as it arrives", () => {
  it("is itself when it has no blocks, to the last space", () => {
    const text = "# A\n\n  - b <Card> `c`\n\n```js\n<Card>\n```\n\n    code\n\n<div>\n</div>\n\n";
    for (const size of [1, 3, 1000]) expect(print(text, size)).toBe(text);
  });

  it.each(readdirSync(DIR))("%s: says what the whole reply says, whatever the pieces", (file) => {
    const text = readFileSync(path.join(DIR, file), "utf8");
    const whole = print(text, text.length);
    for (const size of [1, 5, 64]) expect(print(text, size)).toBe(whole);
    if (file !== "broken.md") expect(lines(whole)).toEqual(lines(toFallback(text)));
  });

  it("prints text at once and a block when it closes", () => {
    const stream = new FallbackStream();
    expect(stream.push("Total bel")).toBe("Total bel");
    expect(stream.push("ow.\n\n<St")).toBe("ow.\n\n");
    expect(stream.push('at label="Rent" value={12')).toBe("");
    expect(stream.push("00} />\n")).toBe("- **Rent**: 1,200\n");
    expect(stream.push("Done")).toBe("Done");
  });

  it("leaves no gap where only state was declared", () => {
    expect(print("A\n\n<State n={2} />\n\nB", 1)).toBe("A\n\nB");
  });
});
