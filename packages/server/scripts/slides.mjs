import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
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
import table from "../src/ifaces.json" with { type: "json" };

// Only the bundled Slides workbench is trusted. Its handler runs in this process.
const dir = path.resolve(
  import.meta.dirname,
  "../../../plugins/use-bento-slides/workbenches/slides",
);
if (!process.argv[2]) throw Error("Usage: pnpm slides <storage-directory>");
const root = path.resolve(process.argv[2]);
const db = new DatabaseSync(":memory:");
for (const stmt of SCOPE_SCHEMA) if ("sql" in stmt) db.exec(stmt.sql);
const scopeIds = wire(ScopeIdsRepo, {
  db: { prepare: db.prepare.bind(db), exec: db.exec.bind(db) },
  identity: { serverId: encodeServerId(generateServerId()) },
});
const workbench = wire(DirectoryWorkbench, {
  scopeIds,
  clock: { now: () => new Date() },
  log: { line: console.log },
  platformTable: { table: () => table },
});
const paths = {
  dataDir: path.join(root, "data"),
  cacheDir: path.join(root, "cache"),
  stateDir: path.join(root, "state"),
};
for (const p of Object.values(paths)) await mkdir(p, { recursive: true });
const page = await workbench.open(dir, { createHost: () => ({ dataPaths: () => paths }) });
const entry = workbenchUiEntryPath(page);
if (!page.main || !entry?.startsWith("ui/")) throw Error("Missing handler or UI");
const app = new Hono();
app.use(async (c, next) => {
  const address = server.address();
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
app.get("/workbench-ui.css", async (c) =>
  c.body(await readFile(new URL("../../web/public/workbench-ui.css", import.meta.url)), 200, {
    "content-type": "text/css",
  }),
);
app.use(
  "/ui/*",
  serveStatic({ root: path.join(dir, "ui"), rewriteRequestPath: (p) => p.slice(3) }),
);
app.route("/api", workbenchApiRouter(page, "/api"));
const server = serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch }, ({ port }) => {
  console.log("http://127.0.0.1:" + port);
});
function stop() {
  page.dispose();
  server.close();
  server.closeAllConnections();
  db.close();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
