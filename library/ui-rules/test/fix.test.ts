/** `--fix`: only what needs no judgement, once, and not a byte beside it. */
import { expect, it } from "vitest";
import { applyFixes, scan, type ScanFile, type Surface } from "../src/index.js";

const fix = (file: ScanFile, surface: Surface = "app-tsx") =>
  applyFixes([file], scan([file], { surface }).findings)[0]?.text ?? file.text;

const CSS = `/* 13px stays in a comment */\r
.a{font-size:13px;padding:13px}
.b { font: 600 12px/18px var(--ui-font-ui); color : #c00 ;; }
.c { font-size: clamp(14px, 2vw, 20px)}
@media print { .a { font-size: 11px } }
.d { font-size: 1.5rem }\t`;

it("turns px text into rem and leaves every other byte alone", () => {
  expect(fix({ path: "ui/style.css", text: CSS })).toBe(`/* 13px stays in a comment */\r
.a{font-size:0.8125rem;padding:13px}
.b { font: 600 0.75rem/1.125rem var(--ui-font-ui); color : #c00 ;; }
.c { font-size: clamp(0.875rem, 2vw, 1.25rem)}
@media print { .a { font-size: 11px } }
.d { font-size: 1.5rem }\t`);
});

it("does so in a script and a style attribute", () => {
  expect(fix({ path: "ui/app.js", text: `a.style.fontSize = "13px"; const w = "13px";\n` })).toBe(
    `a.style.fontSize = "0.8125rem"; const w = "13px";\n`,
  );
  expect(
    fix({
      path: "ui/a.tsx",
      text: "const A = () => <b style={{ fontSize: 14, top: 14 }}>14</b>;\n",
    }),
  ).toBe('const A = () => <b style={{ fontSize: "0.875rem", top: 14 }}>14</b>;\n');
  expect(fix({ path: "ui/index.html", text: '<p style="font-size:13px">13px</p>' })).toBe(
    '<p style="font-size:0.8125rem">13px</p>',
  );
});

it("changes nothing the second time", () => {
  const once = fix({ path: "ui/style.css", text: CSS });
  expect(
    applyFixes(
      [{ path: "ui/style.css", text: once }],
      scan([{ path: "ui/style.css", text: once }], { surface: "app-tsx" }).findings,
    ),
  ).toEqual([]);
});

it("leaves a line someone has set aside", () => {
  const text =
    ".a {\n  /* ui-allow px-text: matches the drawing beside it */\n  font-size: 13px;\n}\n";
  expect(fix({ path: "ui/style.css", text })).toBe(text);
});
