/** What is right stays unsaid: `color-pair` on pages whose every text can be read in every theme. */
import { describe, expect, it } from "vitest";
import { pageSurface, scan, type ScanFile } from "../src/index.js";
import { HONEST, HONEST_CODE } from "./honest.js";

const said = (files: ScanFile[]) =>
  scan(files, { surface: pageSurface(files), rules: ["color-pair"] }).findings.map(
    (f) => `${f.found} → ${f.write ?? f.todo}`,
  );

describe("a page that can be read", () => {
  it("comes in many ways", () => {
    expect(HONEST.length).toBeGreaterThanOrEqual(60);
    expect(new Set([...HONEST, ...HONEST_CODE].map(([name]) => name)).size).toBe(
      HONEST.length + HONEST_CODE.length,
    );
  });

  it.each(HONEST)("%s", (_, css, html) => {
    expect(
      said([
        { path: "ui/style.css", text: css },
        { path: "ui/index.html", text: html },
      ]),
    ).toEqual([]);
  });

  it.each(HONEST_CODE)("%s", (_, path, text) => {
    expect(said([{ path, text }])).toEqual([]);
  });
});

describe("a page that cannot", () => {
  const page = (css: string, html: string) =>
    said([
      { path: "ui/style.css", text: css },
      { path: "ui/index.html", text: html },
    ]);

  it.each([
    [
      "a banner in the page's ink on the accent",
      ".sale { background: var(--wb-accent); color: var(--wb-fg) }",
      '<p class="sale">Free delivery</p>',
      "color: var(--wb-accent-fg)",
    ],
    [
      "a chip that only gets a fill",
      ".chip.on { background: var(--wb-accent) }",
      '<button class="chip on">Blue</button>',
      "background: var(--wb-accent); color: var(--wb-accent-fg)",
    ],
    [
      "a chip on a page that writes the theme's ink itself",
      "body { color: var(--wb-fg) }\n.chip.on { background: var(--wb-accent) }",
      '<button class="chip on">Blue</button>',
      "background: var(--wb-accent); color: var(--wb-accent-fg)",
    ],
    [
      "a label that keeps the button's ink after an insisting rule took the fill",
      `.go { background: var(--wb-accent); color: var(--wb-accent-fg) }\n.go.late { background: var(--wb-surface) !important }`,
      '<button class="go late">Pay</button>',
      "background: var(--wb-surface) !important; color: var(--wb-fg)",
    ],
    [
      "words on a filled bar, in place",
      ".bar { background: var(--wb-accent) }\n.bar span { color: var(--wb-muted) }",
      '<div class="bar"><span>Now playing</span></div>',
      "color: var(--wb-accent-fg)",
    ],
  ])("is told of %s", (_, css, html, write) => {
    expect(page(css, html).map((line) => line.split(" → ")[1])).toEqual([write]);
  });

  it("leaves a value with an open bracket alone", () => {
    expect(
      page(".a { background: var(--wb-accent; color: var(--wb-fg); }", '<p class="a">x</p>'),
    ).toEqual([]);
  });

  it("reads a selector that stands for millions in no time", () => {
    const names = Array.from({ length: 12 }, (_, i) => `.n${i}`).join(",");
    const from = performance.now();
    page(`${`:is(${names}) `.repeat(9)}b { color: var(--wb-fg) }`, "<b>x</b>");
    expect(performance.now() - from).toBeLessThan(2000);
  });
});
