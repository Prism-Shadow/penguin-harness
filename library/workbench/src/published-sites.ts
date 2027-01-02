/**
 * Pluggable static site-host port (`SiteHost`), Astro-style prerender snapshot builder
 * (`snapshotPublishedSite`), and non-blocking lifecycle notifications (`notifySiteLifecycle`).
 *
 * `library/workbench` never owns static-site storage or HTTP serving: external host plugins
 * implement `SiteHost` (e.g. Cloudflare Pages, S3/R2, or a standalone static host).
 */
import fsp from "node:fs/promises";
import path from "node:path";
import { containedFile, isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { isHtmlFile } from "@prismshadow/penguin-library-http/page-audio";
import type { WorkbenchMain } from "./mechanism.js";
import { workbenchUiEntryPath, type WorkbenchPage } from "./page.js";
import { withSiteState } from "./page-html.js";
import { UI_DIR } from "./store.js";
import { requireUiRuntime, type WebFiles } from "./ui-runtime.js";

export interface WorkbenchPublication {
  id: string;
  url: string;
  publishedAt: string;
  /** Publishing mode/provider reported by the site host (e.g. "static", "cloudflare-pages", "s3"). */
  mode?: string;
  /** Optional host-defined metadata forwarded to workbench main notifications. */
  meta?: Record<string, unknown>;
}

export interface PublishedSiteAssets {
  title: string;
  entry: string;
  assets: ReadonlyMap<string, Blob>;
}

export interface SiteHost {
  list(owner: string): Promise<WorkbenchPublication[]>;
  deploy(owner: string, site: PublishedSiteAssets): Promise<WorkbenchPublication>;
  withdraw(owner: string, id: string): Promise<boolean>;
}

/**
 * Collects a live `WorkbenchPage`'s servable `ui/` assets and, when the package provides an
 * optional Astro-style `WorkbenchPrerender` entry, bakes its initial UI state or prerendered
 * static files into the immutable site bundle.
 */
export async function snapshotPublishedSite(
  page: WorkbenchPage,
  at: string,
  web?: WebFiles,
): Promise<PublishedSiteAssets> {
  let entry = workbenchUiEntryPath(page);
  if (!entry || !isHtmlFile(entry)) {
    throw new HttpError(409, "not_publishable", "This Workbench has no HTML ui/ entry page.");
  }
  let title = firstTabTitle(page) || path.basename(page.dir);
  const assets = await readVerifiedUiDir(page.dir, page.uiSubdir);
  if (page.prerender) {
    let out;
    try {
      out = await page.prerender.prerender({ at, entry, title });
    } catch (err) {
      throw new HttpError(
        409,
        "prerender_failed",
        err instanceof Error ? err.message : "Could not prerender this page.",
      );
    }
    if (out.title) title = out.title;
    if (out.entry) {
      if (!isSafeRelPath(out.entry) || !isHtmlFile(out.entry)) {
        throw new HttpError(409, "prerender_failed", "Invalid prerendered entry path.");
      }
      entry = out.entry;
    }
    if (out.files) {
      for (const [rel, content] of Object.entries(out.files)) {
        if (!isSafeRelPath(rel)) {
          throw new HttpError(409, "prerender_failed", `Invalid prerendered file path: ${rel}`);
        }
        assets.set(rel, new Blob([content]));
      }
    }
    if (out.state !== undefined) {
      const entryBlob = assets.get(entry);
      if (!entryBlob) {
        throw new HttpError(409, "not_publishable", "This Workbench entry page is missing.");
      }
      assets.set(entry, new Blob([withSiteState(await entryBlob.text(), out.state)]));
    }
  }
  if (!assets.has(entry)) {
    throw new HttpError(409, "not_publishable", "This Workbench entry page is missing.");
  }
  if (page.kind === "tsx" && web) {
    const runtime = requireUiRuntime(web);
    for (const [name, bytes] of await runtime.publicFiles()) {
      assets.set(`sdk/ui/${name}`, new Blob([bytes]));
    }
  }
  if (web) {
    const css = "workbench-ui.css";
    if (web.kind === "dir") {
      const file = await containedFile(web.dir, css);
      if (file) assets.set(css, new Blob([await fsp.readFile(file)]));
    } else {
      const bytes = web.files.get(css);
      if (bytes) assets.set(css, new Blob([new Uint8Array(bytes)]));
    }
  }
  return { title, entry, assets };
}

/**
 * Non-blocking lifecycle notification delivered to `WorkbenchMain.handle`.
 * A workbench has no veto power over publication or withdrawal: 404s and handler errors are ignored.
 */
export async function notifySiteLifecycle(
  main: WorkbenchMain | null,
  event: "published" | "withdrawn",
  payload: Record<string, unknown>,
): Promise<void> {
  if (!main) return;
  try {
    await main.handle({
      method: "POST",
      path: `/_site/${event}`,
      query: {},
      headers: { "content-type": "application/json" },
      body: payload,
    });
  } catch {
    // Notification only; workbench main cannot reject a publish or withdrawal.
  }
}

function firstTabTitle(page: WorkbenchPage): string {
  for (const manifest of page.manifests) {
    const tabs = manifest.contributes["WebModule.sessionTabs"];
    if (!Array.isArray(tabs)) continue;
    for (const tab of tabs) {
      const title = (tab as { title?: unknown } | null)?.title;
      if (typeof title === "string" && title.trim() !== "") return title.trim();
    }
  }
  return "";
}

/** Verifies `<dir>/<uiSubdir>` stays strictly inside `<dir>` once, then reads all non-linked files into `ui/<rel>`. */
async function readVerifiedUiDir(dir: string, uiSubdir: string): Promise<Map<string, Blob>> {
  const assets = new Map<string, Blob>();
  if (!isSafeRelPath(uiSubdir)) return assets;
  const root = path.resolve(dir, uiSubdir);
  try {
    const [realDir, realRoot] = await Promise.all([fsp.realpath(dir), fsp.realpath(root)]);
    if (realRoot !== path.resolve(realDir, uiSubdir)) return assets;
  } catch {
    return assets;
  }
  const walk = async (cur: string): Promise<void> => {
    const entries = await fsp.readdir(cur, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const rel = path.relative(root, full).split(path.sep).join("/");
        assets.set(`${UI_DIR}/${rel}`, new Blob([await fsp.readFile(full)]));
      }
    }
  };
  await walk(root);
  return assets;
}
