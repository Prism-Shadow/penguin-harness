/**
 * The drawing a plugin wears in Settings (library/setting/src/web/lib/plugin-drawings.ts).
 *
 * - Given any plugin that ships (every package under plugins/), it has a drawing of its own, never
 *   the puzzle a stranger's plugin wears, and that drawing is one of the page icons.
 * - Given another author's plugin, it wears the drawing its web half names, else the puzzle, even
 *   where its name is one of ours.
 */
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PAGE_ICONS } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { pluginDrawing } from "@prismshadow/penguin-library-setting/web/lib/plugin-drawings";

const root = fileURLToPath(new URL("../../../plugins/", import.meta.url));
const shipped = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => {
    try {
      const manifest = JSON.parse(readFileSync(`${root}${d.name}/package.json`, "utf8"));
      return [manifest.name as string];
    } catch {
      return [];
    }
  });

describe("a plugin's drawing", () => {
  it("is its own for every plugin that ships", () => {
    expect(shipped.length).toBeGreaterThan(10);
    expect(shipped.filter((pkg) => pluginDrawing(pkg) === "puzzle")).toEqual([]);
    expect(shipped.filter((pkg) => !Object.hasOwn(PAGE_ICONS, pluginDrawing(pkg)))).toEqual([]);
  });

  it("is the one another author's plugin names, else the puzzle", () => {
    expect(pluginDrawing("@acme/backup")).toBe("puzzle");
    expect(pluginDrawing("@acme/backup", "database")).toBe("database");
  });
});
