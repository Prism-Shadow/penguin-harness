/**
 * The kit site: a Vite SPA. Component pages are MDX ported from ui.shadcn.com
 * (scripts/port-docs.mjs); demos are TSX under src/examples. Port 7390 is fixed and strict
 * because the screenshot script (scripts/shots.mjs) and review findings name it.
 */
import mdx from "@mdx-js/rollup";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
import { defineConfig } from "vite";

import { createSlugger } from "./src/site/slug";

type HastNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HastNode[] };
const textOf = (n: HastNode): string => (n.type === "text" ? (n.value ?? "") : (n.children ?? []).map(textOf).join(""));

/** Gives every h2 and h3 of an MDX page a unique id from its full text, inline code included. */
function rehypeHeadingIds() {
  return (tree: HastNode) => {
    const slug = createSlugger();
    const walk = (n: HastNode) => {
      if (n.type === "element" && (n.tagName === "h2" || n.tagName === "h3")) {
        n.properties = { ...n.properties, id: n.properties?.id ?? slug(textOf(n)) };
      }
      n.children?.forEach(walk);
    };
    walk(tree);
  };
}

export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [
    {
      enforce: "pre",
      ...mdx({
        remarkPlugins: [remarkGfm, remarkFrontmatter, [remarkMdxFrontmatter, { name: "frontmatter" }]],
        rehypePlugins: [rehypeHeadingIds],
        providerImportSource: undefined,
      }),
    },
    react({ include: /\.(mdx|tsx?)$/ }),
    tailwindcss(),
  ],
  server: { port: 7390, strictPort: true },
  preview: { port: 7391, strictPort: true },
});
