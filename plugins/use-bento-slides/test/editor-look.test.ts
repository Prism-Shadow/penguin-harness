// The editor's frame puts away, colours and sets up parts of the vendored Bento by name. A release
// that renames one would bring its second title or its English back without an error: every name the
// page relies on is in the version that ships.
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { expect, it } from "vitest";
import { ENTRIES } from "../workbenches/slides/ui/editor-look.js";

const ui = new URL("../workbenches/slides/ui/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, ui), "utf8");
const runtime = read("vendor/bento-slides-1.2.13.runtime.txt");

/** One of the two blocks the file carries, as its own loader reads them: base 86, then deflate. */
function block(id: string): string {
  const digits =
    "!#$%()*+,./0123456789:;=?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]^_`abcdefghijklmnopqrstuvwxyz|}~";
  const text = new RegExp(`<script id="${id}"[^>]*>([^<]*)</script>`).exec(runtime)![1]!.trim();
  const bytes: number[] = [];
  for (let at = 0; at < text.length; at += 5) {
    const group = text.slice(at, at + 5);
    let value = 0;
    for (const digit of group.padEnd(5, "~")) value = value * 86 + digits.indexOf(digit);
    const four = [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256);
    bytes.push(...four.slice(0, group.length - 1));
  }
  return inflateRawSync(Buffer.from(bytes)).toString("utf8");
}

const css = block("bento-rt-css");
const code = block("bento-rt");
const look = read("editor-look.ts");

it("finds every class and colour the page's look names", () => {
  const classes = new Set(look.match(/\.(ed|bkd)-[a-z-]+/g));
  expect(classes.size).toBeGreaterThan(10);
  for (const name of classes) expect(css + code, name).toContain(name.slice(1));
  const colors = [...look.matchAll(/"(--[a-z0-9-]+)": "--/g)].map(([, name]) => name!);
  expect(colors.length).toBeGreaterThan(8);
  for (const name of colors) expect(css, name).toContain(`${name}:`);
});

it("finds the settings the frame starts with, and the words of both languages", () => {
  const settings = new Set(read("deck.ts").match(/"bento-[a-z-]+"/g));
  expect(settings.size).toBeGreaterThan(3);
  for (const name of settings) expect(code, name).toContain(name);
  expect(code).toContain('code:"zh-Hans"');
  for (const name of [".ed-player", ".ed-thumb", ".ed-dirty"])
    expect(code, name).toContain(name.slice(1));
});

// The File menu presses these where Bento has them: in the menu beside its save button.
it("finds the entries of the save menu in both languages", () => {
  const menu = code.slice(code.indexOf("buildSaveAsItems(e,"), code.indexOf("fillPhoneSaveAs(e,"));
  for (const { en, zh } of Object.values(ENTRIES)) {
    expect(menu, en).toContain(`b("${en}")`);
    expect(code, zh).toMatch(new RegExp(`"${en}":\\[[^\\]]*"${zh}"`));
  }
  for (const name of ["ed-split-caret", "ed-save-menu", "ed-btn-help"])
    expect(code, name).toContain(name);
});

it("finds the properties and the pictures in the window Bento has about itself", () => {
  const about = code.slice(code.indexOf("openAbout(e"), code.indexOf("compressDeckPictures(e,"));
  // The one button that stands in a line of settings.
  const lines = about.split('.className="ed-about-auto"');
  expect(
    lines.filter((line) => /^;const \w+=document\.createElement\("button"\)/.test(line)),
  ).toEqual([expect.stringContaining('b("Compress pictures in this deck…")')]);
  expect(about.split("ed-about-meta-wrap")[1]).toContain('b("Document properties")');
  // A press beside the window closes it.
  expect(about).toMatch(/addEventListener\("click",(\w+)=>\{\1\.target===\w+&&\w+\(\)\}\)/);
  expect(code.includes('className="ed-logo"')).toBe(true);
});
