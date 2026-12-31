import { describe, expect, it } from "vitest";
import { optimizeSurely, untilTwoAgree } from "../../../scripts/tailwind-optimize.mjs";

describe("the minifier that loses a rule now and then", () => {
  it("is asked until two sheets are the same, and fails the build when none are", async () => {
    const answers = ["whole", "lost one", "lost another", "whole", "not asked"];
    expect(await untilTwoAgree(async () => answers.shift())).toBe("whole");
    expect(answers).toEqual(["not asked"]);

    let n = 0;
    await expect(untilTwoAgree(async () => n++)).rejects.toThrow("No two of 8 passes");
  });

  it("minifies as Tailwind does", async () => {
    const css = "@layer a { .b { color: red; &:hover { color: rgb(0 0 255) } } }";
    const { code } = await optimizeSurely(css, { minify: true }, import.meta.url);
    expect(code.trim()).toBe("@layer a{.b{color:red}.b:hover{color:#00f}}");
  }, 60_000);
});
