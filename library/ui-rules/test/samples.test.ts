import { describe, expect, it } from "vitest";
import { sampleOf, samples } from "../src/samples.js";

const lineOf = (text: string, part: string) => text.slice(0, text.indexOf(part)).split("\n").length;

describe("the screens inside another file", () => {
  it("takes each block of code out of a guide, at its own line", () => {
    const text =
      "# Guide\n\n```tsx\n<Card />\n```\n\n```bash\nls\n```\n\n```css\n.a { color: red }\n```\n";
    const found = samples({ path: "a/SKILL.md", text });
    expect(found.map((f) => f.path)).toEqual(["a/SKILL.md#1.tsx", "a/SKILL.md#2.css"]);
    expect(found.map((f) => f.text.trim())).toEqual(["<Card />", ".a { color: red }"]);
    expect(lineOf(found[0]!.text, "<Card")).toBe(4);
    expect(lineOf(found[1]!.text, ".a")).toBe(12);
  });

  it("reads an MDX page's own tags with its imports, not its `code`", () => {
    const text =
      '---\ntitle: A\n---\n\nimport { Card } from "kit"\n\nUse `<b>`:\n\n<Card>It\'s</Card>\n';
    const [page, ...more] = samples({ path: "a.mdx", text });
    expect(more).toEqual([]);
    expect(page!.text).toMatch(/^import \{ Card \} from "kit"/);
    expect(page!.text).not.toContain("<b>");
    expect(lineOf(page!.text, "<Card>")).toBe(9);
  });

  it("takes a whole HTML page out of a script's string", () => {
    const text =
      "const a = 1;\nexport const page = `<!doctype html>\n<html><body>${a}</body></html>`;\n";
    const found = samples({ path: "server/page.ts", text });
    expect(found.map((f) => f.path)).toEqual(["server/page.ts#1.html"]);
    expect(found[0]!.text).not.toContain("const a");
    expect(lineOf(found[0]!.text, "<html>")).toBe(3);
  });

  it("knows the file a sample was taken from", () => {
    expect(["a/SKILL.md#2.css", "a/b.tsx"].map(sampleOf)).toEqual(["a/SKILL.md", "a/b.tsx"]);
  });
});
