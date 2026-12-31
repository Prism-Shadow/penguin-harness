import { existsSync } from "node:fs";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import type { MiddlewareHandler } from "hono";

function hostname(authority: string) {
  const url = URL.parse("http://" + authority);
  return url?.hostname.replace(/\.$/, "") ?? "";
}

export function siteHost(authority: string) {
  const host = hostname(authority);
  return host === "app.localhost" || host.endsWith(".app.localhost");
}

export function siteOrigin(origin: string | undefined) {
  if (!origin || !URL.canParse(origin)) return false;
  return siteHost(new URL(origin).hostname);
}

export function publishedHost(root: string): MiddlewareHandler {
  return async (c, next) => {
    const host = hostname(c.req.header("host") ?? new URL(c.req.url).hostname);
    if (!siteHost(host)) {
      if (siteOrigin(c.req.header("origin"))) return c.body(null, 403);
      return next();
    }
    const slug = host.slice(0, -".app.localhost".length);
    if (!/^[a-z0-9-]{1,63}$/.test(slug) || !["GET", "HEAD"].includes(c.req.method)) {
      return c.body(null, 404);
    }
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    const site = path.join(root, "sites", "public", slug);
    const serve = serveStatic({ root: site });
    return serve(c, async () => {
      // Keep the short origin usable without moving the page away from its relative assets.
      c.res =
        c.req.path === "/" && existsSync(path.join(site, "ui/index.html"))
          ? c.redirect("/ui/")
          : c.body(null, 404);
    });
  };
}
