import tailwindcss from "@tailwindcss/vite";
import { describe, expect, it, vi } from "vitest";
import {
  minifySurely,
  missingPart,
  optimizeSurely,
  untilTwoAgree,
} from "../../../scripts/tailwind-optimize.mjs";

const answers = (...list: string[]) => vi.fn(async () => list.shift()!);

describe("the minifier that loses a rule now and then", () => {
  it("is asked twice, and again until two sheets are the same", async () => {
    const calm = answers("whole", "whole");
    expect(await untilTwoAgree(calm)).toBe("whole");
    expect(calm).toHaveBeenCalledTimes(2);

    const said: string[][] = [];
    const unlucky = answers("whole", "lost one", "whole");
    const onDifference = (a: string, b: string) => said.push([a, b]);
    expect(await untilTwoAgree(unlucky, { onDifference })).toBe("whole");
    expect(said).toEqual([["whole", "lost one"]]);
  });

  it("fails the build when no two sheets are the same", async () => {
    let n = 0;
    await expect(untilTwoAgree(async () => n++)).rejects.toThrow("No two of 8 passes agree");
  });

  it("names the rule that went, whatever its neighbours begin with", () => {
    const [a, lost, c] = [".pk-a{color:red}", ".pk-ab{top:0}", ".pk-abc{left:0}"];
    expect(missingPart(`@layer x{${a}${lost}${c}}`, `@layer x{${a}${c}}`)).toBe(lost);
    expect(missingPart(`@layer x{${a}${c}}`, `@layer x{${a}${lost}${c}}`)).toBe(lost);
    expect(missingPart(a + lost, a)).toBe(lost);
  });

  it("minifies as Tailwind does, in processes of its own", async () => {
    const css = "@layer a { .b { color: red; &:hover { color: rgb(0 0 255) } } }";
    const { code } = await optimizeSurely(css, { minify: true }, import.meta.url);
    expect(code.trim()).toBe("@layer a{.b{color:red}.b:hover{color:#00f}}");
  }, 60_000);

  it("finds the step of Tailwind's Vite plugin that it stands in for", () => {
    expect(() => minifySurely(tailwindcss({ optimize: false }), import.meta.url)).not.toThrow();
    expect(() => minifySurely([], import.meta.url)).toThrow("another shape");
  });
});
