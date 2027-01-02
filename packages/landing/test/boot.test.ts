/**
 * The loading picture, painted from the page's markup alone.
 *
 * - Given the mark drawn in the markup, it keeps the logo's colours, and every part it refers to is
 *   its own, so that another copy of the logo in the page changes nothing.
 * - Given a visitor without scripts, who would never see it taken away, it is not shown.
 */
import path from "node:path";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { bootMarkup } from "../scripts/boot-plugin";

const ROOT = path.resolve(import.meta.dirname, "..");
const markup = bootMarkup(ROOT);
const logo = readFileSync(path.join(ROOT, "public/penguin-logo.svg"), "utf8");
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1]);

it("draws the mark in the logo's colours, with parts of its own", () => {
  const COLOUR = /(?:fill|stop-color)="(#[^"]+)"/g;
  expect(all(markup, COLOUR)).toEqual(all(logo, COLOUR));
  const ids = all(markup, /\bid="(boot-[^"]+)"/g);
  for (const used of all(markup, /(?:url\(|href=")#([^")]+)/g)) expect(ids).toContain(used);
});

it("is not shown to a visitor without scripts", () => {
  expect(markup).toMatch(/<noscript>.*#boot \{ display: none; \}.*<\/noscript>/);
});
