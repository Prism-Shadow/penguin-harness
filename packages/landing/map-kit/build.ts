/**
 * Builds `map-kit.mjs`, one script without dependencies: first the viewer, from the same components
 * as this site's own Harness Map, then the script around it. In the viewer the modules that say
 * something of PenguinHarness have others in their place, which read the page's own data.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import type { Plugin, Rollup } from "vite";
import type { Viewer } from "./src/html";

const KIT = dirname(fileURLToPath(import.meta.url));
const LANDING = join(KIT, "..");

const DATA = { "virtual:harness-map": "canvas", "virtual:harness-map/parts": "parts" } as const;
const VIEWER = "virtual:map-kit/viewer";

/** A module of this site -> the one in its place. */
const INSTEAD = new Map([
  [join(LANDING, "src/lib/strings.ts"), join(KIT, "viewer/strings.ts")],
  [join(LANDING, "../docs/map/src/walk-prompt.ts"), join(KIT, "viewer/walk-prompt.ts")],
]);

/** The icons of themes that no site has, which the site's stylesheet hides. */
const WITHOUT = new Map([
  [
    join(LANDING, "../ui/src/components/icons/sets/octicons.ts"),
    "export const OCTICONS = {}, OCTICONS_FILLED = {};",
  ],
  [
    join(LANDING, "../ui/src/components/icons/sets/pixel.ts"),
    'export const PIXEL_ICONS = {}, PIXEL_ICONS_FILLED = {}, pixelPath = () => "";',
  ],
]);

const readersProject = (): Plugin => ({
  name: "map-kit:readers-project",
  enforce: "pre",
  async resolveId(id, importer, options) {
    if (id in DATA) return `\0${id}`;
    const found = await this.resolve(id, importer, { ...options, skipSelf: true });
    return (found && INSTEAD.get(found.id)) ?? found;
  },
  load(id) {
    const without = WITHOUT.get(id);
    if (without) return without;
    const part = DATA[id.slice(1) as keyof typeof DATA];
    if (!id.startsWith("\0") || !part) return null;
    const from = JSON.stringify(join(KIT, "viewer/page-data.ts"));
    return `import { page } from ${from};\nexport default page.${part};`;
  },
});

const shared = { root: KIT, configFile: false, logLevel: "warn", publicDir: false } as const;

const outputOf = (result: Awaited<ReturnType<typeof build>>) =>
  (result as Rollup.RollupOutput).output;

async function buildViewer(): Promise<Viewer> {
  const output = outputOf(
    await build({
      ...shared,
      plugins: [readersProject(), react(), tailwindcss()],
      build: {
        write: false,
        target: "es2023",
        cssCodeSplit: false,
        assetsInlineLimit: Infinity,
        modulePreload: false,
        rollupOptions: {
          input: join(KIT, "viewer/main.tsx"),
          output: { inlineDynamicImports: true },
        },
      },
    }),
  );
  const [script, ...others] = output.filter(({ type }) => type === "chunk") as Rollup.OutputChunk[];
  const styles = output.filter(({ fileName }) => fileName.endsWith(".css")) as Rollup.OutputAsset[];
  if (!script || others.length > 0 || styles.length + 1 !== output.length)
    throw new Error(
      `[map-kit] the viewer has to be one script and one stylesheet, and is ${output.map(({ fileName }) => fileName).join(", ")}`,
    );
  return { script: script.code, style: styles.map(({ source }) => String(source)).join("\n") };
}

export async function buildKit(): Promise<string> {
  const viewer = await buildViewer();
  const output = outputOf(
    await build({
      ...shared,
      plugins: [
        {
          name: "map-kit:viewer",
          resolveId: (id) => (id === VIEWER ? `\0${VIEWER}` : null),
          load: (id) => (id === `\0${VIEWER}` ? `export default ${JSON.stringify(viewer)};` : null),
        },
      ],
      ssr: { noExternal: true },
      // Smaller, and still to be read by who wants to know what it does.
      esbuild: { minifyIdentifiers: false, minifySyntax: false },
      build: {
        minify: "esbuild",
        ssr: join(KIT, "src/main.ts"),
        write: false,
        target: "node22",
        rollupOptions: { output: { format: "es", inlineDynamicImports: true } },
      },
    }),
  );
  return `#!/usr/bin/env node\n${output[0].code}`;
}
