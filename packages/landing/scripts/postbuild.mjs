/**
 * Post-build step for GitHub Pages, which serves static files only:
 *
 * - A shell per page, blog and hub route (dist/download/index.html, dist/blog/<slug>/index.html,
 *   dist/plugins/<id>/index.html, …), the same trick the docs package uses. Without them Pages answers every such URL from
 *   404.html: the SPA still boots and the page looks right, but the response carries
 *   HTTP 404, so crawlers drop it and the posts never get indexed. Each shell also
 *   carries its own canonical/og:url, and a page with metadata of its own (site-routes.mjs)
 *   its title, description and share card, which is what a crawler or an unfurler that does
 *   not run JS sees — the SPA cannot rewrite them in time to matter (route-shell.mjs).
 * - dist/404.html for paths that really do not exist (and for /docs/* misses, which the
 *   landing router hands to the docs index). Its canonical is stripped: claiming the
 *   home page as the canonical of an unknown URL would ask search engines to fold
 *   every typo into it.
 * - .nojekyll so Pages serves the dist verbatim without Jekyll processing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { notFoundShell, shellFor, withDirectoryLinks } from "./route-shell.mjs";
import { firstScreenTags, stylesAfterBoot } from "./first-screen.mjs";
import {
  absoluteUrl,
  BASE_PATH,
  blogRoutes,
  hubRoutes,
  mapRoutes,
  pageRoutes,
  rfcRoutes,
} from "./site-routes.mjs";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const shell = readFileSync(join(dist, "index.html"), "utf8");

// Preload the current route and its static imports beside the router on a direct visit.
// The directory, other pages and detail records retain their own request boundaries.
const manifest = JSON.parse(readFileSync(join(dist, ".vite/manifest.json"), "utf8"));
const routeEntries = new Map([
  ["/", "home"],
  ["/blog/", "blog-list"],
  ["/download/", "download"],
  ["/plugins/", "plugins"],
]);
function shellForRoute(route) {
  const name = route.startsWith("/map/") ? "map-page" : routeEntries.get(route);
  if (!name) return stylesAfterBoot(shell);
  const chunk = Object.values(manifest).find((item) => item.isDynamicEntry && item.name === name);
  if (!chunk) throw new Error(`[postbuild] missing ${name} page in the Vite manifest`);
  const files = new Set();
  function preload(item) {
    if (files.has(item.file) || item.isEntry) return;
    files.add(item.file);
    for (const imported of item.imports ?? []) preload(manifest[imported]);
  }
  preload(chunk);
  const page =
    route === "/"
      ? shell.replace("<title>", () => `${firstScreenTags(manifest, chunk, BASE_PATH)}<title>`)
      : shell;
  return stylesAfterBoot(page).replace(
    "</head>",
    () =>
      [...files]
        .map((file) => `<link rel="modulepreload" crossorigin href="${BASE_PATH}/${file}">`)
        .join("") + "</head>",
  );
}
writeFileSync(join(dist, "index.html"), shellFor(shellForRoute("/"), absoluteUrl("/")));
const routes = [...pageRoutes(), ...blogRoutes(), ...rfcRoutes(), ...hubRoutes(), ...mapRoutes()];
for (const { route, meta } of routes) {
  // A page's own share card must ship with it: unfurlers fetch it by absolute URL, so a missing
  // file would only show up as a broken preview after the deploy.
  if (meta !== undefined && !existsSync(join(dist, meta.image.split("?")[0]))) {
    throw new Error(
      `[postbuild] ${route} names ${meta.image}, which is not in public/ — render it with scripts/capture-og-cover.mjs`,
    );
  }
  const dir = join(dist, route);
  mkdirSync(dir, { recursive: true });
  let html = shellFor(
    shellForRoute(route),
    absoluteUrl(route),
    meta === undefined ? undefined : { ...meta, image: absoluteUrl(meta.image) },
  );
  if (["/plugins/", "/benchmarks/", "/blog/", "/map/"].includes(route)) {
    const links = routes
      .filter((entry) => entry.route.startsWith(route) && entry.route !== route)
      .map((entry) => ({ href: BASE_PATH + entry.route, label: entry.meta.title }));
    html = withDirectoryLinks(html, links);
  }
  writeFileSync(join(dir, "index.html"), html);
}

writeFileSync(join(dist, "404.html"), notFoundShell(stylesAfterBoot(shell)));
writeFileSync(join(dist, ".nojekyll"), "");
console.log(`[postbuild] wrote ${routes.length} route shells, dist/404.html and dist/.nojekyll`);
