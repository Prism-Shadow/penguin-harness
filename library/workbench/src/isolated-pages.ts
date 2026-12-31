import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Hono, type Context } from "hono";
import { sign, verify } from "hono/jwt";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import type { Workbenches } from "./mechanism.js";
import { isolatedSdk } from "./isolated-sdk.js";

// This ticket authorizes fixed UI assets and the restricted page SDK, never a
// workspace path, server API, or call to the workbench's server-side handler.
export function isolatedPages(
  workbenches: Workbenches,
  site: (c: Context<AppEnv>, partition: string) => { parent: string; origin: string | null },
  mime: Record<string, string>,
) {
  const secret = randomBytes(32).toString("hex");
  const assets = new Hono<AppEnv>();
  const open = async (c: Context<AppEnv>, project: string, agent: string) => {
    const id = c.req.param("id")!;
    const tab = c.req.param("key");
    const info = await workbenches.one(project, agent, id);
    const page = info?.tabs.find((t) => t.key === tab);
    if (
      !info ||
      info.error ||
      info.enabled === false ||
      !page ||
      (!page.isolated && !info.filePreviews?.some((p) => p.tab === tab))
    )
      return c.notFound();
    // A stuck renderer for one document must not hold up a second document
    // opened with the same handler. The key selects a site, never a file grant.
    const documentKey = c.req.query("document");
    const partition = createHash("sha256")
      .update(JSON.stringify([c.var.user.userId, project, agent, info.id, tab, documentKey]))
      .digest("hex")
      .slice(0, 32);
    const { origin, parent } = site(c, partition);
    if (!origin) return c.notFound();
    const entry = page.renderer.iframe.src.split(
      "/workbenches/" + encodeURIComponent(info.id) + "/ui/",
    )[1];
    if (!entry) return c.notFound();
    const token = await sign(
      { project, agent, id: info.id, origin, parent, exp: Math.floor(Date.now() / 1000) + 3600 },
      secret,
      "HS256",
    );
    c.header("Cache-Control", "no-store");
    return c.json({ url: origin + "/workbench-frame/" + token + "/ui/" + entry });
  };
  assets.get("/:ticket/*", async (c) => {
    const data = await verify(c.req.param("ticket"), secret, "HS256").catch(() => null);
    if (
      !data ||
      typeof data.project !== "string" ||
      typeof data.agent !== "string" ||
      typeof data.id !== "string" ||
      typeof data.origin !== "string" ||
      typeof data.parent !== "string" ||
      new URL(data.origin).host !== c.req.header("host") ||
      c.req.header("sec-fetch-dest") === "serviceworker" ||
      c.req.header("service-worker")
    )
      return c.notFound();
    const prefix = "/workbench-frame/" + c.req.param("ticket") + "/";
    if (!c.req.path.startsWith(prefix)) return c.notFound();
    const resource = c.req.path.slice(prefix.length);
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Content-Security-Policy",
      [
        "default-src 'none'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src blob:",
        "font-src 'self' data: blob:",
        "worker-src 'self' blob:",
        "connect-src 'self'",
        `frame-ancestors ${data.parent}`,
        "base-uri 'none'",
        "form-action 'none'",
      ].join("; "),
    );
    if (resource === "sdk/workbench.js") {
      c.header("Content-Type", "text/javascript; charset=utf-8");
      return c.body(isolatedSdk);
    }
    if (!resource.startsWith("ui/")) return c.notFound();
    let name: string;
    try {
      name = decodeURIComponent(resource.slice(3));
    } catch {
      return c.notFound();
    }
    const file = await workbenches.uiFile(data.project, data.agent, data.id, name, true);
    if (!file || file.compiled) return c.notFound();
    c.header(
      "Content-Type",
      mime[path.extname(file.path).toLowerCase()] ?? "application/octet-stream",
    );
    return c.body(await fs.readFile(file.path));
  });
  return { open, assets };
}
