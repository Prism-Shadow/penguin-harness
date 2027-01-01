/**
 * Puts the loading picture (boot.html) at the head of the page's body, with the mark of
 * public/penguin-logo.svg drawn in place: nothing has to be fetched for the first paint.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** The logo with ids of its own, as another copy of it may stand in the page. */
const markOf = (svg: string) =>
  svg.replace(/\bid="/g, 'id="boot-').replace(/#(?=[a-z]+\b["')])/g, "#boot-");

export function bootMarkup(root: string): string {
  const read = (file: string) => readFileSync(path.join(root, file), "utf8");
  return read("scripts/boot.html")
    .replace(/<!--(?!mark)[\s\S]*?-->\s*/g, "")
    .replace("<!--mark-->", () => markOf(read("public/penguin-logo.svg")))
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\n\s*/g, " ");
}

export function boot(): Plugin {
  let root = "";
  return {
    name: "penguin:boot",
    configResolved(config) {
      root = config.root;
    },
    transformIndexHtml: (html) => html.replace("<body>", () => `<body>${bootMarkup(root)}`),
  };
}
