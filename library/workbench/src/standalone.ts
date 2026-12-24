/**
 * Generic standalone Workbench runner: boots ANY standard Workbench folder (`package.json` +
 * `index.ts` + `ui/`) as a standalone `PlatformBundle` (`standalone: true`) over `HmrHost`
 * using the same `@prismshadow/penguin-core/kernel` `bootModules` mechanism as `WorkbenchService`,
 * without requiring SQLite, Projects, or Agents.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { bootModules, parseManifest } from "@prismshadow/penguin-core/kernel";
import type {
  AnyIface,
  AnyImpl,
  IfaceTable,
  Impl,
  Json,
  ModuleDef,
  ModuleTree,
  Resources,
} from "@prismshadow/penguin-core/kernel";
import type { WorkbenchHost, WorkbenchMain } from "./mechanism.js";
import type { WorkbenchRequest, WorkbenchResponse } from "./workbench.js";

/** Structural `PlatformBundle` shape consumed by `HmrHost` (keeps `library/workbench` independent of `packages/hmr`). */
export interface StandalonePlatformBundle {
  id: string;
  standalone: true;
  iface: AnyIface;
  impl: AnyImpl;
  context: Json;
}

const HOST_MODULE = "Host";
const WEB_MODULE = "WebModule";
const ROOT_MODULE = "Workbench";
const HOST_IFACE = "penguin#WorkbenchHost";
const MAIN_IFACE = "penguin#WorkbenchMain";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

const STANDALONE_IFACES: IfaceTable = {
  types: {},
  ifaces: {
    [HOST_IFACE]: { name: "WorkbenchHost", methods: {}, slots: {} },
    [MAIN_IFACE]: { name: "WorkbenchMain", methods: {}, slots: {} },
  },
};

const WEB_SLOTS_DECL = {
  name: "WorkbenchWebSlots",
  methods: {},
  slots: { sessionTabs: { data: "unknown" } },
};

const anySchema = {
  strictParse: (doc: unknown) => ({ ok: true as const, value: doc === undefined ? {} : doc }),
  describe: () => ({ kind: "any" as const }),
};

const StandalonePlatformIface = {
  kind: "iface" as const,
  name: "platform",
  version: 1,
  context: anySchema,
  methods: ["park", "http"] as const,
  children: {},
  migrations: {},
};

export interface StandaloneWorkbenchRuntime {
  /** Directory containing `package.json`, `index.ts` (or `index.js`), and `ui/`. */
  workbenchDir: string;
  /** Standard `WorkbenchHost` surface injected into `Host.host`. */
  host: WorkbenchHost;
  /** Optional request gate applied to `/api/*` requests (return a Response to reject, null to allow). */
  guardApi?: (request: Request) => Response | null;
  /** Optional teardown hook invoked when the standalone App is disposed. */
  onDispose?: () => void;
}

export interface StandaloneWorkbenchOptions {
  id: string;
  /** Resolves the Workbench directory and host surface when `HmrHost` boots the bundle. */
  setup: (resources: Resources) => Promise<StandaloneWorkbenchRuntime> | StandaloneWorkbenchRuntime;
}

interface RawWorkbenchExport {
  modules?: Record<
    string,
    {
      create: (ctx: {
        use: Record<string, unknown>;
        effect: (fn: () => void | (() => void)) => void;
      }) => Record<string, unknown> | Promise<Record<string, unknown>>;
    }
  >;
}

async function bootWorkbenchFolder(
  dir: string,
  host: WorkbenchHost,
  resources: Resources,
): Promise<{ tree: ModuleTree; main: WorkbenchMain; uiDir: string }> {
  const pkg = JSON.parse(await fsp.readFile(path.join(dir, "package.json"), "utf8")) as {
    penguin?: { modules?: unknown };
  };
  const rawModules = pkg.penguin?.modules;
  if (!Array.isArray(rawModules) || rawModules.length === 0) {
    throw new Error(`workbench ${dir}/package.json must declare penguin.modules`);
  }
  const manifests = rawModules.map((m) => parseManifest(m));
  const rootManifest = manifests.find((m) => m.name === ROOT_MODULE);
  if (!rootManifest) throw new Error(`workbench ${dir} missing root module '${ROOT_MODULE}'`);

  const entry = ["index.js", "index.mjs", "index.ts"]
    .map((f) => path.join(dir, f))
    .find((p) => fs.existsSync(p));
  if (!entry) throw new Error(`workbench ${dir} missing index.ts / index.js`);

  const mod = entry.endsWith(".ts")
    ? ((await import(
        `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(await fsp.readFile(entry, "utf8"))).toString("base64")}`,
      )) as { default?: RawWorkbenchExport })
    : ((await import(pathToFileURL(entry).href)) as { default?: RawWorkbenchExport });
  const defs = mod.default?.modules;
  if (!defs?.[ROOT_MODULE]?.create) {
    throw new Error(`workbench ${entry} must default-export { modules: { Workbench: { create } } }`);
  }

  const rootDef: ModuleDef = {
    manifest: rootManifest,
    create: (ctx) => defs[ROOT_MODULE]!.create(ctx as never) as never,
  };

  const tree = await bootModules(rootDef, {
    ifaces: STANDALONE_IFACES,
    resources,
    published: {
      ifaces: {
        [HOST_MODULE]: { host: STANDALONE_IFACES.ifaces[HOST_IFACE]! },
        [WEB_MODULE]: { web: WEB_SLOTS_DECL },
      },
      values: { [HOST_MODULE]: { host }, [WEB_MODULE]: { web: {} } },
    },
  });

  const mainAlias = Object.entries(rootManifest.provides).find(([, ref]) => ref === MAIN_IFACE)?.[0];
  if (!mainAlias) throw new Error(`workbench ${dir} must provide ${MAIN_IFACE}`);
  return { tree, main: tree.api<WorkbenchMain>(ROOT_MODULE, mainAlias), uiDir: path.join(dir, "ui") };
}

async function toWorkbenchRequest(request: Request, apiPath: string): Promise<WorkbenchRequest> {
  const url = new URL(request.url);
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => {
    if (k !== "cookie" && k !== "authorization") headers[k] = v;
  });
  let body: unknown = null;
  let bytes: Uint8Array | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const raw = new Uint8Array(await request.arrayBuffer());
    if (raw.byteLength > 0) {
      const ct = (request.headers.get("content-type") ?? "").toLowerCase();
      if (ct.includes("application/json")) {
        body = JSON.parse(Buffer.from(raw).toString("utf8"));
      } else {
        bytes = raw;
      }
    }
  }
  return {
    method: request.method,
    path: apiPath,
    query: Object.fromEntries(url.searchParams.entries()),
    headers,
    body,
    ...(bytes ? { bytes } : {}),
  };
}

function fromWorkbenchResponse(res: WorkbenchResponse): Response {
  const status = res.status ?? 200;
  const headers = new Headers();
  let explicitCt = false;
  for (const [k, v] of Object.entries(res.headers ?? {})) {
    if (k.toLowerCase() === "set-cookie") continue;
    if (k.toLowerCase() === "content-type") explicitCt = true;
    headers.set(k, v);
  }
  if (res.bytes !== undefined) {
    return new Response(new Uint8Array(res.bytes), { status, headers });
  }
  if (explicitCt && typeof res.body === "string") {
    return new Response(res.body, { status, headers });
  }
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(res.body ?? null), { status, headers });
}

async function serveUiFile(uiDir: string, reqPath: string): Promise<Response | null> {
  const rel = reqPath === "/" || reqPath === "/ui" || reqPath === "/ui/"
    ? "index.html"
    : reqPath.startsWith("/ui/")
      ? reqPath.slice("/ui/".length)
      : reqPath.replace(/^\/+/, "");
  const root = path.resolve(uiDir);
  const abs = path.resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) return new Response(null, { status: 403 });
  const data = await fsp.readFile(abs).catch(() => null);
  if (data === null) return null;
  const ext = path.extname(abs).toLowerCase();
  return new Response(new Uint8Array(data), {
    status: 200,
    headers: {
      "content-type": MIME_TYPES[ext] ?? "application/octet-stream",
      "cache-control": "no-store",
    },
  });
}

/** Wraps any standard Workbench folder into a standalone `PlatformBundle` for `HmrHost`. */
export function workbenchAsPlatformBundle(options: StandaloneWorkbenchOptions): StandalonePlatformBundle {
  const impl: Impl<
    {
      park(): { motd: string };
      http(request: Request): Promise<Response | null>;
      business(): null;
      shutdown(): Promise<void>;
      drained(): undefined;
    },
    Json
  > = {
    async create(ctx) {
      const resources = ctx.resources as Resources;
      const runtime = await options.setup(resources);
      const { tree, main, uiDir } = await bootWorkbenchFolder(
        runtime.workbenchDir,
        runtime.host,
        resources,
      );
      let disposed = false;
      const dispose = () => {
        if (disposed) return;
        disposed = true;
        try {
          tree.dispose();
        } finally {
          runtime.onDispose?.();
        }
      };
      ctx.effect(() => dispose);

      return {
        park: () => ({ motd: options.id }),
        business: () => null,
        shutdown: async () => dispose(),
        drained: () => undefined,
        async http(request: Request): Promise<Response | null> {
          const { pathname } = new URL(request.url);
          if (pathname === "/api" || pathname.startsWith("/api/")) {
            const refused = runtime.guardApi?.(request);
            if (refused) return refused;
            const apiPath = pathname.slice("/api".length) || "/";
            const wbReq = await toWorkbenchRequest(request, apiPath);
            return fromWorkbenchResponse(await main.handle(wbReq));
          }
          if (request.method === "GET" || request.method === "HEAD") {
            return serveUiFile(uiDir, pathname);
          }
          return null;
        },
      };
    },
  };

  return {
    id: options.id,
    standalone: true,
    iface: StandalonePlatformIface as never,
    impl: impl as never,
    context: {},
  };
}
