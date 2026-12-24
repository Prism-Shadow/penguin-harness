/**
 * The drawings our apps and plugins wear in the product, by app id and by package name. They are
 * the product's own files (packages/kit/src/assets/app-icons), so the site shows what a reader
 * meets after installing. A drawing stands free: no tile, corner or shadow, and its own colours in
 * both modes. A subject we do not ship has none and keeps its own icon on a tile.
 */
const files = import.meta.glob<string>("../../../kit/src/assets/app-icons/*.svg", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});
const DRAWINGS = new Map(
  Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -4), url]),
);

/** A plugin that is one app wears that app's drawing, as in the product (the kit's AppIcon). */
const SAME: Record<string, string> = {
  "browser-automation": "builtin-browser",
  "task-manager": "tasks",
  storage: "storage",
  "use-bento-slides": "use-bento-slides--slides",
  "penguin-support": "penguin-support--support",
  "rsi-workbench": "rsi-workbench--benchmark",
  "agent-state-gitcl": "@penguinharness--agent-state-gix",
};

/** An app's drawing by its id: `models`, `rsi-workbench/benchmark`. */
export function appDrawing(appId: string): string | undefined {
  return DRAWINGS.get(appId.replace("/", "--"));
}

/** A plugin's drawing by its package name, scoped or short; another scope's plugin has none. */
export function pluginDrawing(packageName: string): string | undefined {
  const name = packageName.replace(/^@penguinharness\//, "");
  return DRAWINGS.get(SAME[name] ?? `@penguinharness--${name}`);
}

/** The puzzle piece: a subject with no drawing of ours and no icon of its own. */
export const DEFAULT_DRAWING = appDrawing("default")!;
