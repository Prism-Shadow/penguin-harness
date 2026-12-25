/**
 * The old library's modules import their own sheets. The app's build leaves those imports out of the
 * page (olderSheetsStayHere in vite.config.ts), so older-plugins.css has to hold every one of them:
 * one it lacks would be missing from the plugins built with that library.
 */
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const LIBRARY = path.resolve(import.meta.dirname, "../../ui/src");
const SHEET = path.resolve(import.meta.dirname, "../src/older-plugins/older-plugins.css");
const named = (file: string, pattern: RegExp) =>
  [...readFileSync(file, "utf8").matchAll(pattern)].map(([, name]) =>
    path.relative(LIBRARY, path.resolve(path.dirname(file), name!)),
  );

it("the sheet for older plugins holds each sheet the library's modules import", () => {
  const imported = globSync("**/*.{ts,tsx}", { cwd: LIBRARY }).flatMap((file) =>
    named(path.join(LIBRARY, file), /^import "(\.{1,2}\/[^"]+\.css)";/gm),
  );
  expect(imported.length).toBeGreaterThan(5);
  expect(named(SHEET, /^@import "(\.{2}\/[^"]+\.css)";/gm).sort()).toEqual(
    [...new Set(imported)].sort(),
  );
});
