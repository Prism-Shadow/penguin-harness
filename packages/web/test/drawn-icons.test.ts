/**
 * The build leaves out of each Kubai line icon what the app never draws (scripts/drawn-icons.ts). For every
 * icon of the package the drawing stays the same, in each stroke the app uses.
 */
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { drawnLineIcon } from "../scripts/drawn-icons";
// @ts-expect-error plain JavaScript, as the package it stands in for
import { animate, lineIconMarkup } from "../src/lib/kubai-runtime.js";
import { KUBAI_STROKE } from "../src/lib/kubai-size";

const react = createRequire(import.meta.url).resolve("kubai-icons-react/package.json");
const dist = path.join(
  path.dirname(createRequire(react).resolve("kubai-icons/package.json")),
  "dist",
);
const files = (dir: string) => readdirSync(path.join(dist, dir)).filter((f) => f.endsWith(".js"));

/** The icon a module makes, with its imports from the package's own files. */
async function iconOf(code: string, dir: string): Promise<{ markup: string }> {
  const absolute = code.replace(
    /from'(\.[^']+)'/g,
    (_, file: string) => `from'file://${path.join(dist, dir, file)}'`,
  );
  const url = `data:text/javascript;base64,${Buffer.from(absolute).toString("base64")}`;
  return ((await import(/* @vite-ignore */ url)) as { default: { markup: string } }).default;
}

describe("an icon without what the app never draws", () => {
  it("is the same line drawing, in each stroke", async () => {
    const names = files("line/icons");
    expect(names.length).toBeGreaterThan(500);
    let before = 0;
    let after = 0;
    for (const name of names) {
      const code = readFileSync(path.join(dist, "line/icons", name), "utf8");
      const drawn = drawnLineIcon(code);
      before += code.length;
      after += drawn.length;
      const [whole, less] = [await iconOf(code, "line/icons"), await iconOf(drawn, "line/icons")];
      for (const strokeWidth of [undefined, KUBAI_STROKE, 1.5, 1.75, 2])
        expect(lineIconMarkup(less, { strokeWidth }), `${name} ${strokeWidth}`).toBe(
          lineIconMarkup(whole, { strokeWidth }),
        );
    }
    expect(after).toBeLessThan(before * 0.45);
  });

  it("says so when it is asked for a part that is left out", async () => {
    const icon = await iconOf(
      readFileSync(path.join(dist, "line/icons/settings.js"), "utf8"),
      "line/icons",
    );
    expect(() => lineIconMarkup(icon, { variant: "fill" })).toThrow("drawn-icons.ts");
    expect(() => lineIconMarkup(icon, { strokeWidth: 2.5 })).toThrow("drawn-icons.ts");
    const svg = { setAttribute: () => {} };
    expect(() => animate(svg, icon, {}).hover(true)).toThrow("drawn-icons.ts");
  });
});
