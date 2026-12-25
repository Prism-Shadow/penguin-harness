/**
 * The old component library is taken from in one folder only (src/older-plugins), and that folder
 * only by the files that hand something to the plugins built against it. So a screen can't come
 * back to the old library, neither straight nor through the folder.
 */
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const FOLDER = "packages/web/src/older-plugins/";
/** What a static, dynamic or bare import names. */
const IMPORTED = /(?:\bfrom|\bimport|\bimport\()\s*["']([^"']+)["']/g;

const files = globSync(
  ["packages/web/src/**/*.{ts,tsx}", "{library,plugins}/*/src/**/*.{ts,tsx}"],
  {
    cwd: ROOT,
  },
).filter((file) => !file.startsWith(FOLDER));
const importing = (name: RegExp) =>
  files
    // The rules that find such an import hold examples of one.
    .filter((file) => !file.startsWith("library/ui-rules/"))
    .filter((file) =>
      [...readFileSync(path.join(ROOT, file), "utf8").matchAll(IMPORTED)].some(([, from]) =>
        name.test(from!),
      ),
    )
    .sort();

it("takes from the old library in no other place", () => {
  expect(files.length).toBeGreaterThan(1000);
  expect(importing(/^@prismshadow\/penguin-ui(\/|$)/)).toEqual([]);
});

it("hands the folder's parts to nobody else", () => {
  expect(importing(/(^|\/)older-plugins(\/|$)/)).toEqual([
    "packages/web/src/app.tsx",
    "packages/web/src/lib/esc-layers.ts",
    "packages/web/src/lib/frame-unsaved.ts",
    "packages/web/src/lib/unsaved/navigation-guard.tsx",
    "packages/web/src/lib/unsaved/unsaved-prompt.tsx",
    "packages/web/src/lib/use-runtime-languages.ts",
    "packages/web/src/state/locale.tsx",
    "packages/web/src/web-app/runtime-plugins.tsx",
  ]);
});
