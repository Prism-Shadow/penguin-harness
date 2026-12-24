/**
 * A Web App's files carrying a page runtime in the shape the Web App build gives it
 * (`workbench-runtime/`): a manifest, the ES modules and stylesheet the routes serve, and
 * declarations laid out as a node_modules root — a component with typed props, and just enough
 * of React for JSX, small enough to read.
 *
 * git and the test host's sync both skip any directory named node_modules, so the declarations
 * are kept under `types/modules/` and laid out under `types/node_modules/` in the copy.
 */
import fs from "node:fs/promises";
import path from "node:path";

const FIXTURE = path.join(import.meta.dirname, "workbench-runtime");

/** Writes the Web App's files under `root` and returns their directory (a `webDist`). */
export async function webDistWithUiRuntime(root: string): Promise<string> {
  const web = path.join(root, "web-dist");
  const runtime = path.join(web, "workbench-runtime");
  await fs.cp(FIXTURE, runtime, { recursive: true });
  await fs.rename(
    path.join(runtime, "types", "modules"),
    path.join(runtime, "types", "node_modules"),
  );
  return web;
}

/** The component kit's half of the runtime, as small. */
const KIT_FILES: Record<string, string> = {
  "kit-types/node_modules/@prismshadow/penguin-kit/package.json": JSON.stringify({
    name: "@prismshadow/penguin-kit",
    type: "module",
    exports: { ".": { types: "./index.d.ts" } },
  }),
  "kit-types/node_modules/@prismshadow/penguin-kit/index.d.ts": `import type { ReactElement, ReactNode } from "react";
export interface CardProps { title: string; className?: string; children?: ReactNode }
export declare function Card(props: CardProps): ReactElement;
export declare function Chart(props: { points: number[] }): ReactElement;
`,
  "kit-types/node_modules/lucide-react/package.json": JSON.stringify({
    name: "lucide-react",
    type: "module",
    exports: { ".": { types: "./index.d.ts" } },
  }),
  "kit-types/node_modules/lucide-react/index.d.ts": `import type { ReactElement } from "react";
export declare function PlusIcon(props: { size?: number }): ReactElement;
export declare function XIcon(props: { size?: number }): ReactElement;
`,
  "kit-classes/theme.css":
    "@theme default { --spacing: 0.25rem; --breakpoint-sm: 40rem; --breakpoint-md: 48rem; --breakpoint-2xl: 96rem; --container-3xl: 48rem; }",
  "kit-classes/kit.css": "@theme inline { --color-quiet: var(--quiet); }",
  "kit-classes/candidates.json": JSON.stringify(["flex", "sm:w-full"]),
  "kit-classes/icons.json": JSON.stringify({
    names: { PlusIcon: "plus", XIcon: "x" },
    drawings: { plus: { name: "plus", node: [] }, x: { name: "x", node: [] } },
  }),
  "kit-parts/core.js": "export const Card = 1;\n",
  "kit-chunks/chunk-ABCD1234.js": "export const shared = 1;\n",
  "penguin-kit.css": ".pk-card{}\n",
};

const KIT_MANIFEST = {
  imports: {
    "@prismshadow/penguin-kit": "penguin-kit.js",
    "lucide-react": "lucide-react.js",
    "react-dom/client": "page-root.js",
  },
  parts: { Card: "kit-parts/core.js", Chart: "kit-parts/chart.js" },
  needs: {
    "kit-parts/core.js": ["kit-chunks/chunk-ABCD1234.js"],
    "kit-parts/chart.js": ["kit-chunks/chunk-ABCD1234.js", "kit-chunks/chunk-FFFF0000.js"],
    "page-root.js": ["kit-chunks/chunk-ABCD1234.js"],
  },
  icons: "kit-parts/make-icon.js",
  stylesheet: "penguin-kit.css",
  types: "kit-types",
  classes: "kit-classes",
  hash: "1",
};

/** Adds the component kit to the page runtime of `web`. */
export async function addKit(web: string): Promise<void> {
  const runtime = path.join(web, "workbench-runtime");
  for (const [rel, text] of Object.entries(KIT_FILES)) {
    await fs.mkdir(path.dirname(path.join(runtime, rel)), { recursive: true });
    await fs.writeFile(path.join(runtime, rel), text);
  }
  const file = path.join(runtime, "manifest.json");
  const manifest = JSON.parse(await fs.readFile(file, "utf8")) as object;
  await fs.writeFile(file, JSON.stringify({ ...manifest, kit: KIT_MANIFEST }));
}
