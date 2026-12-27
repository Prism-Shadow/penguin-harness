import { constants, existsSync } from "node:fs";
import { access, mkdir, realpath } from "node:fs/promises";
import path from "node:path";
import { containedFile } from "@prismshadow/penguin-library-http/contained-file";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { wire } from "@prismshadow/penguin-core/kernel";
import {
  ScopeIdsRepo,
  SCOPE_SCHEMA,
  encodeServerId,
  generateServerId,
} from "@prismshadow/penguin-library-scope";
import {
  DirectoryWorkbench,
  type WorkbenchPage,
} from "@prismshadow/penguin-library-workbench/page";
import {
  workbenchUiEntryPath,
  workbenchApiRouter,
} from "@prismshadow/penguin-library-workbench/routes";
import {
  resolveRoot,
  sharedWorkbenchDirs,
  runSegment,
  runDir,
  serverAppDir,
} from "@prismshadow/penguin-core";
import { WorkbenchPlatformTableProvider } from "./routes.js";
import { serverPackageDir } from "../plugin/library-host.js";
import { defaultWebDist } from "../config.js";
import { once } from "node:events";

export type BuildPreview = (activate: (directory: string) => Promise<string>) => Promise<string>;

// The handler runs in this process. Only open trusted packages.
export async function serveWorkbench(
  directory: string,
  previewRoot?: string,
  build?: BuildPreview,
): Promise<string> {
  const dir = await realpath(directory);
  const db = openDatabase(":memory:", [SCOPE_SCHEMA]);
  const scopeIds = wire(ScopeIdsRepo, {
    db,
    identity: { serverId: encodeServerId(generateServerId()) },
  });
  const workbench = wire(DirectoryWorkbench, {
    scopeIds,
    clock: { now: () => new Date() },
    log: { line: console.log },
    platformTable: new WorkbenchPlatformTableProvider(),
  });
  const root = previewRoot ?? resolveRoot();
  const paths = sharedWorkbenchDirs(
    serverAppDir(root),
    runDir(root),
    "standalone",
    runSegment(dir),
  );
  for (const p of Object.values(paths)) await mkdir(p, { recursive: true });
  let page: WorkbenchPage | undefined;
  let active: Hono | undefined;
  let generation = 0;
  let handling = 0;
  let loading = false;
  async function activate(directory: string) {
    const next = await workbench.open(directory, {
      pageId: page?.pageId,
      stateDir: previewRoot === undefined ? dir : paths.stateDir,
      createHost: () => ({ dataPaths: () => paths }),
    });
    const src = workbenchUiEntryPath(next);
    try {
      if (!next.main || !src?.startsWith("ui/")) throw Error("Missing handler or UI");
      const entry = await containedFile(next.dir, src);
      if (!entry) throw Error("Missing Workbench entry: " + src);
      await access(entry, constants.R_OK);
    } catch (error) {
      next.dispose();
      throw error;
    }
    // An older frame (including another tab) must never submit to a newer handler.
    const prefix = build ? "/preview/" + ++generation : "";
    const api = prefix + "/api";
    const routes = new Hono();
    // Both root-relative and page-relative assets belong to the opened directory.
    for (const ui of build ? ["/ui", prefix + "/ui"] : ["/ui"]) {
      routes.use(
        ui + "/*",
        serveStatic({
          root: path.join(next.dir, "ui"),
          rewriteRequestPath: (p) => p.slice(ui.length),
        }),
      );
    }
    if (build) {
      // A handler owns its writes until it returns a Response, not until the browser
      // finishes consuming the body (an event stream can stay open indefinitely).
      routes.use(api + "/*", async (c, run) => {
        if (loading) return c.text("Reload in progress", 503);
        handling++;
        try {
          return await run();
        } finally {
          handling--;
        }
      });
    }
    routes.route(api, workbenchApiRouter(next, api));
    const old = page;
    page = next;
    active = routes;
    old?.dispose();
    return prefix + "/" + src;
  }
  const app = new Hono();
  app.use(async (c, next) => {
    const address = server.address();
    if (!address || typeof address === "string") return c.body(null, 503);
    const host = "127.0.0.1:" + address.port;
    const origin = c.req.header("origin");
    if (
      c.req.header("host") !== host ||
      (origin && origin !== "http://" + host) ||
      c.req.header("sec-fetch-site") === "cross-site"
    )
      return c.body(null, 403);
    c.header("X-Frame-Options", "SAMEORIGIN");
    if (build) c.header("Cache-Control", "no-store");
    await next();
  });
  if (build) {
    // Compile the initial page once. Later saves are inert until the author asks to
    // reload: the new Host reads state only after the old page has had a chance to save.
    let current = await build(activate).catch((error) => String(error));
    app.get("/", (c) => c.html(previewHtml));
    app.get("/preview", (c) => (page ? c.text(current) : c.text(current, 422)));
    app.post("/preview", async (c) => {
      if (loading) return c.text("Reload in progress", 409);
      if (handling) return c.text("Workbench is busy. Retry after the request finishes.", 409);
      loading = true;
      try {
        current = await build(activate);
        return c.text(current);
      } catch (error) {
        return c.text(String(error), 422);
      } finally {
        loading = false;
      }
    });
  } else {
    const entry = await activate(dir);
    app.get("/", (c) => c.redirect(entry));
  }
  const web = process.env.PENGUIN_WEB_DIST ?? defaultWebDist();
  const pkg = serverPackageDir();
  const styles =
    pkg && !existsSync(path.join(web, "workbench-ui.css")) ? path.join(pkg, "dist") : web;
  app.get("/workbench-ui.css", serveStatic({ root: styles }));
  app.all("*", (c) => (active ? active.fetch(c.req.raw) : c.body(null, 503)));
  const server = serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing Workbench address");
  function stop() {
    page?.dispose();
    server.close();
    if ("closeAllConnections" in server) server.closeAllConnections();
    db.close();
  }
  process.once("SIGHUP", stop);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  return "http://127.0.0.1:" + address.port;
}

// Keep the draft in the real page rather than trying to serialize an application's state.
const previewHtml = `<!doctype html>
<meta charset="utf-8"><title>Workbench Preview</title>
<style>
body { display:flex; flex-direction:column; margin:0; height:100vh; font:14px system-ui }
button { align-self:flex-end; margin:6px 10px; padding:4px 10px; font:inherit; cursor:pointer }
iframe { flex:1; border:0 }
pre { white-space:pre-wrap; max-height:30vh; overflow:auto; margin:8px }
</style>
<pre role="alert">Building…</pre>
<button disabled>Load update (discard unsaved edits)</button>
<iframe title="Workbench"></iframe>
<script>
const frame = document.querySelector("iframe");
const message = document.querySelector("pre");
const apply = document.querySelector("button");
async function show(method) {
  apply.disabled = true;
  try {
    const response = await fetch("/preview", { method, cache: "no-store" });
    const text = await response.text();
    if (!response.ok) throw new Error(text);
    message.hidden = true;
    frame.src = text;
  } catch (error) {
    message.textContent = error.message;
    message.hidden = false;
  } finally {
    apply.disabled = false;
  }
}
apply.onclick = () => show("POST");
show("GET");
</script>`;
