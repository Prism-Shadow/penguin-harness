/** An answer done as it says leaves a page that can be moved through, read and run. */
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { applyFixes, formatFindings, scan, type ScanFile, type Surface } from "../src/index.js";

const css = (text: string): ScanFile => ({ path: "ui/style.css", text });
const answers = (file: ScanFile, surface: Surface, rule: string) =>
  scan([file], { surface, rules: [rule] }).findings.map((f) => f.write ?? f.todo);

describe("the other answers", () => {
  const FADE =
    ".card { opacity: 0; animation: rise 0.5s forwards }\n@keyframes rise { to { opacity: 1 } }";

  it("stop motion without leaving what fades in unseen", () => {
    for (const surface of ["standalone", "app-tsx"] as const) {
      const { findings } = scan([css(FADE)], { surface, rules: ["reduced-motion"] });
      const line = formatFindings({ ...scan([css(FADE)], { surface }), findings }).join("\n");
      expect(line).not.toMatch(/animation: none/);
      const rule = /`(@media \(prefers-reduced-motion: reduce\).*?\} \})`/.exec(line)![1]!;
      expect(rule).toMatch(/animation-duration: 0\.01ms !important/);
      expect(
        scan([css(`${FADE}\n${rule}`)], { surface, rules: ["reduced-motion"] }).findings,
      ).toEqual([]);
    }
  });

  it("keep the old time beside a duration variable a page may not have", () => {
    const text = ".a { transition: opacity 300ms }";
    expect(answers(css(text), "app-plain", "fixed-duration")).toEqual([
      "var(--ui-dur-slow, 300ms)",
    ]);
  });

  it("keep a row a row, a list item a list item and a shape a shape", () => {
    const write = (tag: string) =>
      answers(
        { path: "ui/index.html", text: `<${tag} onclick="open()">Reports</${tag}>` },
        "app-plain",
        "clickable-box",
      )[0];
    expect(write("div")).toBe('<button type="button">');
    expect(write("tr")).toMatch(/cell/);
    expect(write("li")).toMatch(/inside/);
    const [shape] = answers(
      { path: "ui/index.html", text: '<svg><g onclick="open()"><path d="M0 0" /></g></svg>' },
      "app-plain",
      "clickable-box",
    );
    expect(shape).toMatch(/role="button" tabindex="0"/);
  });

  it("send a clicked box in components to the component the next scan accepts", () => {
    const page = (inner: string): ScanFile => ({
      path: "ui/app.tsx",
      text: `export const A = () => ${inner};`,
    });
    for (const surface of ["app-tsx", "product"] as const) {
      const { findings } = scan([page("<div onClick={open}>Reports</div>")], { surface });
      expect(findings[0]!.write).toMatch(/^<Button/);
    }
  });

  it("do not put one app's sentence into another", () => {
    for (const surface of ["app-plain", "app-tsx", "standalone"] as const) {
      const file = {
        path: "ui/app.js",
        text: "try { a() } catch (e) { out.textContent = e.message }",
      };
      const text = formatFindings(scan([file], { surface })).join("\n");
      expect(text).not.toMatch(/ticket|form could/);
      expect(text).toMatch(/<what>/);
    }
  });

  it("do not call a size in rem one in px", () => {
    const file = { path: "a.tsx", text: 'const A = () => <p className="text-[0.8rem]">x</p>;' };
    const [line] = formatFindings(scan([file], { surface: "product" }));
    expect(line).toContain("px-text");
    expect(line).not.toMatch(/sized in px/);
  });

  it("do not offer a description that passes when it is copied", () => {
    const image = (alt: string): ScanFile => ({
      path: "index.html",
      text: `<img src="a.png"${alt}>`,
    });
    const line = formatFindings(scan([image("")], { surface: "standalone" }))[0]!;
    const copied = /`(alt="[^"]+")`/.exec(line)![1]!;
    expect(scan([image(` ${copied}`)], { surface: "standalone" }).findings).toHaveLength(1);
  });

  it("say one thing about a page's own background", () => {
    const { findings } = scan([css("body { background: #fff }")], { surface: "app-plain" });
    expect(findings.map((f) => f.rule)).toEqual(["page-background"]);
  });
});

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

describe("--fix leaves code that runs", () => {
  const fix = (text: string, path = "ui/app.tsx", surface: Surface = "app-tsx") => {
    const file = { path, text };
    const { findings } = scan([file], { surface, rules: ["px-text"] });
    return { found: findings.length, text: applyFixes([file], findings)[0]?.text ?? text };
  };

  it.each([
    "const SIZES = { sm: 20 };\nconst A = ({ size }) => <i style={{ width: SIZES[size], fontSize: Math.round(SIZES[size] * 0.45) }} />;",
    "const SIZES = { sm: 20 };\nconst A = ({ size }) => <i style={{ width: SIZES[size], fontSize: SIZES[size] }} />;",
    "const style = { fontSize: 13 };\nconst row = style.fontSize * 2;\nconst A = () => <i style={style} />;",
    'const probe = { fontSize: 14 };\nruler.style.font = probe.fontSize + "px sans-serif";\nconst A = () => <i style={probe} />;',
    "export const SIZES = { sm: 13 };\nconst A = ({ size }) => <i style={{ fontSize: SIZES[size] }} />;",
  ])("reports a number that is also used in a sum, and leaves it: %s", (text) => {
    expect(fix(text)).toEqual({ found: expect.any(Number), text });
  });

  it("leaves a size a script reads back", () => {
    const text = 'a.style.fontSize = "13px";\nconst n = parseFloat(a.style.fontSize) + 1;';
    expect(fix(text, "ui/app.js", "app-plain")).toEqual({ found: 1, text });
  });

  it("changes a table whose every use is a font size", () => {
    const text =
      "const SIZES = { sm: 12, lg: 20 };\nconst A = ({ size }) => <i style={{ fontSize: SIZES[size] }} />;";
    expect(fix(text).text).toContain('{ sm: "0.75rem", lg: "1.25rem" }');
  });

  it.each(["--text-gap: 8px", "--text-shadow: 0 1px 3px #0003", "--text-width: 640px"])(
    "does not take %s for a font size",
    (declaration) => {
      const { findings } = scan([css(`:root { ${declaration} }`)], {
        surface: "app-plain",
        rules: ["px-text", "small-text"],
      });
      expect(findings).toEqual([]);
    },
  );
});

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
