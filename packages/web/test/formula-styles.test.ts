/**
 * KaTeX writes each formula twice: typeset, and as MathML that only its style sheet keeps out of
 * sight. So a file that has KaTeX write formulas brings the sheet itself. Another module's import of
 * it is no safety: when that import went, every reply showed its formulas twice
 * (e2e/formula-fits.spec.mjs looks at the replies, the file preview and a plugin's page).
 */
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const KATEX = /(?:\bfrom|\bimport\()\s*["'](?:rehype-)?katex["']/;
const SHEET = /\bimport\b\(?\s*["'](?:katex\/dist\/katex\.min\.css|[^"']*\/formula-styles)["']/;

it("a file that has KaTeX write formulas brings KaTeX's sheet", () => {
  const files = globSync(
    ["packages/{web,kit}/src/**/*.{ts,tsx}", "{library,plugins}/*/src/**/*.{ts,tsx}"],
    { cwd: ROOT },
  ).filter((file) => KATEX.test(read(file)));
  expect(files.sort()).toEqual([
    "packages/kit/src/components/math-formula.tsx",
    "packages/web/src/lib/markdown/markdown-plugins.ts",
  ]);
  expect(files.filter((file) => !SHEET.test(read(file)))).toEqual([]);
  expect(read("packages/kit/src/lib/formula-styles.ts")).toMatch(SHEET);
});
