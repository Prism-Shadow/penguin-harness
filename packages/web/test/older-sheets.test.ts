/**
 * What the old library's parts are drawn with comes with the plugins built on it, all of it. Its
 * modules import their own sheets, and the app's build leaves those imports out of the page
 * (olderSheetsStayHere in vite.config.ts), so older-plugins.css has to hold them. For a while nobody
 * loaded them, and such a plugin's tables and chat bubbles stood there bare.
 *
 * - older-plugins.css imports each sheet the library's modules import.
 * - Each class, data attribute and highlight that a part of the library writes, and that any sheet of
 *   the library has a rule for, has one in the sheets older-plugins.css brings. The utilities are
 *   older-utilities.css's (stylesheet-sources.test.ts).
 */
import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const LIBRARY = path.resolve(import.meta.dirname, "../../ui/src");
const SHEET = path.resolve(import.meta.dirname, "../src/older-plugins/older-plugins.css");
const uncommented = (file: string) =>
  readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
const named = (file: string, pattern: RegExp) =>
  [...uncommented(file).matchAll(pattern)].map(([, name]) => name!);

/** The sheets `file` brings: itself and what it imports, further down too. */
function sheetsOf(file: string): string[] {
  const from = named(file, /@import\s+"([^"]+\.css)"/g).map((name) =>
    name.startsWith("@prismshadow/penguin-ui/")
      ? path.join(LIBRARY, name.slice("@prismshadow/penguin-ui/".length))
      : path.resolve(path.dirname(file), name),
  );
  return [file, ...from.flatMap(sheetsOf)];
}

/** The modules a plugin gets with `@prismshadow/penguin-ui`: its entry and all it imports. */
function modules(): string[] {
  const found = new Set([path.join(LIBRARY, "index.ts")]);
  for (const file of found)
    for (const name of named(file, /\b(?:from|import|import\()\s*"(\.{1,2}\/[^"]+)"/g)) {
      const base = path.resolve(path.dirname(file), name);
      const module = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]
        .map((end) => base + end)
        .find((at) => /\.tsx?$/.test(at) && existsSync(at));
      if (module !== undefined) found.add(module);
    }
  return [...found];
}

/** What a sheet's rules find an element by, apart from its tag and state. */
const names = (sheets: readonly string[]) =>
  new Set(
    sheets.flatMap((file) => [
      ...named(file, /\.([a-zA-Z_][\w-]*)(?=[^{};]*\{)/g),
      ...named(file, /\[(data-[\w-]+)/g),
      ...named(file, /::highlight\(([\w-]+)\)/g),
    ]),
  );

it("the sheet for older plugins imports each sheet the library's modules import", () => {
  const imported = modules().flatMap((file) =>
    named(file, /^import "(\.{1,2}\/[^"]+\.css)";/gm).map((name) =>
      path.resolve(path.dirname(file), name),
    ),
  );
  expect(imported.length).toBeGreaterThan(5);
  const brought = new Set(sheetsOf(SHEET));
  expect(imported.filter((sheet) => !brought.has(sheet))).toEqual([]);
});

it("each name the library's parts write and its sheets draw has its rule there", () => {
  const all = names(
    globSync("**/*.css", { cwd: LIBRARY })
      // The public sites' own sheets, which the app never had.
      .filter((file) => !/^site[\w-]*\.css$/.test(file))
      .map((file) => path.join(LIBRARY, file)),
  );
  const brought = names(sheetsOf(SHEET));
  const code = modules().map(uncommented).join("\n");
  const written = [...all].filter((name) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(code));
  expect(written).toContain("md-table");
  expect(written).toContain("data-art");
  expect(written.filter((name) => !brought.has(name)).sort()).toEqual([]);
});
