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

export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [
    {
      enforce: "pre",
      ...mdx({
        remarkPlugins: [remarkGfm, remarkFrontmatter, [remarkMdxFrontmatter, { name: "frontmatter" }]],
        providerImportSource: undefined,
      }),
    },
    react({ include: /\.(mdx|tsx?)$/ }),
    tailwindcss(),
  ],
  server: { port: 7390, strictPort: true },
  preview: { port: 7391, strictPort: true },
});
