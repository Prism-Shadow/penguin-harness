/**
 * Pre-boot static UI responder mounted at the listener boundary (`src/index.ts`) right after
 * `bindServer` (~55ms) so browsers can fetch `index.html`, hashed `/assets/*`, and already-cached
 * content-addressed `/assets/modules/<specifier>/<hash>/*` chunks in parallel with full server boot.
 *
 * Strictly zero business/SQLite/core/HMR/library imports so `dist/index.js` stays inside the
 * pre-bind static boundary. Fail-closed: returns `null` (falling through to `startingResponse()`
 * 503) for `/api/*`, `/preview/*`, `/app/*`, `/assets/modules.json`, preview hosts
 * (`127.0.0.1`/`[::1]`), non-GET/HEAD requests, missing `webDist`, or roots with an active pushed
 * Web App in `harness.json`.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

const PLUGIN_MODULE_EXTS = new Set([".js", ".mjs", ".json", ".map"]);

/** Kept identical to `@prismshadow/penguin-library-http/page-csp` (`WEB_APP_CSP`) without crossing the pre-bind boundary. */
const WEB_APP_CSP =
  "font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'";

function defaultWebDist(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const bundled = path.resolve(here, "..", "web-dist");
  if (fs.existsSync(bundled)) return bundled;
  return path.resolve(here, "..", "..", "web", "dist");
}

function hasPushedWeb(root: string): boolean {
  try {
    const raw = fs.readFileSync(path.join(root, "harness.json"), "utf8");
    const doc = JSON.parse(raw) as {
      current?: string;
      versions?: Record<string, { web?: unknown }>;
    };
    if (typeof doc.current !== "string") return false;
    return doc.versions?.[doc.current]?.web != null;
  } catch {
    return false;
  }
}

function isPreviewHost(hostHeader: string | null): boolean {
  if (!hostHeader) return true;
  const raw = hostHeader.trim().toLowerCase();
  const host = raw.startsWith("[")
    ? raw.slice(1, raw.indexOf("]") === -1 ? raw.length : raw.indexOf("]"))
    : raw.split(":")[0]!;
  return host === "127.0.0.1" || host === "::1";
}

/** Matches `safeSpecifierDir` in `@prismshadow/penguin-library-plugin/web-compile`. */
function safeSpecifierDir(specifier: string): string {
  return specifier.replace(/^@/, "_at_").replace(/[^A-Za-z0-9._-]/g, "__");
}

function realOr(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function parsePluginModuleAsset(
  reqPath: string,
): { specifier: string; hash: string; relPath: string } | null {
  const prefix = "/assets/modules/";
  if (!reqPath.startsWith(prefix)) return null;
  const rest = reqPath.slice(prefix.length);
  if (rest === "" || rest.includes("\0") || rest.includes("\\")) return null;
  const parts = rest.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  const isScoped = parts[0]!.startsWith("@");
  const specLen = isScoped ? 2 : 1;
  if (parts.length < specLen + 2) return null;
  const specifier = parts.slice(0, specLen).join("/");
  const hash = parts[specLen]!;
  if (!/^[0-9a-f]{16}$/.test(hash)) return null;
  const relPath = parts.slice(specLen + 1).join("/");
  const ext = path.extname(relPath).toLowerCase();
  if (!PLUGIN_MODULE_EXTS.has(ext)) return null;
  return { specifier, hash, relPath };
}

function ifNoneMatchHits(header: string | null, etag: string): boolean {
  if (!header) return false;
  const stripWeak = (v: string) => v.trim().replace(/^W\//, "");
  const target = stripWeak(etag);
  for (const part of header.split(",")) {
    const trimmed = part.trim();
    if (trimmed === "*" || stripWeak(trimmed) === target) return true;
  }
  return false;
}

function respondStatic(
  request: Request,
  content: Buffer,
  servedPath: string,
  etag: string,
): Response {
  const ext = path.extname(servedPath).toLowerCase();
  const cacheControl = servedPath.startsWith("assets/")
    ? "public, max-age=31536000, immutable"
    : "no-cache";
  const headers = new Headers({
    "cache-control": cacheControl,
    etag,
  });
  if (ext === ".html") headers.set("content-security-policy", WEB_APP_CSP);
  if (ifNoneMatchHits(request.headers.get("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers });
  }
  headers.set("content-type", CONTENT_TYPES[ext] ?? "application/octet-stream");
  return new Response(request.method === "HEAD" ? null : new Uint8Array(content), {
    status: 200,
    headers,
  });
}

/**
 * Returns a pre-boot fast static UI handler for `bindServer`, or `undefined` when static Web UI
 * cannot be served safely before `boot.js` (missing `index.html` or active pushed web archive).
 */
export function createFastUiResponder(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
): ((request: Request) => Promise<Response | null>) | undefined {
  const webDist = path.resolve(env.PENGUIN_WEB_DIST ?? defaultWebDist());
  const indexPath = path.join(webDist, "index.html");
  if (!fs.existsSync(indexPath)) return undefined;
  if (hasPushedWeb(root)) return undefined;

  const webDistReal = realOr(webDist);
  const pluginWebCacheDir = path.join(root, ".cache", "plugin-web");

  return async (request: Request): Promise<Response | null> => {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    if (isPreviewHost(request.headers.get("host"))) return null;

    let reqPath: string;
    try {
      reqPath = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return null;
    }
    if (
      reqPath.startsWith("/api/") ||
      reqPath === "/api" ||
      reqPath.startsWith("/preview/") ||
      reqPath === "/preview" ||
      reqPath.startsWith("/app/") ||
      reqPath === "/assets/modules.json"
    ) {
      return null;
    }

    // Content-addressed precompiled plugin browser assets from `<root>/.cache/plugin-web`.
    const modAsset = parsePluginModuleAsset(reqPath);
    if (modAsset !== null) {
      const outDir = path.resolve(
        pluginWebCacheDir,
        safeSpecifierDir(modAsset.specifier),
        modAsset.hash,
      );
      if (!fs.existsSync(path.join(outDir, ".ok"))) return null;
      const base = realOr(outDir);
      const target = path.resolve(base, ...modAsset.relPath.split("/"));
      if (!target.startsWith(base + path.sep)) return null;
      const targetReal = realOr(target);
      if (!targetReal.startsWith(base + path.sep)) return null;
      try {
        const content = await fsp.readFile(targetReal);
        return respondStatic(
          request,
          content,
          `assets/modules/${modAsset.specifier}/${modAsset.hash}/${modAsset.relPath}`,
          `"${modAsset.hash}:${modAsset.relPath}"`,
        );
      } catch {
        return null;
      }
    }

    // Static file or SPA fallback from packaged `webDist`.
    const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
    const resolved = path.resolve(webDistReal, rel);
    if (!resolved.startsWith(webDistReal + path.sep) && resolved !== webDistReal) return null;

    let filePath = resolved;
    let servedRel = rel;
    try {
      const st = await fsp.stat(filePath);
      if (!st.isFile()) {
        filePath = indexPath;
        servedRel = "index.html";
      }
    } catch {
      if (rel.startsWith("assets/") || path.extname(rel) !== "") return null;
      filePath = indexPath;
      servedRel = "index.html";
    }

    const fileReal = realOr(filePath);
    if (!fileReal.startsWith(webDistReal + path.sep)) return null;

    try {
      // Single handle for stat + read so ETag matches `app.ts` (`W/"<size>-<mtimeMs>"`).
      const handle = await fsp.open(fileReal, "r");
      try {
        const st = await handle.stat();
        const content = await handle.readFile();
        const etag = `W/"${content.byteLength}-${Math.round(st.mtimeMs)}"`;
        return respondStatic(request, content, servedRel, etag);
      } finally {
        await handle.close();
      }
    } catch {
      return null;
    }
  };
}
