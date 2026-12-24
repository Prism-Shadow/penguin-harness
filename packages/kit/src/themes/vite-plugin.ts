/**
 * `penguinThemes()` — the Vite plugin that puts beside a build what the themes owe it:
 *
 * - the bundled fonts' licence texts (`src/fonts/LICENSES/*.txt`) as `fonts-licenses/<name>.txt`;
 * - the built-in packs' sources as `themes/<id>/<file>`, so a server can export a built-in pack, the
 *   way a person starts one of their own, from the very build it serves. The fonts are already in
 *   the bundle as hashed assets wherever a stylesheet names them, so `themes/<id>/fonts.json` maps
 *   each `fonts/<path>` of the pack to the asset that carries it (a font no stylesheet names is
 *   copied under the pack). `/api/themes/:id/export` reads them there; the page loads none.
 *
 * A Vite config imports it by relative path. Structural types only, so the kit needs no `vite`.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The slice of Rollup's plugin context the plugin uses. */
export interface ThemesEmitContext {
  emitFile(file: { type: "asset"; fileName: string; source: string | Uint8Array }): string;
}

/** The slice of an output bundle entry the plugin reads: which source files an asset came from. */
export interface ThemesBundleEntry {
  type: string;
  fileName: string;
  originalFileNames?: readonly string[];
}

/** Where the emitted licence texts land in a consumer's dist. */
export const FONT_LICENSES_DIR = "fonts-licenses";

/** The licence texts in `src/fonts/LICENSES/`, `{ fileName, source }` per font, sorted by file name. */
export function fontLicenseAssets(): { fileName: string; source: string }[] {
  const dir = new URL("../fonts/LICENSES/", import.meta.url);
  return readdirSync(dir)
    .filter((file) => file.endsWith(".txt"))
    .sort()
    .map((file) => ({
      fileName: `${FONT_LICENSES_DIR}/${file}`,
      source: readFileSync(new URL(file, dir), "utf8"),
    }));
}

/** Where the built-in theme packs' sources land in a consumer's dist. */
export const THEME_PACKS_DIR = "themes";

/** `src/themes/`, whose folders holding a `pack.json` are the built-in packs. */
export const builtinThemesDir = (): string => fileURLToPath(new URL("./", import.meta.url));

/** The built-in packs' ids: the folders of `themesDir` that hold a `pack.json`, sorted. */
export function builtinPackIds(themesDir: string = builtinThemesDir()): string[] {
  return readdirSync(themesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(themesDir, entry.name, "pack.json")))
    .map((entry) => entry.name)
    .sort();
}

/** Every file of a pack folder by its `/`-separated path in the folder, in path order. */
export function packFolderFiles(packDir: string): Map<string, Uint8Array> {
  const files = readdirSync(packDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => [relative(packDir, path).split("\\").join("/"), path] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return new Map(files.map(([rel, path]) => [rel, readFileSync(path)]));
}

/**
 * The built-in packs' sources as dist assets, with each pack's `fonts.json`: a font the bundle
 * already carries as `assets/…` (an asset whose original file is that font, relative to `root`)
 * is mapped to it, any other is copied under the pack.
 */
export function themePackAssets(
  root: string,
  bundle: Record<string, ThemesBundleEntry>,
  themesDir: string = builtinThemesDir(),
): { fileName: string; source: Uint8Array | string }[] {
  const emittedFrom = new Map<string, string>();
  for (const entry of Object.values(bundle)) {
    if (entry.type !== "asset") continue;
    for (const original of entry.originalFileNames ?? []) {
      emittedFrom.set(resolve(root, original), entry.fileName);
    }
  }
  const out: { fileName: string; source: Uint8Array | string }[] = [];
  for (const id of builtinPackIds(themesDir)) {
    const packDir = join(themesDir, id);
    const fonts: Record<string, string> = {};
    for (const [rel, source] of packFolderFiles(packDir)) {
      const fileName = `${THEME_PACKS_DIR}/${id}/${rel}`;
      if (rel.startsWith("fonts/")) {
        const emitted = emittedFrom.get(resolve(packDir, rel));
        fonts[rel] = emitted ?? fileName;
        if (emitted !== undefined) continue;
      }
      out.push({ fileName, source });
    }
    out.push({
      fileName: `${THEME_PACKS_DIR}/${id}/fonts.json`,
      source: `${JSON.stringify(fonts, null, 2)}\n`,
    });
  }
  return out;
}

export function penguinThemes() {
  let root = process.cwd();
  return {
    name: "penguin:themes",
    // Build only: the dev server serves no dist.
    apply: "build" as const,
    configResolved(config: { root: string }) {
      // Vite names an asset's original file relative to the project root.
      root = config.root;
    },
    generateBundle(
      this: ThemesEmitContext,
      _options: unknown,
      bundle: Record<string, ThemesBundleEntry>,
    ) {
      for (const asset of [...fontLicenseAssets(), ...themePackAssets(root, bundle)]) {
        this.emitFile({ type: "asset", ...asset });
      }
    },
  };
}
