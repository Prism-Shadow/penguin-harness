/**
 * Vite config: static landing page (React SPA + Tailwind CSS 4).
 *
 * BASE_PATH is injected by the GitHub Pages workflow ("/" — the site is served from the
 * custom apex domain https://penguin.ooo/); local dev and previews also default to "/".
 * Blog posts are local Markdown files read at build time, so the built site is fully static — no
 * server or CMS involved. Their frontmatter becomes the blog index in the main bundle
 * (`blogFrontmatter`, scripts/frontmatter-plugin.ts); each body is a chunk of its own, loaded
 * when its post is opened (src/lib/blog.ts).
 *
 * The Plugins, Benchmarks and Leaderboards pages read their records at build time from the
 * repository's plugins/, a fresh clone of penguin-harness-benchmark, and the published plugin
 * market document and plugin index (`hubData`, scripts/hub-plugin.ts); PENGUIN_BENCHMARK_REPO,
 * PENGUIN_MARKET_DOC and PENGUIN_PLUGIN_INDEX_DOC name local copies instead.
 *
 * The home page's figures (downloads, plugins, stars) are counted in a build from GitHub Releases,
 * npm and that plugin list (`figures`, scripts/figures-plugin.ts); the dev server and a build with
 * PENGUIN_FIGURES_OFFLINE=1 use the committed ones.
 *
 * The home page's films are fetched by a build from the community repository at a pinned commit
 * (`homeFilms`, scripts/home-films-plugin.ts); without them the page shows their stills.
 *
 * The home page's racing game is also served as files for an Agent to build after, under
 * `/recreate/night-racer/` (`recreate`, scripts/recreate-plugin.ts).
 *
 * Under `/map-kit/` lies what an Agent makes a Harness Map of another project with
 * (`mapKit`, scripts/map-kit-plugin.ts).
 *
 * The home page frames the component gallery at `/gallery/`, which only the assembled site
 * serves. In dev, `/gallery/` is passed through to the gallery's own dev server, run under that
 * base beside this one (`BASE_PATH=/gallery/ pnpm dev:gallery`; see README).
 */
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { boot } from "./scripts/boot-plugin";
import { blogFrontmatter } from "./scripts/frontmatter-plugin";
import { figures } from "./scripts/figures-plugin";
import { homeFilms } from "./scripts/home-films-plugin";
import { hubData } from "./scripts/hub-plugin";
import { mapKit } from "./scripts/map-kit-plugin";
import { harnessMap } from "./scripts/map-plugin";
import { recreate } from "./scripts/recreate-plugin";
import { rfcPrStatus } from "./scripts/rfc-plugin";

export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [
    boot(),
    blogFrontmatter(),
    hubData(),
    harnessMap(),
    figures(),
    homeFilms(),
    recreate(),
    mapKit(),
    rfcPrStatus(),
    react(),
    tailwindcss(),
  ],
  // Fixed PenguinHarness dev ports (stand alone — only the main server default is
  // shared, as DEFAULT_SERVER_PORT in core; vite configs cannot import core TS): this
  // server's, and the gallery's, whose frames the home page shows.
  server: {
    port: 7366,
    proxy: { "/gallery/": { target: "http://localhost:7372", ws: true } },
  },
  // Preview serves the assembled site, whose gallery is in dist/gallery: no pass-through (the
  // preview server would otherwise inherit the dev one's).
  preview: { proxy: {} },
  build: { manifest: true },
});
