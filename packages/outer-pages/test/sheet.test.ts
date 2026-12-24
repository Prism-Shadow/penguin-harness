/**
 * What a page's own sheet keeps of the app's (scripts/sheet.mjs).
 *
 * - A rule stays when an element of the page can match it, in any of its states: hover, an
 *   attribute the page sets, light and dark. The rest goes, with the variables, animations and
 *   fonts only it used.
 * - A page that can't know the person's choice follows the system: what the app draws under `.dark`
 *   comes under the system's dark setting.
 * - For a page that draws itself, a class the script finishes while it runs keeps every class that
 *   starts like it.
 */
// @ts-expect-error jsdom ships no types.
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { cutSheet, livesIn, livesInScripts } from "../scripts/sheet.mjs";

function cut(css: string, body: string, dark: "class" | "system" = "class"): string {
  const { document } = new JSDOM(`<html class="h-full"><body>${body}</body></html>`).window;
  const lives = livesIn([document], { lang: ["en", "zh-CN"], "data-theme": ["modern"] });
  return cutSheet(css, { lives, dark });
}

describe("a page's sheet", () => {
  it("keeps what an element can match, in every state, and drops the rest", () => {
    const css = [
      ".a:hover{color:red}",
      ".a.b{color:red}",
      ".a[hidden]{display:none}",
      ".a:is(.b,.c){top:0}",
      ".b .a{top:1px}",
      "input::placeholder{top:2px}",
      ":root:lang(zh) .a{top:3px}",
    ].join("");
    const kept = cut(css, '<p class="a" hidden></p>');
    expect(kept.match(/top:\w+|color:\w+|display:\w+/g)).toEqual([
      "color:red",
      "display:none",
      "top:3px",
    ]);
  });

  it("keeps only the theme the page wears", () => {
    const css = '[data-theme="modern"]{top:0}[data-theme="geek"]{top:1px}';
    expect(cut(css, "")).toBe('[data-theme="modern"]{top:0}');
  });

  it("keeps the variables it reads, those they read, and no others", () => {
    const css =
      ":root{--ink:var(--grey);--grey:#111;--gone:#222}.a{color:var(--ink)}.z{color:var(--gone)}";
    expect(cut(css, '<p class="a"></p>')).toBe(
      ":root{--ink:var(--grey);--grey:#111}.a{color:var(--ink)}",
    );
  });

  it("keeps the animations it runs", () => {
    const css =
      "@keyframes spin{to{rotate:1turn}}@keyframes blink{to{opacity:0}}.a{animation:spin 1s}";
    const kept = cut(css, '<p class="a"></p>');
    expect(kept).toContain("@keyframes spin");
    expect(kept).not.toContain("blink");
  });

  it("follows the system where the page can't know the person's choice", () => {
    const css = ":root{--bg:white}.dark{--bg:black}.a{color:var(--bg)}.a:is(.dark *){top:0}";
    expect(cut(css, '<p class="a"></p>', "system")).toBe(
      ":root{--bg:white}@media (prefers-color-scheme:dark){:root{--bg:black}}" +
        ".a{color:var(--bg)}@media (prefers-color-scheme:dark){.a:is(:root *){top:0}}",
    );
  });

  it("keeps the classes a script finishes while it runs", () => {
    const script = "a.className=`pk-tone-${s}`,b.className='pk-row'";
    const words = new Set(script.match(/[^\s"'`<>\\]+/g));
    const css = ".pk-tone-error{top:0}.pk-row{top:1px}.pk-table{top:2px}";
    expect(cutSheet(css, { lives: livesInScripts(words, script, {}), dark: "class" })).toBe(
      ".pk-tone-error{top:0}.pk-row{top:1px}",
    );
  });
});
