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
    expect(HONEST.length).toBeGreaterThanOrEqual(80);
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

  /** The page once its Agent has done what it was told. */
  function mended(css: string, html: string): string {
    const files = [
      { path: "ui/style.css", text: css },
      { path: "ui/index.html", text: html },
    ];
    const told = scan(files, { surface: pageSurface(files), rules: ["color-pair"] }).findings;
    expect(told).toHaveLength(1);
    const { at, write, todo } = told[0]!;
    if (write === undefined) return `${css}\n${/`([^`]+\{[^`]*\})`/.exec(todo!)![1]!}`;
    const end = css.slice(at).search(/[;}]/) + at;
    return (
      css.slice(0, css.lastIndexOf(";", at) + 1 || css.lastIndexOf("{", at) + 1) +
      write +
      css.slice(end)
    );
  }

  // Each time: what is on the page, and the same text where the background is not.
  it.each([
    [
      "a paragraph that is dark only in the card",
      `p { color: var(--wb-muted) }\n.card { background: var(--wb-accent); color: var(--wb-accent-fg) }`,
      '<div class="card"><p>Ready</p></div>',
      ".card p { color: var(--wb-accent-fg) }",
      "<p>Since noon</p>",
    ],
    [
      "a name in a row that is filled under the pointer",
      `.row .name { color: var(--wb-fg) }\n.row:hover { background: var(--wb-accent); color: var(--wb-accent-fg) }`,
      '<a class="row" href="#a"><span class="name">Tea</span></a>',
      ".row:hover .name { color: var(--wb-accent-fg) }",
      '<div class="row"><span class="name">Milk</span></div>',
    ],
    [
      "a badge whose colour a stronger rule sets for all badges",
      `.top b.badge { color: var(--wb-fg) }\n.badge.new { background: var(--wb-accent); color: var(--wb-accent-fg) }`,
      '<header class="top"><b class="badge new">New</b></header>',
      ".top b.badge.new { color: var(--wb-accent-fg) }",
      '<header class="top"><b class="badge">Old</b></header>',
    ],
    [
      "a hovered link that every rule for links speaks of",
      `a:hover { background: var(--wb-hover) }\n.go { background: var(--wb-accent); color: var(--wb-accent-fg) }`,
      '<a class="go" href="#a">Go</a>',
      "a.go:hover { background: var(--ui-accent-hover, var(--wb-accent)); color: var(--wb-accent-fg) }",
      '<a href="#b">Back</a>',
    ],
    [
      "a paragraph that shares its colour with others",
      `p, .hint { color: var(--wb-muted) }\n.list { background: var(--wb-accent); color: var(--wb-accent-fg) }\n.list p { padding: 4px }`,
      '<div class="list"><p>Tea</p></div>',
      ".list p { color: var(--wb-accent-fg) }",
      '<p class="hint">Since noon</p>',
    ],
  ])("is told of %s, and nothing else loses its text", (_, css, html, added, other) => {
    const now = mended(css, html);
    expect(now).toBe(`${css}\n${added}`);
    expect(page(now, html)).toEqual([]);
    expect(page(now, other)).toEqual([]);
    expect(page(now, html + other)).toEqual([]);
  });

  it.each([
    [
      "a button that loses its fill under the pointer",
      ".go { background: var(--wb-accent); color: var(--wb-accent-fg) }\n.go:hover { background: transparent }",
      '<button class="go">Go</button>',
    ],
    [
      "a quiet button that keeps the light text",
      ".go { background: var(--wb-accent); color: var(--wb-accent-fg) }\n.go.ghost { background: none }",
      '<button class="go">Go</button><button class="go ghost">Back</button>',
    ],
    [
      "light words on a quiet card",
      ".card { background: var(--wb-surface) }\n.card b { color: var(--wb-accent-fg) }",
      '<div class="card"><p><b>Tea</b></p></div>',
    ],
  ])("is told of %s, once", (_, css, html) => {
    expect(page(mended(css, html), html)).toEqual([]);
  });

  it("stops asking for a colour once the place that shows it has it", () => {
    const css = ".tab { padding: 4px }\n.tab.on { background: var(--wb-accent) }";
    const html = '<button class="tab">One</button><button class="tab on">Two</button>';
    const now = mended(css, html);
    expect(now).toContain("background: var(--wb-accent); color: var(--wb-accent-fg)");
    expect(page(now, html)).toEqual([]);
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
