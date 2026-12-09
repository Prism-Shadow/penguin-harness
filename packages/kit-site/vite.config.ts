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
import { defineConfig, type Plugin } from "vite";

import { agentFiles } from "./scripts/lib/agent-docs.mjs";

import { createSlugger } from "./src/site/slug";

type HastNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HastNode[] };
const textOf = (n: HastNode): string => (n.type === "text" ? (n.value ?? "") : (n.children ?? []).map(textOf).join(""));

/** The last text node under a node, where a trailing `{#id}` would be. */
const lastText = (n: HastNode): HastNode | undefined => {
  if (n.type === "text") return n;
  for (const c of [...(n.children ?? [])].reverse()) {
    const t = lastText(c);
    if (t) return t;
  }
  return undefined;
};

/**
 * Gives every h2 and h3 of an MDX page a unique id from its full text, inline code included. A
 * heading that ends in `\{#id\}` (escaped braces, since MDX reads `{` as code) takes that id
 * instead: the Chinese pages use it to keep the English anchors, so a link's #hash works in both
 * languages.
 */
function rehypeHeadingIds() {
  return (tree: HastNode) => {
    const slug = createSlugger();
    const walk = (n: HastNode) => {
      if (n.type === "element" && (n.tagName === "h2" || n.tagName === "h3")) {
        const t = lastText(n);
        const m = t?.value?.match(/\s*\{#([a-z0-9-]+)\}\s*$/);
        if (t && m) t.value = t.value!.slice(0, m.index);
        n.properties = { ...n.properties, id: n.properties?.id ?? m?.[1] ?? slug(textOf(n)) };
      }
      n.children?.forEach(walk);
    };
    walk(tree);
  };
}

/**
 * The machine-readable docs (scripts/lib/agent-docs.mjs): /llms.txt, /llms-full.txt, a `.md` variant
 * of every docs page, and the kit skill at /skills.md. The dev server builds a file when it is asked
 * for, so an MDX edit shows at once; the build emits them all next to index.html. SITE_URL makes
 * their links absolute (an agent that fetched llms.txt from elsewhere can follow them).
 */
function agentDocs(): Plugin {
  const origin = (process.env.SITE_URL ?? "").replace(/\/$/, "") + (process.env.BASE_PATH ?? "/").replace(/\/$/, "");
  const types: Record<string, string> = { md: "text/markdown; charset=utf-8", txt: "text/plain; charset=utf-8" };
  return {
    name: "kit-agent-docs",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = decodeURIComponent((req.url ?? "").split("?")[0]).replace(server.config.base, "/");
        if (!/\.(md|txt)$/.test(url)) return next();
        const body = (await agentFiles({ origin })).get(url.slice(1));
        if (body === undefined) return next();
        res.setHeader("Content-Type", types[url.split(".").pop()!]);
        res.end(body);
      });
    },
    async generateBundle() {
      for (const [fileName, source] of await agentFiles({ origin })) this.emitFile({ type: "asset", fileName, source });
    },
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
    agentDocs(),
  ],
  server: { port: 7390, strictPort: true },
  preview: { port: 7391, strictPort: true },
});
