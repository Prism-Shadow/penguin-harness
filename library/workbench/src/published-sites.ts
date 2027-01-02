/**
 * Pluggable site-host port (`SiteHost`) and `snapshotPublishedSite(page, at, web?)` over a live
 * `WorkbenchPage`.
 *
 * `library/workbench` never owns static-site storage or HTTP serving: external host plugins
 * implement `SiteHost` (e.g. Cloudflare Pages, S3/R2, or a standalone local static host).
 */
import fsp from "node:fs/promises";
import path from "node:path";
import { containedFile } from "@prismshadow/penguin-library-http/contained-file";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { isHtmlFile } from "@prismshadow/penguin-library-http/page-audio";
import { workbenchUiEntryPath, type WorkbenchPage } from "./page.js";
import { UI_DIR } from "./store.js";
import { requireUiRuntime, type WebFiles } from "./ui-runtime.js";

export interface WorkbenchPublication {
  id: string;
  url: string;
  publishedAt: string;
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

/** Snapshot a live `WorkbenchPage`'s servable UI assets (and optional `main.publicData(at)`) for static publication. */
export async function snapshotPublishedSite(
  page: WorkbenchPage,
  at: string,
  web?: WebFiles,
): Promise<PublishedSiteAssets> {
  const entry = workbenchUiEntryPath(page);
  if (!entry || !isHtmlFile(entry) || (!page.main?.publicData && page.kind !== "static")) {
    throw new HttpError(409, "not_publishable", "This Workbench does not offer a standalone site.");
  }
  let title = firstTabTitle(page) || path.basename(page.dir);
  let data: string | undefined;
  if (page.main?.publicData) {
    try {
      const selection = await page.main.publicData(at);
      title = selection.title;
      data = JSON.stringify(selection.data);
    } catch (err) {
      throw new HttpError(
        409,
        "selection_unavailable",
        err instanceof Error ? err.message : "Check the selected page.",
      );
    }
    if (!data || data === "null") {
      throw new HttpError(409, "missing_data", "No public data selected.");
    }
  }
  const assets = await readContainedUiDir(page.dir, page.uiSubdir);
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
  if (data !== undefined) assets.set("ui/site.json", new Blob([data]));
  return { title, entry, assets };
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

/** Reads every regular, non-linked file inside `<dir>/<uiSubdir>` via `containedFile` into `ui/<rel>`. */
async function readContainedUiDir(dir: string, uiSubdir: string): Promise<Map<string, Blob>> {
  const assets = new Map<string, Blob>();
  const root = path.join(dir, ...uiSubdir.split("/"));
  const walk = async (cur: string, prefix: string): Promise<void> => {
    let entries;
    try {
      entries = await fsp.readdir(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(path.join(cur, entry.name), rel);
      } else if (entry.isFile()) {
        const verified = await containedFile(dir, `${uiSubdir}/${rel}`);
        if (verified) assets.set(`${UI_DIR}/${rel}`, new Blob([await fsp.readFile(verified)]));
      }
    }
  };
  await walk(root, "");
  return assets;
}
