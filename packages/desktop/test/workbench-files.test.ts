/**
 * Every file of a shipped workbench reaches the packed app (build/workbench-files.cjs).
 *
 * - Given an app from which electron-builder left out a workbench's declaration and changed its
 *   package.json, then both are laid in as they are here, wherever plugin packages lie, and nothing
 *   outside `workbenches/` is touched.
 * - Given a package the app doesn't carry, then nothing of it is laid in.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";

const { completeWorkbenches, unlikeWorkbenchFiles } = createRequire(import.meta.url)(
  "../build/workbench-files.cjs",
) as Record<
  "completeWorkbenches" | "unlikeWorkbenchFiles",
  (app: string, desktop: string) => string[]
>;

let root = "";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function write(dir: string, files: Record<string, string>) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, dir, rel), text);
  }
}

it("lays into the app what electron-builder left out of its workbenches or changed", () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "workbench-files-"));
  const slides = "node_modules/@penguinharness/slides";
  const rsi = "dist/release-library/rsi";
  write("desktop", {
    [`${slides}/index.d.ts`]: "types of the package",
    [`${slides}/workbenches/slides/ui/deck.js`]: "deck",
    [`${slides}/workbenches/slides/ui/deck.d.ts`]: "types of the deck",
    [`${slides}/workbenches/slides/package.json`]: '{ "name": "slides", "keywords": [] }',
    [`${rsi}/workbenches/rsi/ui/chart.d.ts`]: "types of the chart",
    "node_modules/@penguinharness/unshipped/workbenches/one/index.ts": "one",
  });
  write("app", {
    [`${slides}/workbenches/slides/ui/deck.js`]: "deck",
    [`${slides}/workbenches/slides/package.json`]: '{ "name": "slides" }',
    [`${rsi}/workbenches/rsi/index.ts`]: "rsi",
  });
  const [app, desktop] = [path.join(root, "app"), path.join(root, "desktop")];
  const laid = [
    `${slides}/workbenches/slides/package.json`,
    `${slides}/workbenches/slides/ui/deck.d.ts`,
    `${rsi}/workbenches/rsi/ui/chart.d.ts`,
  ].map((file) => path.normalize(file));
  expect(completeWorkbenches(app, desktop)).toEqual(laid);
  for (const file of laid) {
    expect(fs.readFileSync(path.join(app, file))).toEqual(
      fs.readFileSync(path.join(desktop, file)),
    );
  }
  expect(unlikeWorkbenchFiles(app, desktop)).toEqual([]);
  expect(fs.existsSync(path.join(app, slides, "index.d.ts"))).toBe(false);
  expect(fs.existsSync(path.join(app, "node_modules/@penguinharness/unshipped"))).toBe(false);
});
