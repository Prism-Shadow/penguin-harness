/** The scan around the rules: what it reads, what a comment can set aside, and what it says. */
import { describe, expect, it } from "vitest";
import { formatFindings, NothingScanned, pageSurface, scan, type ScanFile } from "../src/index.js";
import { readCss } from "../src/read/css.js";
import { fullSelectors } from "../src/read/selector.js";

const css = (text: string): ScanFile => ({ path: "ui/style.css", text });
const plain = (...files: ScanFile[]) => scan(files, { surface: "app-plain" });

describe("what is read", () => {
  it.each([
    [
      'import { card } from "./styles";\nexport const A = () => <p style={card}>a</p>;',
      'export const card = { color: "#a13f38", fontSize: 13 };\nexport const unused = { color: "#a13f38" };',
    ],
    [
      'import * as look from "./styles.js";\nexport const A = () => <p style={look.card}>a</p>;',
      'export const card = { color: "#a13f38", fontSize: 13 };',
    ],
    [
      'import styles from "./styles";\nexport const A = () => <p style={styles.card}>a</p>;',
      'export default { card: { color: "#a13f38", fontSize: 13 } };',
    ],
  ])("follows a style object to the file it is written in", (page, styles) => {
    const { findings } = scan(
      [
        { path: "ui/app.tsx", text: page },
        { path: "ui/styles.ts", text: styles },
      ],
      { surface: "app-tsx" },
    );
    expect(findings.map((f) => `${f.path}:${f.line} ${f.rule}`)).toEqual([
      "ui/styles.ts:1 fixed-color",
      "ui/styles.ts:1 px-text",
    ]);
    expect(findings.every((f) => f.edits === undefined)).toBe(true);
  });

  it("knows a helper in another file that hands an error's words on", () => {
    const page = {
      path: "ui/app.tsx",
      text: 'import { wordsOf } from "./errors";\ntry { a() } catch (e) { setError(wordsOf(e)); }',
    };
    const helper = (body: string) => ({
      path: "ui/errors.ts",
      text: `export function wordsOf(err: unknown): string {\n  ${body}\n}`,
    });
    const rules = (body: string) =>
      scan([page, helper(body)], { surface: "app-tsx" }).findings.map((f) => f.rule);
    expect(rules("return err instanceof Error ? err.message : String(err);")).toEqual([
      "raw-error",
    ]);
    expect(rules("if (err instanceof Error) return err.message;\n  return String(err);")).toEqual([
      "raw-error",
    ]);
    expect(rules('console.error(err);\n  return "The order could not be saved.";')).toEqual([]);
  });

  it("leaves a data file with colours in it alone when no style reads it", () => {
    const { findings } = scan(
      [
        { path: "ui/app.tsx", text: 'import { ink } from "./deck";\nsave(ink);' },
        { path: "ui/deck.ts", text: 'export const ink = { color: "#a13f38" };' },
      ],
      { surface: "app-tsx" },
    );
    expect(findings).toEqual([]);
  });

  it("sees no comment in a string, and no string in a comment", () => {
    const found = (text: string) =>
      scan([css(text)], { surface: "product" }).findings.map((f) => `${f.line} ${f.rule}`);
    // The folders of a glob spell the start of a comment; the next real one would end it.
    const sources = "@source not \"../library/*/src/test\";\n@source not '../plugins/*/test';\n";
    expect(found(`${sources}/* The brand's. */\n@theme { --color-brand: #4285f4 }`)).toEqual([]);
    expect(found(`${sources}.a { color: #a13f38 }\n/* The end. */`)).toEqual(["3 fixed-color"]);
    expect(found("/* It's theirs. */\n.a { color: #a13f38 }\n/* Isn't it? */")).toEqual([
      "2 fixed-color",
    ]);
  });

  it("fails when no file is one it reads", () => {
    expect(() => plain()).toThrow(NothingScanned);
    expect(() => plain({ path: "ui/deck.json", text: "{}" })).toThrow(NothingScanned);
  });

  it("leaves a library's own files alone, and says so", () => {
    const text = ".a { color: red }";
    const { files, findings, skipped } = plain(
      css(".a {}"),
      { path: "ui/vendor/reveal.css", text },
      { path: "ui/chart.min.css", text },
    );
    expect(files).toEqual(["ui/style.css"]);
    expect(findings).toEqual([]);
    expect(skipped).toEqual([
      { path: "ui/vendor/reveal.css", why: "library" },
      { path: "ui/chart.min.css", why: "library" },
    ]);
  });

  it("says which file is no UTF-8 text, and reads one with a stray byte", () => {
    const fault = "\n.a { font-size: 13px }\n";
    const read = (bytes: Buffer) => {
      const { findings, skipped } = plain({ path: "ui/a.css", text: bytes.toString("utf8") });
      return [findings.length, ...skipped.map((s) => s.why)];
    };
    expect(read(Buffer.from(fault, "utf16le"))).toEqual([0, "encoding"]);
    expect(read(Buffer.from(`\ufeff/* 标题的样式，按设计稿写 */${fault}`, "utf16le"))).toEqual([
      0,
      "encoding",
    ]);
    expect(read(Buffer.from(`\0\0${fault}`))).toEqual([1]);
    expect(
      read(Buffer.concat([Buffer.from("/* caf"), Buffer.from([0xe9]), Buffer.from(` */${fault}`)])),
    ).toEqual([1]);
  });

  it.each([
    ["ui/deep.css", `${".a { ".repeat(50_000)}color: red;${"}".repeat(50_000)}`],
    ["ui/deep.css", `${".a { ".repeat(400)}color: red;${"}".repeat(400)}`],
    ["ui/deep.html", `${"<div>".repeat(6000)}x`],
    ["ui/deep.tsx", `export const A = () => ${"<div>".repeat(20_000)}${"</div>".repeat(20_000)};`],
    [
      "ui/deep.js",
      `try { go() } catch (e) { el.textContent = ${"a ? b : ".repeat(20_000)}e.message; }`,
    ],
  ])("goes on after a file that is nested too deep: %s", (path, text) => {
    const { files, findings, skipped } = plain(css(".a { font-size: 13px }"), { path, text });
    expect(skipped).toEqual([{ path, why: "depth" }]);
    expect(files).toEqual(["ui/style.css"]);
    expect(findings.map((f) => f.path)).toEqual(["ui/style.css"]);
  });

  it("does not write out a selector that doubles with every level", () => {
    const nested = (levels: number) =>
      `${"& + &, .b & { ".repeat(levels)}color: red;${"}".repeat(levels)}\n.a { font-size: 13px }`;
    // Sixteen levels in full are 65,536 selectors, the longest with as many parts. Counted and not
    // timed: a time says more about the other programs.
    const whole = fullSelectors(readCss(nested(16)).rules[0]!);
    expect(whole.length).toBeGreaterThan(0);
    expect(whole.length).toBeLessThan(100);
    expect(whole.join("").length).toBeLessThan(10_000);
    expect(plain(css(nested(6))).findings.map((f) => f.rule)).toContain("px-text");
  });

  it("finds the ring of a class in the stylesheet that draws it", () => {
    const text = 'export const A = () => <button className="pk-a outline-none">a</button>;';
    const focus = (sheet: string) =>
      scan(
        [
          { path: "a.tsx", text },
          { path: "a.css", text: sheet },
        ],
        { surface: "standalone", rules: ["focus-hidden"] },
      ).findings;
    expect(focus(".pk-a { color: red }")).toHaveLength(1);
    expect(focus(".pk-a { @apply rounded-md focus-visible:ring-2; }")).toEqual([]);
    expect(focus(".pk-a:focus-visible { outline: 2px solid }")).toEqual([]);
    expect(focus(".pk-b { @apply focus-visible:ring-2; }")).toHaveLength(1);
    expect(focus(".box { &:has(> .pk-a:focus) { @apply ring-3 ring-ring/30; } }")).toEqual([]);
    expect(focus(".box:has(.pk-a:hover) { outline: 1px solid }")).toHaveLength(1);
  });

  it("knows a library by what is in it, and says that it was left out", () => {
    const own = { path: "ui/style.css", text: ".a { font-size: 13px }" };
    const least = `!function(e,t){${"var a=function(){return b=>c};".repeat(400)}}(this);`;
    const banner = `/*! sortable v1.15.2 | MIT */\n${"function a() {\n  return 1;\n}\n".repeat(400)}`;
    const licence = `/**\n * @license Chart 4.4.0\n */\n${"const a = 1;\n".repeat(900)}`;
    for (const [path, text] of [
      ["ui/mermaid.js", least],
      ["ui/sortable.js", banner],
      ["ui/lib/chart.js", licence],
      ["ui/d3.umd.js", "var a = 1;"],
      ["ui/x.bundle.js", "var a = 1;"],
    ] as const) {
      const result = scan([own, { path, text }], { surface: "app-plain" });
      expect(result.files, path).toEqual(["ui/style.css"]);
      expect(result.skipped, path).toEqual([{ path, why: "library" }]);
    }
    // The page's own files, however they are laid out.
    const data = `const WORDS = [${'"word",'.repeat(4000)}];\nel.style.color = "#c00";\n`;
    for (const [path, text] of [
      ["ui/lib/list.js", 'el.style.color = "#c00";'],
      ["ui/words.js", data],
      ["ui/app.js", '/*! My page */\nel.style.color = "#c00";'],
    ] as const) {
      const result = scan([{ path, text }], { surface: "app-plain" });
      expect(result.skipped, path).toEqual([]);
      expect(result.findings, path).toHaveLength(1);
    }
  });

  it("leaves out a page drawn at one size to be photographed", () => {
    const card = (body: string) => ({
      path: "og.html",
      text: `<style>html, body { margin: 0; ${body} } .card { width: 1200px }</style><div class="card"></div>`,
    });
    const cover = scan([card("width: 1200px; height: 630px")], { surface: "standalone" });
    expect(cover).toMatchObject({ files: [], findings: [], skipped: [{ why: "picture" }] });
    expect(scan([card("height: 100%")], { surface: "standalone" }).findings).toHaveLength(1);
    expect(scan([card("width: 1200px")], { surface: "standalone" }).findings).not.toEqual([]);
  });

  it("refuses a rule it does not have", () => {
    expect(() => scan([css("a{}")], { surface: "app-plain", rules: ["fixed-colour"] })).toThrow(
      /fixed-colour/,
    );
  });

  it("places a finding on the line and column of the value", () => {
    const [found] = plain(css("/* one\n   two */\n.a {\n  color:\n    #123456;\n}\n")).findings;
    expect(found).toMatchObject({ rule: "fixed-color", line: 5, column: 5 });
  });

  it("reads a page's own stylesheet, its scripts and the markup inside them as one page", () => {
    const { findings } = plain({
      path: "ui/index.html",
      text: `<!-- <img src="old.png"> -->
<style>.a { color: red }</style>
<p style="color: #333">x</p>
<script>
  list.innerHTML = \`<img src="\${url}">\`;
</script>`,
    });
    expect(findings.map((f) => [f.rule, f.line])).toEqual([
      ["fixed-color", 2],
      ["fixed-color", 3],
      ["image-alt", 5],
    ]);
  });

  it("tells a page written in components from one with the plain stylesheet", () => {
    const tsx = { path: "ui/app.tsx", text: "" };
    expect(pageSurface([tsx, css(".a{}")])).toBe("app-tsx");
    expect(pageSurface([css(".a{}")])).toBe("app-plain");
    expect(pageSurface([tsx, css('@import url("/workbench-ui.css") layer(base);')])).toBe(
      "app-plain",
    );
  });
});

describe("an exception", () => {
  const RED = ".a {\n  color: #c00;\n}\n";

  it("sets aside the line below it, or its own, when it gives a reason", () => {
    for (const text of [
      ".a {\n  /* ui-allow fixed-color: the brand's own red */\n  color: #c00;\n}\n",
      ".a {\n  color: #c00; /* ui-allow fixed-color: the brand's own red */\n}\n",
    ]) {
      const { findings, excused } = plain(css(text));
      expect(findings).toEqual([]);
      expect(excused).toMatchObject([
        {
          rule: "fixed-color",
          reason: "the brand's own red",
          lines: [expect.stringMatching(/^color: #c00;/)],
        },
      ]);
    }
  });

  it.each([
    "/* ui-allow fixed-color */",
    "/* ui-allow fixed-color: */",
    "/* ui-allow fixed-color: ok */",
  ])("does not count without a reason: %s", (comment) => {
    const { findings, excused } = plain(css(`.a {\n  ${comment}\n  color: #c00;\n}\n`));
    expect(findings).toHaveLength(1);
    expect(findings[0]!.found).toContain("gives no reason");
    expect(excused).toEqual([]);
  });

  it("takes a reason in Chinese, which needs fewer letters", () => {
    const { findings } = plain(
      css(".a {\n  /* ui-allow fixed-color: 品牌红色 */\n  color: #c00;\n}\n"),
    );
    expect(findings).toEqual([]);
  });

  it("covers a rule or a table it stands over, and nothing after it", () => {
    const { findings, excused } = plain(
      css(`/* ui-allow fixed-color: a printed ticket's colours */\n${RED}${RED}`),
    );
    expect(excused).toMatchObject([{ line: 1, lines: ["color: #c00;"] }]);
    expect(findings.map((f) => f.line)).toEqual([6]);
    const table = scan(
      [
        {
          path: "a.tsx",
          text: `// ui-allow fixed-color: each place keeps its own colour,
// whatever the theme is
const COLORS = {
  a: "#f00",
  b: "#0f0",
};
export const A = ({ k }) => <i style={{ color: COLORS[k] }} />;
`,
        },
      ],
      { surface: "product" },
    );
    expect(table.findings).toEqual([]);
    expect(table.excused).toMatchObject([
      {
        lines: ['a: "#f00",', 'b: "#0f0",'],
        reason: "each place keeps its own colour, whatever the theme is",
      },
    ]);
  });

  it("names its rule: another rule on the same line is still found", () => {
    const { findings } = plain(
      css(".a {\n  /* ui-allow fixed-color: the brand's own red */\n  font: 13px/1 Arial;\n}\n"),
    );
    expect(findings.map((f) => f.rule).sort()).toEqual(["fixed-font", "px-text"]);
  });

  it("is listed as unused when nothing is there to set aside", () => {
    const { unused } = plain(
      css("/* ui-allow fixed-color: the brand's own red */\n.a {\n  color: inherit;\n}\n"),
    );
    expect(unused).toEqual([
      { rule: "fixed-color", path: "ui/style.css", line: 1, reason: "the brand's own red" },
    ]);
  });

  it("is listed as unused when it names no rule", () => {
    const { unused, findings } = plain(
      css("/* ui-allow: the brand's own red */\n.a {\n  color: #f00;\n}\n"),
      { path: "ui/app.js", text: "// What `ui-allow` is for stands in the guide.\n" },
    );
    expect(findings).toHaveLength(1);
    expect(unused).toEqual([
      { rule: "", path: "ui/style.css", line: 1, reason: "the brand's own red" },
    ]);
  });
});

describe("the message", () => {
  const many = Array.from({ length: 60 }, (_, i) => ({
    path: `ui/a-rather-long-folder-name-${i}/style.css`,
    text: `body { background: #fff; font: 11px Arial; min-width: 1200px }
.a { color: #${100 + i}; z-index: 99; transition: all .2s; font-size: 13px }
.a:focus { outline: none } .b { animation: x 1s infinite }`,
  }));

  it("is empty for a clean page, so a good page costs nothing", () => {
    expect(formatFindings(plain(css(".a { color: var(--wb-fg) }")))).toEqual([]);
  });

  it("gives each rule one line, the worst first, and then how to set one aside", () => {
    const lines = formatFindings(
      plain(css(".a { font-size: 13px; color: #c00 }\n.b { color: #0c0 }\n"), {
        path: "ui/index.html",
        text: '<p class="a">Failed</p><p class="b">Sent</p>',
      }),
    );
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(
      /^ui\/style\.css:1,2 — .*\[fixed-color ×2\]\. Write `color: var\(--wb-tone-danger-fg\)` for `color: #c00`, /,
    );
    expect(lines[1]).toMatch(/\[px-text\]\. Write `0\.8125rem`/);
    expect(lines[2]).toContain("ui-allow <rule>: <reason>");
  });

  it("stays within 12 lines and 1,800 characters (some 600 tokens) whatever a page does", () => {
    const lines = formatFindings(plain(...many));
    expect(lines.length).toBeLessThanOrEqual(12);
    expect(lines.join("\n").length).toBeLessThanOrEqual(1800);
    expect(lines[0]).toContain("[fixed-color");
  });

  it("names the command that lists every place whenever it leaves one out", () => {
    const kinds = ["paid", "open", "late"];
    const rules = kinds.map(
      (k) =>
        `.${k} { color: var(--wb-muted) }\n.box-${k} { background: var(--wb-accent); color: var(--wb-accent-fg) }`,
    );
    const words = kinds.map((k) => `<b class="${k}">a</b>`);
    const boxes = kinds.map((k, i) => `<div class="box-${k}">${words[i]}</div>`);
    const lines = formatFindings(
      plain(css(rules.join("\n")), {
        path: "ui/index.html",
        text: [...boxes, ...words].join(""),
      }),
      { all: "check --all" },
    );
    const text = lines.join("\n");
    expect(text).toMatch(/\d more like this/);
    expect(text).toContain("Every place: `check --all`");
  });

  it("names every rule it had no room for", () => {
    const result = plain(...many);
    const text = formatFindings(result, { lines: 4 }).join("\n");
    for (const rule of new Set(result.findings.map((f) => f.rule))) expect(text).toContain(rule);
  });

  it("answers what a command can settle with the command", () => {
    const [line] = formatFindings(plain(css(".a { font-size: 13px }")), { fix: "fix-it ui" });
    expect(line).toContain("Run `fix-it ui`");
  });
});
