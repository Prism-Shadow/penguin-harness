/** An answer done as it says leaves a page that can be moved through, read and run. */
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { formatFindings, scan, type ScanFile, type Surface } from "../src/index.js";

const css = (text: string): ScanFile => ({ path: "ui/style.css", text });

describe("the way to set a false alarm aside", () => {
  const hint = (file: ScanFile, surface: Surface) =>
    formatFindings(scan([file], { surface })).at(-1)!;
  const written = (form: string, rule: string) =>
    form.replace("<rule>", rule).replace("<reason>", "the partner's logo asks for it");
  const forms = (text: string) =>
    [...text.matchAll(/`([^`]*ui-allow <rule>: <reason>[^`]*)`/g)].map((m) => m[1]!);

  it("is a comment where it is needed: in a page", () => {
    const line = '<img src="a.png">';
    const [form] = forms(
      hint({ path: "index.html", text: `<main>\n${line}\n</main>` }, "standalone"),
    );
    const text = `<main>\n${written(form!, "image-alt")}\n${line}\n</main>`;
    expect(form).toMatch(/^<!--/);
    expect(scan([{ path: "index.html", text }], { surface: "standalone" }).findings).toEqual([]);
  });

  it("is a comment where it is needed: between tags and in code of a TSX file", () => {
    const line = '<img src="a.png" />';
    const page = (above: string) => ({
      path: "a.tsx",
      text: `const A = () => (\n  <p>\n    ${above}\n    ${line}\n  </p>\n);`,
    });
    const shown = forms(hint(page(""), "app-tsx"));
    const between = shown.find((form) => form.startsWith("{"))!;
    expect(scan([page(written(between, "image-alt"))], { surface: "app-tsx" }).findings).toEqual(
      [],
    );
  });

  it("is a comment where it is needed: in a stylesheet", () => {
    const [form] = forms(hint(css(".a { color: red }"), "app-plain"));
    expect(form).toBe("/* ui-allow <rule>: <reason> */");
  });
});

it.each([
  [
    "app-tsx",
    "ui/app.tsx",
    `const RED = { color: "#c00" };
export const A = ({ on, error }) => (
  <main style={{ fontSize: 13 }}>
    <img src="a.png" />
    <img
      src="b.png"
      style={{ color: "#c00" }}
    />
    {on && (
      <img src="c.png" />
    )}
    <p>{error.message}</p>
    <button
      onClick={() => {
        alert("Done");
      }}
    >
      Go
    </button>
    {on ? <img src="d.png" /> : <b style={RED}>x</b>}
  </main>
);
export const B = () => {
  return <img src="e.png" />;
};
`,
  ],
  [
    "app-plain",
    "ui/index.html",
    `<style>
  .a { font-size: 13px }
</style>
<main>
  <img src="a.png">
  <img
    src="b.png"
    style="color: #c00"
  >
</main>
<script>
  box.innerHTML = \`
    <img src="c.png">
  \`;
  alert("Done");
</script>
`,
  ],
] as const)(
  "shows for every place a comment that is code there and sets it aside: %s",
  (surface, path, text) => {
    const { findings } = scan([{ path, text }], { surface });
    expect(findings.length).toBeGreaterThan(5);
    for (const f of findings) {
      const lines = text.split("\n");
      // Above the whole tag, which may start some lines before.
      let at = f.line - 1;
      while (/^\s*[\w-]+=/.test(lines[at]!)) at--;
      const said = `ui-allow ${f.rule}: the partner's own page asks for it`;
      lines.splice(
        at,
        0,
        { code: `/* ${said} */`, html: `<!-- ${said} -->`, jsx: `{/* ${said} */}` }[f.comment],
      );
      const next = lines.join("\n");
      const place = `${f.line}: ${f.rule} ${f.found}`;
      expect(scan([{ path, text: next }], { surface }).findings.length, place).toBeLessThan(
        findings.length,
      );
      if (!path.endsWith(".tsx")) continue;
      const { diagnostics } = ts.transpileModule(next, {
        fileName: path,
        reportDiagnostics: true,
        compilerOptions: { jsx: ts.JsxEmit.Preserve },
      });
      expect(diagnostics, place).toEqual([]);
      // A comment that shows on the page is text there.
      expect(next, place).not.toMatch(/>\s*\/\* ui-allow/);
    }
  },
);

it("prints no control characters for what a page computes", () => {
  const file = {
    path: "ui/app.tsx",
    text: 'const A = ({ face }) => <p style={{ fontFamily: `"${face.family}"` }}>Aa</p>;',
  };
  const text = formatFindings(scan([file], { surface: "app-tsx" })).join("\n");
  expect(text).toContain("fixed-font");
  // eslint-disable-next-line no-control-regex
  expect(text).not.toMatch(/[\u0000-\u0008]/);
});

it("says how to see every place when a message leaves some out", () => {
  const text = Array.from({ length: 30 }, (_, i) => `.a${i} { color: #333 }`).join("\n");
  const lines = formatFindings(scan([css(text)], { surface: "app-plain" }), {
    all: "ui-rules ui --all",
  });
  expect(lines.join("\n")).toContain("`ui-rules ui --all`");
});
