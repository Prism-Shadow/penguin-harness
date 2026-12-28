import { constants, existsSync } from "node:fs";
import { access, cp, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { containedFile } from "@prismshadow/penguin-library-http/contained-file";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { getMimeType } from "hono/utils/mime";
import { isHtmlFile } from "@prismshadow/penguin-library-http/page-audio";
import { BUILD_DIR } from "@prismshadow/penguin-library-workbench/compile";
import { compileWorkbenchUi, hasTsxPages } from "@prismshadow/penguin-library-workbench/compile-ui";
import { withUiRuntime } from "@prismshadow/penguin-library-workbench/page-html";
import { readFolder } from "@prismshadow/penguin-library-workbench/store";
import { readWebArtifact } from "@prismshadow/penguin-hmr";
import {
  requireUiRuntime,
  type UiRuntime,
} from "@prismshadow/penguin-library-workbench/ui-runtime";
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

type TypeScript = typeof import("typescript");
export type BuildPreview = (
  activate: (directory: string, ts: TypeScript) => Promise<string>,
) => Promise<string>;

// Only Kit hands us a disposable snapshot. Finish its pages before replacing the live Host.
async function preparePreviewUi(dir: string, ts: TypeScript, load: () => Promise<UiRuntime>) {
  const folder = await readFolder(dir, path.basename(dir));
  if (!folder || !hasTsxPages(folder.files)) return;
  const runtime = await load();
  compileWorkbenchUi(ts, folder, runtime).commit();
  await cp(path.join(dir, BUILD_DIR, folder.revision, "ui"), path.join(dir, "ui"), {
    recursive: true,
  });
  for (const rel of folder.files) {
    if (!rel.startsWith("ui/") || !isHtmlFile(rel)) continue;
    const file = path.join(dir, rel);
    const html = await readFile(file, "utf8");
    await writeFile(file, withUiRuntime(html, rel.split("/").length - 2, runtime.manifest));
  }
  return runtime;
}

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
  const web = process.env.PENGUIN_WEB_DIST ?? defaultWebDist();
  let pushedRuntime: UiRuntime | undefined;
  async function loadRuntime() {
    const artifact = new URL(import.meta.url).searchParams.get("web");
    if (!artifact) return requireUiRuntime({ kind: "dir", dir: web });
    return (pushedRuntime ??= requireUiRuntime({
      kind: "mem",
      files: await readWebArtifact(artifact),
    }));
  }
  async function activate(directory: string, ts?: TypeScript) {
    const runtime = ts && (await preparePreviewUi(directory, ts, loadRuntime));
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
    if (build) {
      // Relative SDK and API links in a page must stay with the generation that served it.
      routes.get("/ui/*", (c, next) =>
        isHtmlFile(c.req.path)
          ? c.redirect(prefix + c.req.path + new URL(c.req.url).search)
          : next(),
      );
    }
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
    if (runtime) {
      const sdk = prefix + "/sdk/ui/";
      routes.get(sdk + "*", async (c) => {
        const rel = c.req.path.slice(sdk.length);
        const file = await runtime.file(rel);
        if (!file) return c.notFound();
        return new Response(Buffer.from(file.body), {
          headers: { "Content-Type": getMimeType(rel) ?? "application/octet-stream" },
        });
      });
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
