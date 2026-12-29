/**
 * Nothing blurs what is behind it (owner, 2026-12-22): a menu, a panel or a bar is solid, and the
 * page behind a dialog is dimmed. The desktop window's own material is the system's, not a filter.
 *
 * The scan reads all that ships and draws: the app, the shared UI, the kit's components and styles,
 * every plugin and its pages, the domain libraries and the sites. It finds a backdrop filter as a
 * declaration, as a Tailwind class and as an inline style. `EXCEPTIONS` says how many each file may
 * hold and why; a file with fewer than it says fails too, so the list can only shrink.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanSourceRoots } from "../../ui/src/testing/source-roots";
import { REPO_ROOT } from "./helpers/roots";

const EXCEPTIONS: Readonly<Record<string, number>> = {
  // The old library, as the sites and older plugins have it. In the app the sheet that brings it
  // turns every one of these off (older-plugins.css).
  "packages/ui/src/components/shell/launcher/launcher.tsx": 5,
  "packages/ui/src/themes/modern/recipes.css": 4,
  "packages/ui/src/wallpaper.css": 2,
  // The public sites' header, which the owner kept.
  "packages/ui/src/site.css": 1,
  // The components' reference site: its search dialog and a card. Not the app's.
  "packages/docs/references/src/styles/catalog.css": 2,
};

const FILTERS = [
  // A declaration, in a stylesheet, a `style` attribute or an object.
  /(?:^|[\s;{"'])(?:-webkit-)?backdrop-filter["']?\s*:\s*["'`]?(?!none\b)[\w$(-]/gm,
  /setProperty\(\s*["'`](?:-webkit-)?backdrop-filter["'`]\s*,\s*["'`]?(?!none\b)/g,
  // A Tailwind class, as `backdrop-blur-md` or `[backdrop-filter:blur(4px)]`.
  /backdrop-(?:blur|saturate|brightness|contrast|opacity|grayscale|hue-rotate|invert|sepia)(?!-none)\b/g,
  /backdrop-filter-?[[(]|\[(?:-webkit-)?backdrop-filter:/g,
  // An inline style, as an object's key or an assignment.
  /(?:Webkit|webkit)?[bB]ackdropFilter["']?\s*(?::|=(?!=))\s*["'`]?(?!none\b)[\w$(]/g,
];

/** Comments out, line breaks kept: a comment may name what the code may not do. A glob in a string
    (`src/**\/*.css`) opens none. */
const code = (text: string) =>
  text
    .replace(/(?<![^\s{}(,;:])\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ""))
    .replace(/^\s*\/\/.*$/gm, "");

function filtersIn(text: string): string[] {
  const source = code(text);
  const lines = new Map<number, string>();
  for (const pattern of FILTERS)
    for (const match of source.matchAll(pattern)) {
      const at = source.indexOf(match[0].trim(), match.index);
      const line = source.slice(0, at).split("\n").length;
      lines.set(line, source.split("\n")[line - 1]!.trim().slice(0, 120));
    }
  return [...lines].sort(([a], [b]) => a - b).map(([line, found]) => `${line}: ${found}`);
}

/** Every package's, plugin's and library's folder; tests and tools draw nothing a person sees. */
const roots = Object.fromEntries(
  ["packages", "plugins", "library"].flatMap((group) =>
    readdirSync(join(REPO_ROOT, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap(({ name }) =>
        ["src", "public", "workbenches", "references/src"]
          .map((dir) => `${group}/${name}/${dir}`)
          .filter((dir) => existsSync(join(REPO_ROOT, dir)))
          .map((dir) => [dir, join(REPO_ROOT, dir)] as const),
      ),
  ),
);

describe("no backdrop filter", () => {
  it("is in nothing that ships", () => {
    const scan = scanSourceRoots(roots, {
      repoRoot: REPO_ROOT,
      extensions: [".css", ".ts", ".tsx", ".js", ".mjs", ".jsx", ".html"],
    });
    const scanned = new Set(scan.files.map((file) => file.id));
    // The places a menu, a page or a plugin's page gets its look from.
    for (const id of [
      "packages/kit/src/components/popover.tsx",
      "packages/kit/src/styles/layout.css",
      "packages/kit/src/styles/style-penguin.css",
      "packages/web/public/workbench-ui.css",
      "plugins/use-bento-slides/workbenches/slides/ui/editor-look.ts",
      "library/session/src/web/dock/dock-drag.tsx",
    ])
      expect(scanned.has(id), `${id} is not scanned`).toBe(true);

    const found = scan.files.flatMap((file) => {
      const hits = filtersIn(file.text);
      return hits.length === (EXCEPTIONS[file.id] ?? 0) ? [] : [`${file.id} ${hits.join(" | ")}`];
    });
    expect(found).toEqual([]);
  });
});
