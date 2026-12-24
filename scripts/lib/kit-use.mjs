/**
 * What the app's screens draw by hand, read once for the scan (scripts/scan-kit-use.mjs) and for
 * the limits of the UI rules (scripts/check-ui-rules.mjs).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tsImport } from "tsx/esm/api";

const here = resolve(import.meta.dirname, "../..");
const { HAND_KINDS, kitUse } = await tsImport(
  join(here, "library/ui-rules/src/kit-use.ts"),
  import.meta.url,
);
export { HAND_KINDS };

/** One result per group of screens of the checkout at `root`. */
export function readKitUse(root = here) {
  const TEST = /(^|\/)(test|tests|__tests__|fixtures|testing)\/|\.(test|spec)\.\w+$/;
  const listed = execFileSync(
    "git",
    [
      "ls-files",
      "--deduplicate",
      "--cached",
      "--others",
      "--exclude-standard",
      "packages/web/src",
      "packages/kit/src",
      "packages/kit-site/src/blocks",
      "packages/kit-site/src/examples",
      "packages/ui/src",
      "library",
      "plugins",
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
    .split("\n")
    .filter(
      (path) =>
        /\.(tsx?|css|m?js|html)$/.test(path) && !TEST.test(path) && existsSync(join(root, path)),
    );
  const read = (path) => ({ path, text: readFileSync(join(root, path), "utf8") });

  /** A library as its own sources show it: what it exports, and the names of its parts. */
  function libraryOf(from, folder) {
    const own = listed.filter((path) => path.startsWith(folder)).map(read);
    const components = new Set();
    const slots = new Set();
    for (const { text } of own) {
      for (const m of text.matchAll(/^export\s*\{([^}]*)\}/gms))
        for (const one of m[1].split(",")) {
          const name = one
            .trim()
            .split(/\s+as\s+/)
            .at(-1);
          if (/^[A-Z][a-z]\w*$/.test(name)) components.add(name);
        }
      for (const m of text.matchAll(/^export\s+(?:function|const)\s+([A-Z][a-z]\w*)/gm))
        components.add(m[1]);
      for (const m of text.matchAll(/data-slot["']?[=:]\s*["']([\w-]+)["']/g)) slots.add(m[1]);
    }
    return { from, components, slots };
  }

  const PRODUCT = /^(packages\/web\/src|(library|plugins)\/[^/]+\/src\/web)\//;
  const PAGE = /^plugins\/[^/]+\/workbenches\/[^/]+\/ui\//;
  const SAMPLE = /^packages\/kit-site\/src\/(blocks|examples)\//;
  const kit = libraryOf("@prismshadow/penguin-kit", "packages/kit/src/");
  const groups = [
    {
      name: "Web App, on penguin-kit",
      surface: "product",
      files: listed.filter((p) => PRODUCT.test(p)),
      library: kit,
    },
    {
      name: "The kit site's blocks and examples, which screens start from",
      surface: "product",
      files: listed.filter((p) => SAMPLE.test(p)),
      library: kit,
    },
    {
      name: "Workbench pages, on penguin-ui",
      surface: "app-tsx",
      files: listed.filter((p) => PAGE.test(p)),
      library: libraryOf("@prismshadow/penguin-ui", "packages/ui/src/"),
    },
  ];
  return groups.map(({ name, surface, files, library }) => ({
    name,
    ...kitUse(files.map(read), library, surface),
  }));
}

/** The places of each file without a reason, by kind: `{ "library/…/a.tsx": { box: 2 } }`. */
export function openHands(results) {
  const open = {};
  for (const hand of results.flatMap((r) => r.hands)) {
    if (hand.reason !== undefined) continue;
    const kinds = (open[hand.path] ??= {});
    kinds[hand.kind] = (kinds[hand.kind] ?? 0) + 1;
  }
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  return sorted(Object.fromEntries(Object.entries(open).map(([p, kinds]) => [p, sorted(kinds)])));
}
