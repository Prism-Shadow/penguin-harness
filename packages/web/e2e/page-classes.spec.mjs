/**
 * The Tailwind classes an app's page puts on elements of its own, with the component kit's sheet
 * before them, as a page gets both (library/workbench/src/page-classes.ts).
 *
 * - Given two classes for the same thing, one plain and one from a width on (`w-1/2 sm:w-full`), then
 *   the plain one counts below that width and the other from it on, whichever of the two the kit's
 *   own sheet has.
 * - And the class for one side counts beside the one for all (`mx-6 ml-auto`).
 *
 * Every pair is measured against an element that has the class that should count alone.
 */
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { compilePageClasses } from "../../../library/workbench/src/page-classes.ts";

const RUNTIME = new URL("../dist/workbench-runtime/", import.meta.url);
const read = (file) => readFileSync(new URL(file, RUNTIME), "utf8");

/** From which width on each variant counts, in px. */
const FROM = { sm: 640, md: 768, lg: 1024, "2xl": 1536 };

/** Classes for the same thing: the ones the guides for app pages use, and those the kit has. */
const SAME = [
  { of: ["display"], classes: ["block", "flex", "grid", "hidden"] },
  { of: ["width"], classes: ["w-full", "w-1/2", "w-56", "w-72", "w-auto"] },
  { of: ["height"], classes: ["h-auto", "h-72", "h-14"] },
  { of: ["minHeight"], classes: ["min-h-0", "min-h-56", "min-h-96"] },
  { of: ["maxWidth"], classes: ["max-w-none", "max-w-xs", "max-w-4xl"] },
  { of: ["marginLeft", "marginRight"], classes: ["mx-0", "-mx-6", "mx-6", "mx-auto"] },
  { of: ["paddingLeft", "paddingTop"], classes: ["p-0", "p-3", "p-6", "p-8", "p-10"] },
  { of: ["columnGap", "rowGap"], classes: ["gap-0", "gap-4", "gap-6", "gap-16"], as: "flex" },
  { of: ["flexDirection"], classes: ["flex-row", "flex-col", "flex-col-reverse"], as: "flex" },
  { of: ["flexWrap"], classes: ["flex-wrap", "flex-nowrap"], as: "flex" },
  {
    of: ["justifyContent"],
    classes: ["justify-start", "justify-between", "justify-around", "justify-end"],
    as: "flex",
  },
  { of: ["alignItems"], classes: ["items-start", "items-center", "items-stretch"], as: "flex" },
  {
    of: ["gridTemplateColumns"],
    classes: ["grid-cols-1", "grid-cols-2", "grid-cols-4"],
    as: "grid",
  },
  { of: ["gridColumnStart", "gridColumnEnd"], classes: ["col-span-1", "col-span-2", "col-span-4"] },
  { of: ["position"], classes: ["static", "relative", "sticky"] },
  {
    of: ["overflowX", "overflowY"],
    classes: ["overflow-hidden", "overflow-auto", "overflow-visible"],
  },
  { of: ["fontSize"], classes: ["text-sm", "text-lg", "text-4xl"] },
  { of: ["textAlign"], classes: ["text-start", "text-center"] },
];
/** The class for one side, or for one of two, beside the one for all. */
const BESIDE = [
  { classes: "mx-6 ml-auto", of: ["marginLeft"], as: "ml-auto" },
  { classes: "p-8 pt-3", of: ["paddingTop"], as: "pt-3" },
  { classes: "size-14 w-full", of: ["width"], as: "w-full" },
  { classes: "gap-6 gap-y-0", of: ["rowGap"], as: "gap-y-0", also: "flex" },
];

const cases = [
  ...SAME.flatMap(({ of, classes, as = "" }) =>
    classes.flatMap((plain) =>
      classes
        .filter((other) => other !== plain)
        .flatMap((other) =>
          Object.entries(FROM).map(([variant, from]) => ({
            classes: `${plain} ${variant}:${other}`,
            of,
            also: as,
            below: plain,
            from,
            above: other,
          })),
        ),
    ),
  ),
  ...BESIDE.map(({ as, also = "", ...one }) => ({ ...one, also, below: as, from: 0, above: as })),
];

test("a page's classes count as they are written, whichever of them the kit has", async ({
  page,
}) => {
  const css = await compilePageClasses({ classSource: (name) => read(`kit-classes/${name}`) }, [
    cases
      .map(({ classes, also, below, above }) => [classes, also, below, above].join(" "))
      .join(" "),
  ]);
  await page.setContent('<!doctype html><html class="style-penguin"><body></body></html>');
  await page.addStyleTag({ content: read("penguin-kit.css") });
  await page.addStyleTag({ content: css });
  for (const width of [600, 700, 900, 1200, 1700]) {
    await page.setViewportSize({ width, height: 900 });
    const wrong = await page.evaluate(
      ([list, at]) => {
        const box = document.createElement("div");
        box.style.width = "900px";
        document.body.replaceChildren(box);
        const measure = (classes, of) => {
          const element = document.createElement("div");
          element.className = classes;
          element.textContent = "x";
          box.replaceChildren(element);
          const style = getComputedStyle(element);
          return of.map((name) => style[name]).join(" ");
        };
        return list.flatMap(({ classes, of, also, below, from, above }) => {
          const is = measure(`${also} ${classes}`, of);
          const should = measure(`${also} ${at < from ? below : above}`, of);
          return is === should ? [] : [`${classes}: ${is}, not ${should}`];
        });
      },
      [cases, width],
    );
    expect.soft(wrong, `at ${width} px`).toEqual([]);
  }
});
