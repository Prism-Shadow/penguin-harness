/**
 * What a page gets of a pack made for frosted glass: solid layers, and no blur behind them.
 *
 * - Given any rule or keyframe with a backdrop filter, or the tokens one is read from, the served
 *   sheet has none.
 * - Given a see-through overlay colour, or a see-through fill, a missing one or an opacity on a
 *   floating layer, the served sheet lays the colour over the page's canvas; an opaque colour, a
 *   plugin's tile, the dim behind a dialog and what lies inside a panel stay as written.
 * - Given a sheet with nothing of the kind, it is served as it is, letter for letter.
 */
import { describe, expect, it } from "vitest";
import { solidLayers, validateThemePack } from "../src/index.js";
import { CONTRACT, doodlePack } from "./fixtures.js";

const root = ':root[data-theme="glass"]';
/** The properties set through the canvas, each as `property: colour`. */
const laidOver = (css: string) =>
  [
    ...solidLayers(css).matchAll(
      /\{([\w-]+):rgb\(from color-mix\(in srgb,rgb\(from (.+?) r g b\//g,
    ),
  ].map(([, property, colour]) => `${property}: ${colour}`);

describe("solidLayers", () => {
  it.each([
    ["on a layer", `${root} .ui-glass{backdrop-filter:blur(24px);color:red}`],
    ["on the dim behind a dialog", `${root} .ui-scrim{-webkit-backdrop-filter:blur(4px)}`],
    ["in a nested rule", `${root} .ui-shell{&>[data-slot="nav"]{backdrop-filter:blur(8px)}}`],
    ["in a condition", `@media (min-width:1px){${root} .ui-glass{backdrop-filter:blur(8px)}}`],
    ["in a keyframe", `@keyframes glass-in{from{backdrop-filter:blur(8px)}}`],
    ["in the tokens", `${root}{--ui-glass-blur:24px;--ui-glass-saturate:180%;color:red}`],
  ])("leaves out a blur %s", (_where, css) => {
    const served = solidLayers(`@layer ui-theme{${css}}`);
    expect(served).not.toMatch(/backdrop-filter|ui-glass-blur|ui-glass-saturate/);
    expect(served.includes("color:red")).toBe(css.includes("color:red"));
  });

  it("lays a see-through overlay over the canvas, in each mode, after the pack's own value", () => {
    const css = `${root}{--ui-overlay:rgb(255 220 235/.55)}${root}.dark{--ui-overlay:var(--_panel);--ui-glass-bg:#1c1a17cc}`;
    expect(laidOver(css)).toEqual([
      "--ui-overlay: rgb(255 220 235/.55)",
      "--ui-overlay: var(--_panel)",
      "--ui-glass-bg: #1c1a17cc",
    ]);
    expect(solidLayers(css)).toContain(
      "{--ui-overlay:rgb(255 220 235/.55);@supports (color:rgb(from red r g b/1)){--ui-overlay:",
    );
    expect(solidLayers(css)).toContain("(1.00001 - alpha)");
  });

  it("lays a layer's own see-through fill over the canvas", () => {
    const of = (selector: string, body: string) => laidOver(`${root} ${selector}{${body}}`);
    expect(of(".ui-glass", "background-color:rgb(0 0 0/.5)")).toEqual([
      "background-color: rgb(0 0 0/.5)",
    ]);
    expect(of(".ui-glass:not([data-glass])", "background:#fff8")).toEqual([
      "background-color: #fff8",
    ]);
    expect(of(':is(.ui-glass,.ui-edge)[role="menu"]', "background:var(--_paper)")).toEqual([
      "background-color: var(--_paper)",
    ]);
    expect(of(".ui-glass", "&:hover{background:transparent}")).toEqual([
      "background-color: transparent",
    ]);
    expect(of("[aria-live] .ui-notice", 'background:url("art/a.svg") no-repeat,#fff8')).toEqual([
      "background-color: #fff8",
    ]);
  });

  it("gives a layer with no colour of its own the overlay's, and takes its opacity off", () => {
    const fill = "background-color:var(--ui-overlay)";
    for (const body of ["background:none", "background-color:unset", "background:var(--_art)"])
      expect(
        solidLayers(`${root}{--_art:url(art/a.svg)}${root} .ui-glass{${body}}`),
        body,
      ).toContain(`{${body};${fill}`);
    expect(solidLayers(`${root} .ui-glass{opacity:.8;color:red}`)).toBe(
      `${root} .ui-glass{color:red}`,
    );
  });

  it("keeps what is opaque or no layer as written", () => {
    for (const css of [
      `${root}{--ui-overlay:#fff8f0;--ui-glass-bg:var(--ui-overlay)}`,
      `${root}{--ui-overlay:oklch(0.98 0.01 80);--ui-overlay-backdrop:rgb(0 0 0/.4)}`,
      `${root} .ui-glass{background-color:var(--ui-overlay)}`,
      `${root} .ui-glass{background-color:revert-layer}`,
      `${root} .ui-glass[data-glass="tile"]{background-color:rgb(0 0 0/.1);opacity:.9}`,
      `${root} .ui-scrim{background-color:rgb(0 0 0/.4)}`,
      `${root} .ui-glass .ui-row:hover{background-color:rgb(0 0 0/.05);opacity:.9}`,
      `${root} .ui-card:has(.ui-glass){background-color:rgb(0 0 0/.05)}`,
      `@keyframes glass-in{from{opacity:0;background-color:transparent}}`,
    ])
      expect(solidLayers(css)).toBe(css);
  });

  it("serves a pack with solid layers letter for letter", async () => {
    const { indexCss } = await validateThemePack(doodlePack(), CONTRACT);
    expect(solidLayers(indexCss)).toBe(indexCss);
  });
});
