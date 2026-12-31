/**
 * The kit site: a Vite SPA. Component pages are MDX ported from ui.shadcn.com
 * (scripts/port-docs.mjs); demos are TSX under src/examples. Port 7390 is fixed and strict
 * because the screenshot script (scripts/shots.mjs) and review findings name it.
 */
import mdx from "@mdx-js/rollup";
import tailwindcss from "@tailwindcss/vite";
import { minifySurely } from "../../scripts/tailwind-optimize.mjs";
import { fontLicenseAssets } from "../kit/src/themes/vite-plugin";
import react from "@vitejs/plugin-react";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createServer, defineConfig, type Connect, type Plugin, type ViteDevServer } from "vite";

import { agentFiles } from "./scripts/lib/agent-docs.mjs";
import { countAll } from "./scripts/lib/app-lines.mjs";
import { hasCjk, smartQuotes, smartQuotesFrontmatter } from "./scripts/lib/smart-quotes.mjs";
import { translateSource } from "./scripts/lib/demo-i18n.mjs";

import { createSlugger } from "./src/site/slug";

/** The YAML parser the pages' front matter is read with (remark-mdx-frontmatter's own). */
const { parse: parseYaml } = createRequire(createRequire(import.meta.url).resolve("remark-mdx-frontmatter"))("yaml") as { parse: (text: string) => unknown };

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
 * Keeps a quoted label (「归档」) on one line: a line break inside the corner brackets splits the
 * name the reader is looking for. Code is left alone.
 */
function rehypeKeepQuotes() {
  return (tree: HastNode) => {
    const walk = (n: HastNode) => {
      if (n.type === "element" && (n.tagName === "code" || n.tagName === "pre")) return;
      if (!n.children) return;
      n.children = n.children.flatMap((c): HastNode[] => {
        if (c.type !== "text" || !c.value?.includes("「")) {
          walk(c);
          return [c];
        }
        // Only a short label (16 characters at most) is kept whole; a quoted sentence wraps like prose.
        return c.value
          .split(/(「[^」\n]{1,16}」)/)
          .filter(Boolean)
          .map((part) =>
            /^「[^」\n]{1,16}」$/.test(part)
              ? { type: "element", tagName: "span", properties: { className: ["whitespace-nowrap"] }, children: [{ type: "text", value: part }] }
              : { type: "text", value: part }
          );
      });
    };
    walk(tree);
  };
}

/**
 * Full-width punctuation right after an inline code chip (`--ease-out`。) would sit a chip's padding
 * plus the glyph's side bearing away from it, a visible gap in Chinese text. The punctuation goes
 * in a span that app.css pulls back against the chip.
 */
function rehypePunctAfterCode() {
  // The chip and the punctuation around it travel together (one nowrap run), so a line never opens
  // with 「。」 or ends on an opening 「（」 whose chip went to the next line.
  const OPEN = /[（「『“(\[]$/;
  const CLOSE = /^[。，；：！？、」』）)\].,;:!?]/;
  const FULL = /[（「『“。，；：！？、」』）]/;
  const mark = (ch: string, side: "before" | "after"): HastNode => ({
    type: "element",
    tagName: "span",
    properties: side === "after" && FULL.test(ch) ? { className: ["kit-punct-after-code"] } : {},
    children: [{ type: "text", value: ch }],
  });
  const isPair = (n?: HastNode) => n?.type === "element" && n.tagName === "span" && (n.properties?.className as string[] | undefined)?.includes("kit-code-punct");
  return (tree: HastNode) => {
    const walk = (n: HastNode) => {
      if (!n.children || n.tagName === "pre") return;
      const out: HastNode[] = [];
      for (const c of n.children) {
        const last = out[out.length - 1];
        if (c.type === "element" && c.tagName === "code" && last?.type === "text" && OPEN.test(last.value ?? "")) {
          const v = last.value!;
          out.pop();
          if (v.length > 1) out.push({ type: "text", value: v.slice(0, -1) });
          out.push({ type: "element", tagName: "span", properties: { className: ["kit-code-punct"] }, children: [mark(v.slice(-1), "before"), c] });
        } else if (c.type === "text" && CLOSE.test(c.value ?? "") && ((last?.type === "element" && last.tagName === "code") || (isPair(last) && last!.children!.at(-1)?.tagName === "code"))) {
          const pair = isPair(last) ? last! : { type: "element", tagName: "span", properties: { className: ["kit-code-punct"] }, children: [out.pop()!] } as HastNode;
          if (!isPair(last)) out.push(pair);
          pair.children!.push(mark(c.value![0], "after"));
          if (c.value!.length > 1) out.push({ type: "text", value: c.value!.slice(1) });
        } else {
          walk(c);
          out.push(c);
        }
      }
      n.children = out;
    };
    walk(tree);
  };
}

const isZhPage = (file: { path?: string }) => /\.zh\.mdx$/.test(file.path ?? "");

/**
 * A Chinese paragraph never ends on one character (「提/供。」): its last two Han characters and the
 * punctuation after them become one nowrap run (`.kit-zh-tail`). text-wrap: pretty does this for
 * plain text, but Chromium gives up on a paragraph with a code chip in it (an inline-block), and the
 * docs' paragraphs are full of them. zh pages only; code and fences are left alone.
 */
function rehypeZhTail() {
  const TAIL = /\p{Script=Han}{2}[。，；：！？、」』）》”]*$/u;
  return (tree: HastNode, file: { path?: string }) => {
    if (!isZhPage(file)) return;
    // The last text node of a block, outside code: where its last line ends.
    const lastText = (n: HastNode): { parent: HastNode; index: number } | null => {
      const kids = n.children ?? [];
      for (let i = kids.length - 1; i >= 0; i--) {
        const c = kids[i];
        if (c.type === "text") {
          if (!(c.value ?? "").trim()) continue;
          return { parent: n, index: i };
        }
        if (c.type === "element" && !SKIP.has(c.tagName ?? "")) return lastText(c);
        return null;
      }
      return null;
    };
    const walk = (n: HastNode) => {
      if (n.type === "element" && PROSE.has(n.tagName ?? "") && !/^h\d$/.test(n.tagName ?? "")) {
        const hit = lastText(n);
        const node = hit && hit.parent.children![hit.index];
        const m = node && (node.value ?? "").trimEnd().match(TAIL);
        if (hit && node && m && m.index! > 0) {
          const value = (node.value ?? "").trimEnd();
          hit.parent.children!.splice(
            hit.index,
            1,
            { type: "text", value: value.slice(0, m.index) },
            { type: "element", tagName: "span", properties: { className: ["kit-zh-tail"] }, children: [{ type: "text", value: m[0] }] }
          );
        }
      }
      for (const c of n.children ?? []) walk(c);
    };
    walk(tree);
  };
}

/** The front matter's English title and description take typographic quotes too (smart-quotes.mjs). */
function remarkSmartQuotesFrontmatter() {
  return (tree: { children: { type: string; value?: string }[] }, file: { path?: string }) => {
    if (isZhPage(file)) return;
    for (const n of tree.children) if (n.type === "yaml" && n.value) n.value = smartQuotesFrontmatter(n.value);
  };
}

// Inline-level elements: a quote at the start of one continues the text before it. Any other element
// starts a new run, so its first quote opens.
const INLINE = new Set(["a", "em", "strong", "span", "del", "sup", "sub", "abbr", "mdxJsxTextElement"]);
const SKIP = new Set(["code", "pre", "kbd", "samp", "script", "style"]);
/** A node's text outside code: Chinese in a code span (`**粗体**`) does not make the sentence Chinese. */
const proseOf = (n: HastNode): string =>
  n.type === "text" ? (n.value ?? "") : SKIP.has(n.tagName ?? "") ? "" : (n.children ?? []).map(proseOf).join("");
const PROSE = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "td", "th", "dt", "dd", "figcaption"]);

/**
 * English prose takes typographic quotes and the ellipsis character: “Close”, kit’s, Loading…
 * (DESIGN.md §Voice). Text nodes only, so code spans and fences, JSX attributes and expressions keep
 * their straight marks; a zh page, and any text with Chinese in it, is left as written.
 */
function rehypeSmartQuotes() {
  return (tree: HastNode, file: { path?: string }) => {
    if (isZhPage(file)) return;
    let last = "";
    const walk = (n: HastNode) => {
      if (n.type === "text") {
        n.value = smartQuotes(n.value ?? "", last);
        last = (n.value ?? "").slice(-1) || last;
        return;
      }
      const name = n.tagName ?? (n as { name?: string }).name ?? "";
      if (SKIP.has(name)) {
        last = textOf(n).slice(-1) || last;
        return;
      }
      if (n.type !== "element" && n.type !== "root" && !n.type.startsWith("mdxJsx")) return;
      if (!INLINE.has(name) && n.type !== "mdxJsxTextElement") last = "";
      // A paragraph, list item, heading or cell with Chinese in it is Chinese prose, whatever its quotes.
      if (PROSE.has(name) && hasCjk(proseOf(n))) return;
      n.children?.forEach(walk);
    };
    walk(tree);
  };
}

/** Keeps a code fence's `title="…"` (```json title="package.json") as data-title on its <pre>. */
function rehypeFenceTitle() {
  return (tree: HastNode) => {
    const walk = (n: HastNode) => {
      if (n.type === "element" && n.tagName === "pre") {
        const code = n.children?.find((c) => c.type === "element" && c.tagName === "code") as (HastNode & { data?: { meta?: string } }) | undefined;
        const title = code?.data?.meta?.match(/title="([^"]*)"/)?.[1];
        if (title) n.properties = { ...n.properties, dataTitle: title };
        // ```css nonumbers: a short snippet whose lines need the gutter's width.
        if (/(^|\s)nonumbers(\s|$)/.test(code?.data?.meta ?? "")) n.properties = { ...n.properties, dataNumbers: "off" };
      }
      n.children?.forEach(walk);
    };
    walk(tree);
  };
}

/**
 * The machine-readable docs (scripts/lib/agent-docs.mjs): /llms.txt, /llms-full.txt, a `.md` variant
 * of every docs page, the kit skill at /skills.md (its folder at /skills/), and a 404 for any other
 * .md / .txt path. The dev server builds a file when it is asked
 * for, so an MDX edit shows at once; the build emits them all next to index.html. SITE_URL makes
 * their links absolute (an agent that fetched llms.txt from elsewhere can follow them).
 */
function agentDocs(): Plugin {
  const origin = (process.env.SITE_URL ?? "").replace(/\/$/, "") + (process.env.BASE_PATH ?? "/").replace(/\/$/, "");
  const types: Record<string, string> = { md: "text/markdown; charset=utf-8", txt: "text/plain; charset=utf-8" };
  let publicDir = "";
  let outDir = "";
  /**
   * Serves the agent files, and answers 404 for any other `.md` / `.txt` path that is not a file:
   * without this the SPA fallback answers 200 with index.html, and an agent following a wrong link
   * reads HTML as if it were the Markdown it asked for.
   */
  const serve =
    (base: string, live: boolean): Connect.NextHandleFunction =>
    async (req, res, next) => {
      const url = decodeURIComponent((req.url ?? "").split("?")[0]).replace(base, "/");
      if (!/\.(md|txt)$/.test(url)) return next();
      // A module import of a Markdown file (DESIGN.md?raw, for the Design pages' "Copy for agents").
      if (/^\/@(fs|id)\//.test(url) || /[?&](raw|import)\b/.test(req.url ?? "")) return next();
      if (live) {
        const body = (await agentFiles({ origin })).get(url.slice(1));
        if (body !== undefined) {
          res.setHeader("Content-Type", types[url.split(".").pop()!]);
          res.end(body);
          return;
        }
      }
      const dirs = live ? [publicDir] : [outDir];
      if (dirs.some((d) => d && fs.existsSync(path.join(d, url)))) return next();
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(`Not found: ${url}\n`);
    };
  return {
    name: "kit-agent-docs",
    configResolved(config) {
      publicDir = config.publicDir;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(serve(server.config.base, true));
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve(server.config.base, false));
    },
    /** The preview tags need the site's own address in full. */
    transformIndexHtml: (html) => html.replaceAll("{{origin}}", origin),
    async generateBundle() {
      for (const [fileName, source] of await agentFiles({ origin })) this.emitFile({ type: "asset", fileName, source });
    },
  };
}

/**
 * `examples/<name>/app.tsx?part` of the plugin skill (plugins/agent-development): the finished app an
 * Agent learns from, as a component instead of a page. The app draws itself into #root on its last
 * line, which here exports it, so /view/apps/<name> shows the very file.
 */
function agentApps(): Plugin {
  const app = /\/penguin-plugin\/examples\/[\w-]+\/app\.tsx\?part$/;
  const site = fileURLToPath(new URL("./src/main.tsx", import.meta.url));
  const draws = /createRoot\(document\.getElementById\("root"\)!\)\.render\(<App \/>\);\s*$/;
  return {
    name: "kit-agent-apps",
    enforce: "pre",
    // React, the kit, Lucide and Recharts are the site's own.
    resolveId(source, importer) {
      return importer && app.test(importer) && !/^[./]/.test(source) ? this.resolve(source, site) : null;
    },
    transform(code, id) {
      if (!app.test(id)) return null;
      if (!draws.test(code)) this.error("An example app must end by drawing <App /> into #root.");
      return { code: code.replace(draws, "export default App;\n"), map: null };
    },
  };
}

/**
 * `"%files-of src/x.tsx%"` becomes the names of the built files that x needs and the file that says this doesn't:
 * who loads x early asks for all of them at once. The names are told by x's own, which is in the file's hash already.
 */
function filesOf(): Plugin {
  return {
    name: "kit-site-files-of",
    generateBundle(_, bundle) {
      const needs = (file: string, all = new Set<string>()): Set<string> => {
        const chunk = bundle[file];
        if (all.has(file) || chunk?.type !== "chunk") return all;
        all.add(file);
        for (const next of chunk.imports) needs(next, all);
        return all;
      };
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        chunk.code = chunk.code.replace(/%files-of ([^%]+)%/g, (_, source: string) => {
          const asked = Object.values(bundle).find((other) => other.type === "chunk" && other.facadeModuleId?.endsWith(`/${source}`));
          if (!asked) this.error(`no file of its own: ${source}`);
          const here = needs(chunk.fileName);
          return [...needs(asked.fileName)].filter((file) => !here.has(file)).map((file) => path.posix.basename(file)).join(" ");
        });
      }
    },
  };
}
/** `virtual:app-lines`: what the home page says of its apps, counted now. */
function appLines(): Plugin {
  const id = "virtual:app-lines";
  return {
    name: "kit-site-app-lines",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load: (at) => (at === `\0${id}` ? `export default ${JSON.stringify(countAll())}` : undefined),
  };
}

/**
 * `examples/<name>.tsx?zh` (and `charts/<name>.tsx?zh`) is the demo with its copy in Chinese, from examples/zh.json (see
 * scripts/lib/demo-i18n.mjs). The English file stays the source shown under View Code.
 */
function demoLocale(): Plugin {
  const dict = fileURLToPath(new URL("./src/examples/zh.json", import.meta.url));
  return {
    name: "kit-demo-locale",
    enforce: "pre",
    transform(code, id) {
      const [file, query] = id.split("?");
      const chart = file.includes("/src/charts/");
      if (query !== "zh" || !(chart || file.includes("/src/examples/")) || !file.endsWith(".tsx")) return null;
      this.addWatchFile(dict);
      const map = JSON.parse(fs.readFileSync(dict, "utf8")) as Record<string, string>;
      // Charts keep their English `title`/`description` exports (the /charts.md index) and format dates in Chinese.
      const opts = chart || path.basename(file) === "chart-demo.tsx" ? { skipExports: chart, dateLocale: "zh-CN" } : {};
      return { code: translateSource(code, map, path.basename(file), opts), map: null };
    },
    handleHotUpdate({ file, server }) {
      if (file !== dict) return;
      for (const m of server.moduleGraph.idToModuleMap.values()) if (m.id?.endsWith(".tsx?zh")) server.moduleGraph.invalidateModule(m);
      server.ws.send({ type: "full-reload" });
      return [];
    },
  };
}

/**
 * The Gallery's framed app in dev: the gallery's own document (packages/ui-gallery/app.html, the
 * real Web App against the in-browser demo API) served at `<base>app/` by a second Vite server in
 * middleware mode, built from the same config as the production copy (scripts/build-app.mjs).
 * It starts on the first request, so the docs alone start as fast as before; it has no HMR (a
 * change shows on reload). `<base>app/?…` is the document, as in the build, where it is index.html.
 */
function galleryApp(): Plugin {
  const configFile = fileURLToPath(new URL("../ui-gallery/vite.app.config.ts", import.meta.url));
  let app: Promise<ViteDevServer> | undefined;
  return {
    name: "kit-gallery-app",
    apply: "serve",
    configureServer(server) {
      const prefix = `${server.config.base}app/`;
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith(prefix)) return next();
        // A start that failed (a missing asset, a config error) is not kept: the next request tries again.
        app ??= createServer({
          configFile,
          base: prefix,
          appType: "mpa",
          logLevel: "warn",
          server: { middlewareMode: true, hmr: false },
        }).catch((err: unknown) => {
          app = undefined;
          throw err;
        });
        const [pathname, query] = req.url.split("?");
        if (pathname === prefix) req.url = `${prefix}app.html${query ? `?${query}` : ""}`;
        app.then((dev) => dev.middlewares(req, res, next), next);
      });
      server.httpServer?.on("close", () => void app?.then((dev) => dev.close()));
    },
  };
}

/** The themes' fonts go out with their licences, as beside the Web App (`fonts-licenses/<name>.txt`). */
function fontLicenses(): Plugin {
  return {
    name: "kit-font-licenses",
    apply: "build",
    generateBundle() {
      for (const asset of fontLicenseAssets()) this.emitFile({ type: "asset", ...asset });
    },
  };
}

/**
 * Exports `demos`, the names of the demos a page shows, so they are loaded together with its text and
 * the page is drawn whole.
 */
function rehypeDemos() {
  type Jsx = HastNode & { name?: string; attributes?: { name?: string; value?: unknown }[] };
  const attribute: Record<string, string> = { ComponentPreview: "name", Do: "example", Dont: "example" };
  return (tree: HastNode) => {
    const names = new Set<string>();
    const walk = (n: Jsx) => {
      const value = n.attributes?.find((a) => a.name === attribute[n.name ?? ""])?.value;
      if (typeof value === "string") names.add(value);
      n.children?.forEach(walk);
    };
    walk(tree);
    const init = { type: "ArrayExpression", elements: [...names].map((value) => ({ type: "Literal", value, raw: JSON.stringify(value) })) };
    const declaration = { type: "VariableDeclaration", kind: "const", declarations: [{ type: "VariableDeclarator", id: { type: "Identifier", name: "demos" }, init }] };
    const body = [{ type: "ExportNamedDeclaration", specifiers: [], source: null, attributes: [], declaration }];
    tree.children!.unshift({ type: "mdxjsEsm", value: "", data: { estree: { type: "Program", sourceType: "module", body } } } as HastNode);
  };
}

/**
 * `<file>?meta` is what a list needs of a file, and none of the rest: a page's front matter, or the
 * `meta` a block or a stress page exports. Every list of the site reads these at the start; the files
 * themselves come when they are opened.
 */
function pageMeta(): Plugin {
  const mark = "\0kit-meta:";
  return {
    name: "kit-page-meta",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!/\.(mdx|tsx)\?meta$/.test(source)) return null;
      const file = await this.resolve(source.slice(0, -"?meta".length), importer, { skipSelf: true });
      return file && `${mark}${file.id}.js`;
    },
    load(id) {
      if (!id.startsWith(mark)) return null;
      const file = id.slice(mark.length, -".js".length);
      this.addWatchFile(file);
      const text = fs.readFileSync(file, "utf8");
      if (file.endsWith(".mdx")) {
        const yaml = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
        return `export default ${JSON.stringify(parseYaml(isZhPage({ path: file }) ? yaml : smartQuotesFrontmatter(yaml)) ?? {})};`;
      }
      const meta = /^export const meta(?:: \w+)? = (\{\n[\s\S]*?\n\})/m.exec(text)?.[1];
      if (!meta) this.error(`${file} exports no plain \`meta\`.`);
      return `export default ${meta};`;
    },
  };
}

/**
 * Exports `statesPixels` from a page whose text names a size in pixels, so the page can say at which
 * spacing unit (src/site/sizes.tsx). Code blocks don't count: they are to be copied.
 */
function rehypeStatesPixels() {
  const states = (n: HastNode): boolean =>
    n.type === "text" ? /\d\s?px\b/.test(n.value ?? "") : n.tagName !== "pre" && (n.children ?? []).some(states);
  return (tree: HastNode) => {
    const id = { type: "Identifier", name: "statesPixels" };
    const init = { type: "Literal", value: states(tree), raw: String(states(tree)) };
    const declaration = { type: "VariableDeclaration", kind: "const", declarations: [{ type: "VariableDeclarator", id, init }] };
    const body = [{ type: "ExportNamedDeclaration", specifiers: [], source: null, attributes: [], declaration }];
    tree.children!.unshift({ type: "mdxjsEsm", value: "", data: { estree: { type: "Program", sourceType: "module", body } } } as HastNode);
  };
}

export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  build: {
    // MiSans comes in small slices, and a page loads the ones its text needs: inlined, all of them
    // would be in the style sheet.
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
    // The line icons are one file: as files of their own, a page asked for sixty of them.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/\/lucide-react\/dist\/esm\/(?:icons\/|createLucideIcon|Icon\.|shared)/.test(id)) return "icons";
        },
      },
    },
  },
  // The kit's highlighting worker imports themes and grammars dynamically, so its bundle is
  // code-split, which Vite's default IIFE worker format cannot do.
  worker: { format: "es" },
  plugins: [
    pageMeta(),
    {
      enforce: "pre",
      ...mdx({
        // Only .mdx is a page: a .md file (DESIGN.md?raw) is imported as text.
        include: /\.mdx$/,
        remarkPlugins: [remarkGfm, remarkFrontmatter, remarkSmartQuotesFrontmatter, [remarkMdxFrontmatter, { name: "frontmatter" }]],
        // Smart quotes after the heading ids, so an anchor (#the-kit-s-own-strings) does not move.
        rehypePlugins: [rehypeHeadingIds, rehypeFenceTitle, rehypeKeepQuotes, rehypePunctAfterCode, rehypeSmartQuotes, rehypeZhTail, rehypeStatesPixels, rehypeDemos],
        providerImportSource: undefined,
      }),
    },
    demoLocale(),
    agentApps(),
    appLines(), filesOf(),
    react({ include: /\.(mdx|tsx?)$/ }),
    tailwindcss({ optimize: false }),
    minifySurely(import.meta.url, /\/src\/app\.css$/),
    agentDocs(),
    fontLicenses(),
    galleryApp(),
  ],
  server: { port: 7390, strictPort: true },
  preview: { port: 7391, strictPort: true },
});
