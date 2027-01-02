/**
 * Pluggable static site-host port (`SiteHost`), directory-native static site staging
 * (`stagePublishedSite`), and non-blocking lifecycle notifications (`notifySiteLifecycle`).
 *
 * Every static site crosses the boundary as a standard directory on disk (`dir` + `entry`),
 * matching Astro / Vite / esbuild / Cloudflare Pages / S3 / Caddy natively without loading
 * binary assets into RAM (`Map<string, Blob>`) or inventing a platform state-hydration format.
 */
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { containedFile, isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { isHtmlFile } from "@prismshadow/penguin-library-http/page-audio";
import type { WorkbenchMain } from "./mechanism.js";
import { workbenchUiEntryPath, type WorkbenchPage } from "./page.js";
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

export interface SiteHost {
  list(owner: string): Promise<WorkbenchPublication[]>;
  deploy(
    owner: string,
    dir: string,
    meta: { title: string; entry: string },
  ): Promise<WorkbenchPublication>;
  withdraw(owner: string, id: string): Promise<boolean>;
}

export interface StagedSite {
  dir: string;
  title: string;
  entry: string;
  cleanup(): Promise<void>;
}

/**
 * Stages a self-contained static site directory for `page`:
 * - When `page.siteBuilder` is provided, delegates emitting `outDir` to the workbench's own
 *   builder (Astro, Vite, esbuild, or custom HTML/asset emitter).
 * - Otherwise copies the verified servable `ui/` directory directly (zero double compilation).
 */
export async function stagePublishedSite(
  page: WorkbenchPage,
  target: { path: string; query: Record<string, string> },
  web?: WebFiles,
): Promise<StagedSite> {
  const uiDir = await verifyUiRoot(page.dir, page.uiSubdir);
  if (uiDir === null) {
    throw new HttpError(409, "not_publishable", "This Workbench has no servable ui/ directory.");
  }
  const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-site-"));
  const cleanup = async () => {
    await fsp.rm(outDir, { recursive: true, force: true });
  };
  try {
    let title = firstTabTitle(page) || path.basename(page.dir);
    let entry: string | null;
    if (page.siteBuilder) {
      let built;
      try {
        built = await page.siteBuilder.buildSite({
          outDir,
          uiDir,
          path: target.path,
          query: target.query,
        });
      } catch (err) {
        throw new HttpError(
          409,
          "site_build_failed",
          err instanceof Error ? err.message : "Could not build static site for this page.",
        );
      }
      if (built.title) title = built.title;
      entry = built.entry;
    } else {
      entry = workbenchUiEntryPath(page);
      if (!entry || !isHtmlFile(entry)) {
        throw new HttpError(409, "not_publishable", "This Workbench has no HTML ui/ entry page.");
      }
      await copyNonLinkedDir(uiDir, path.join(outDir, UI_DIR));
    }

    if (!entry || !isSafeRelPath(entry) || !isHtmlFile(entry)) {
      throw new HttpError(409, "site_build_failed", "Invalid static site HTML entry path.");
    }
    if ((await containedFile(outDir, entry)) === null) {
      throw new HttpError(409, "not_publishable", "This Workbench entry page is missing.");
    }

    if (page.kind === "tsx" && web) {
      const runtime = requireUiRuntime(web);
      for (const [name, bytes] of await runtime.publicFiles()) {
        const dest = path.join(outDir, "sdk", "ui", ...name.split("/"));
        await fsp.mkdir(path.dirname(dest), { recursive: true });
        await fsp.writeFile(dest, bytes);
      }
    }
    if (web) {
      const css = "workbench-ui.css";
      const dest = path.join(outDir, css);
      const exists = await fsp.access(dest).then(
        () => true,
        () => false,
      );
      if (!exists) {
        if (web.kind === "dir") {
          const file = await containedFile(web.dir, css);
          if (file) await fsp.copyFile(file, dest);
        } else {
          const bytes = web.files.get(css);
          if (bytes) await fsp.writeFile(dest, bytes);
        }
      }
    }

    return { dir: outDir, title, entry, cleanup };
  } catch (err) {
    await cleanup();
    throw err;
  }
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

async function verifyUiRoot(dir: string, uiSubdir: string): Promise<string | null> {
  if (!isSafeRelPath(uiSubdir)) return null;
  const root = path.resolve(dir, uiSubdir);
  try {
    const [realDir, realRoot] = await Promise.all([fsp.realpath(dir), fsp.realpath(root)]);
    return realRoot === path.resolve(realDir, uiSubdir) ? realRoot : null;
  } catch {
    return null;
  }
}

async function copyNonLinkedDir(src: string, dest: string): Promise<void> {
  await fsp.mkdir(dest, { recursive: true });
  const entries = await fsp.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyNonLinkedDir(from, to);
    } else if (entry.isFile()) {
      await fsp.copyFile(from, to);
    }
  }
}
