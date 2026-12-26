/**
 * The built app looks like its source: the build rewrites the kit's selectors for speed, and no rule
 * may come out stronger or weaker against the others. On 2026-12-23 one did, and the round button to
 * the latest message was a tall pill in the installed app only.
 */
import path from "node:path";
import { compile, optimize } from "@tailwindcss/node";
import { describe, expect, it } from "vitest";
import {
  optimizeWebCss,
  parseStyleBranches,
  selectorSpecificity,
} from "../scripts/optimize-web-css.mjs";

const kitStyles = path.resolve(__dirname, "../../kit/src/styles/index.css");

/** Every selector as a rule of its own with a mark, so it can be found again after the build. */
function marked(css: string) {
  const branches = parseStyleBranches(css).branches;
  const sheet = branches
    .map((b, i) => {
      const at = b.atContext ? b.atContext.split(" | ") : [];
      const open = [...(b.layer ? [`@layer ${b.layer}`] : []), ...at];
      const rule = `${b.selector}{${b.body.replace(/;$/, "")};--mark:${i}}`;
      return open.reduceRight((inner, prelude) => `${prelude}{${inner}}`, rule);
    })
    .join("");
  return { branches, sheet };
}

/** The rules whose weight against the others differs after the build. */
function moved(css: string) {
  const { branches, sheet } = marked(css);
  const { code, kitExtraCss } = optimizeWebCss(sheet, "", { emitKitExtra: true });
  const wrong: string[] = [];
  let seen = 0;
  for (const out of [
    ...parseStyleBranches(code).branches,
    ...parseStyleBranches(kitExtraCss).branches,
  ]) {
    for (const [, mark] of out.body.matchAll(/--mark:(\d+)/g)) {
      const source = branches[Number(mark)]!;
      const [ids, classes, types] = source.spec!;
      seen++;
      // Matches nothing in either sheet: the prefix's class stands on the page's root.
      if (/[\s>+~]\.style-penguin\s/.test(source.selector)) continue;
      const recipe = source.layer === "components.recipes";
      // Without any class it stands in a layer that loses to the rest (`NO_CLASS_LAYER`).
      if (recipe && classes === 0) {
        if (!(code + kitExtraCss).includes(`@layer no-class{${out.selector}`))
          wrong.push(source.selector);
        continue;
      }
      const want = [ids, recipe ? classes - 1 : classes, types];
      if (String(out.spec) !== String(want)) {
        wrong.push(`${source.selector} (${source.spec}) -> ${out.selector} (${out.spec})`);
      }
    }
  }
  return { wrong, seen };
}

describe("the built stylesheet keeps the order of weight", () => {
  it("for every rule of the kit", async () => {
    const compiler = await compile(
      `@import "tailwindcss" source(none);\n@import ${JSON.stringify(kitStyles)};`,
      { base: path.resolve(__dirname, "../src"), onDependency() {} },
    );
    const css = optimize(compiler.build([]), { minify: true }).code;
    const { wrong, seen } = moved(css);
    expect(wrong).toEqual([]);
    expect(seen).toBeGreaterThan(3000);
  }, 120_000);

  it("for a rule kept weak, a rule without the prefix, a list, and a rule without a class", () => {
    const css = `@layer components.recipes{${[
      ".style-penguin .pk-button-size-icon{width:28px}",
      ".style-penguin :where(.pk-latest){width:fit-content}",
      ".pk-source pre{padding:4px}",
      ".pk-source{padding:3px}",
      ".style-penguin{padding:2px}",
      ".style-penguin .pk-a :is(button,.pk-b[data-x]):hover{color:red}",
      ".style-penguin .pk-a>:where(p,h1):last-child:after{color:blue}",
      ":is(.style-penguin .pk-c,.style-penguin .pk-d .pk-c:not([data-x])):is(.dark *){color:green}",
      ":where(.style-penguin .pk-e>:not(:last-child)),.style-penguin .pk-f{margin:1px}",
    ].join("")}}`;
    const { wrong, seen } = moved(css);
    expect(wrong).toEqual([]);
    expect(seen).toBe(13);
    // The button's own width beats the one kept weak for it, as the source has it.
    const { code, kitExtraCss } = optimizeWebCss(css, "pk-button-size-icon pk-latest");
    const weak = parseStyleBranches(code + kitExtraCss).branches.find((b) =>
      b.body.includes("fit-content"),
    )!;
    expect(selectorSpecificity(weak.selector)).toEqual([0, 0, 0]);
  });
});
