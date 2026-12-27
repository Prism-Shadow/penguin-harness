import { existsSync } from "node:fs";
import { mkdir, realpath } from "node:fs/promises";
import path from "node:path";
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
import { DirectoryWorkbench } from "@prismshadow/penguin-library-workbench/page";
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

// The handler runs in this process. Only open trusted packages.
export async function serveWorkbench(directory: string, previewRoot?: string): Promise<string> {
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
  const page = await workbench.open(dir, {
    stateDir: previewRoot === undefined ? dir : paths.stateDir,
    createHost: () => ({ dataPaths: () => paths }),
  });
  const entry = workbenchUiEntryPath(page);
  if (!page.main || !entry?.startsWith("ui/")) throw Error("Missing handler or UI");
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
    await next();
  });
  app.get("/", (c) => c.redirect("/" + entry));
  const web = process.env.PENGUIN_WEB_DIST ?? defaultWebDist();
  const pkg = serverPackageDir();
  const styles =
    pkg && !existsSync(path.join(web, "workbench-ui.css")) ? path.join(pkg, "dist") : web;
  app.get("/workbench-ui.css", serveStatic({ root: styles }));
  app.use(
    "/ui/*",
    serveStatic({ root: path.join(dir, "ui"), rewriteRequestPath: (p) => p.slice(3) }),
  );
  app.route("/api", workbenchApiRouter(page, "/api"));
  const server = serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing Workbench address");
  function stop() {
    page.dispose();
    server.close();
    if ("closeAllConnections" in server) server.closeAllConnections();
    db.close();
  }
  process.once("SIGHUP", stop);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  return "http://127.0.0.1:" + address.port;
}
