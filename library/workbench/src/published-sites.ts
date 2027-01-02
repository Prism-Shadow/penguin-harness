/**
 * Pluggable site-host contract (`SiteHost`), pure async filesystem snapshot store (`fileSiteStore`),
 * and `snapshotPublishedSite(page, at)` over a live `WorkbenchPage`.
 *
 * Each published version lands in an immutable directory `<root>/sites/public/<id>/` via atomic
 * directory rename. Retired IDs stay recorded under `.published-sites/retired/<id>` via
 * `O_CREAT|O_EXCL` so an origin/slug is never reissued after withdrawal. HTTP serving belongs
 * to the caller's hosting provider or static server, never to `library/workbench`.
 */
import crypto, { createHash } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { isHtmlFile } from "@prismshadow/penguin-library-http/page-audio";
import { workbenchUiEntryPath, type WorkbenchPage } from "./page.js";
import { UI_DIR } from "./store.js";

export interface WorkbenchPublication {
  id: string;
  url: string;
  publishedAt: string;
}

export interface SiteHost {
  list(): WorkbenchPublication[] | Promise<WorkbenchPublication[]>;
  withdraw(id: string): Promise<boolean>;
  deploy(assets: ReadonlyMap<string, Blob>, title: string, entry: string): Promise<URL>;
}

/** Snapshot a live `WorkbenchPage`'s servable UI assets (and optional `main.publicData(at)`) for static publication. */
export async function snapshotPublishedSite(
  page: WorkbenchPage,
  at: string,
): Promise<{ title: string; entry: string; assets: Map<string, Blob> }> {
  const entry = workbenchUiEntryPath(page);
  if (!entry || !isHtmlFile(entry) || (!page.main?.publicData && page.kind !== "static")) {
    throw new HttpError(409, "not_publishable", "This Workbench does not offer a standalone site.");
  }
  if (!page.uiDir) {
    throw new HttpError(409, "not_publishable", "This Workbench has no servable ui/ directory.");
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
  const assets = await readUiDir(page.uiDir);
  if (!assets.has(entry)) {
    throw new HttpError(409, "not_publishable", "This Workbench entry page is missing.");
  }
  if (page.uiRuntime) {
    for (const [name, bytes] of await page.uiRuntime.publicFiles()) {
      assets.set(`sdk/ui/${name}`, new Blob([bytes]));
    }
  }
  const css = await page.baseCss?.();
  if (css) assets.set("workbench-ui.css", new Blob([css]));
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

/** Reads every regular, non-linked file under a resolved servable `ui/` root into `ui/<rel>`. */
async function readUiDir(root: string): Promise<Map<string, Blob>> {
  const assets = new Map<string, Blob>();
  const walk = async (dir: string, prefix: string): Promise<void> => {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, rel);
      } else if (entry.isFile()) {
        assets.set(`${UI_DIR}/${rel}`, new Blob([await fsp.readFile(full)]));
      }
    }
  };
  await walk(root, "");
  return assets;
}

/** Pure async filesystem snapshot store backed by `<root>/sites/public/<id>/`, with caller-supplied base URL. */
export function fileSiteStore(
  root: string,
  baseUrl: string | (() => string),
): (owner: string) => SiteHost {
  const sitesDir = path.join(root, "sites", "public");
  const metaDir = path.join(root, ".published-sites");
  const retiredDir = path.join(metaDir, "retired");
  const ownerHash = (owner: string) => createHash("sha256").update(owner).digest("hex");
  const ownerMetaPath = (owner: string, id: string) =>
    path.join(metaDir, ownerHash(owner), `${id}.json`);
  const base = () => (typeof baseUrl === "function" ? baseUrl() : baseUrl).replace(/\/+$/, "");
  const siteUrl = (id: string, entry: string) => `${base()}/${id}/${entry}`;

  let lock: Promise<void> = Promise.resolve();
  const enqueue = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = lock.then(fn, fn);
    lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  async function readEntry(file: string): Promise<string | null> {
    try {
      const raw = JSON.parse(await fsp.readFile(file, "utf8")) as { entry?: unknown };
      return typeof raw.entry === "string" && isSafeRelPath(raw.entry) ? raw.entry : null;
    } catch {
      return null;
    }
  }

  return (owner: string): SiteHost => {
    const ownDir = path.join(metaDir, ownerHash(owner));
    return {
      async list(): Promise<WorkbenchPublication[]> {
        let names: string[];
        try {
          names = await fsp.readdir(ownDir);
        } catch {
          return [];
        }
        const items: WorkbenchPublication[] = [];
        for (const name of names) {
          if (!name.endsWith(".json")) continue;
          const id = name.slice(0, -5);
          if (!isSafeRelPath(id) || id.includes("/")) continue;
          const metaPath = path.join(ownDir, name);
          const entry = await readEntry(metaPath);
          if (!entry) continue;
          try {
            const st = await fsp.stat(path.join(sitesDir, id, ...entry.split("/")));
            items.push({ id, url: siteUrl(id, entry), publishedAt: st.mtime.toISOString() });
          } catch {
            // Skip incomplete or removed snapshots.
          }
        }
        return items.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
      },

      async deploy(assets, title, entry): Promise<URL> {
        if (!isSafeRelPath(entry) || !assets.has(entry)) {
          throw new Error("Missing site entry: " + entry);
        }
        for (const name of assets.keys()) {
          if (!isSafeRelPath(name)) throw new Error("Invalid site path: " + name);
        }
        return enqueue(async () => {
          const slug =
            title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "")
              .slice(0, 28) || "site";
          await Promise.all([
            fsp.mkdir(sitesDir, { recursive: true }),
            fsp.mkdir(retiredDir, { recursive: true }),
            fsp.mkdir(ownDir, { recursive: true }),
          ]);
          const stage = path.join(sitesDir, `.stage-${crypto.randomBytes(6).toString("hex")}`);
          await fsp.mkdir(stage, { recursive: true });
          try {
            for (const [name, blob] of assets) {
              const target = path.join(stage, ...name.split("/"));
              await fsp.mkdir(path.dirname(target), { recursive: true });
              await fsp.writeFile(target, Buffer.from(await blob.arrayBuffer()));
            }
            const id = await claimSiteId(slug, sitesDir, retiredDir);
            const dest = path.join(sitesDir, id);
            await fsp.rename(stage, dest);
            const metaTmp = path.join(ownDir, `.meta-${crypto.randomBytes(6).toString("hex")}`);
            await fsp.writeFile(metaTmp, JSON.stringify({ entry, title }));
            await fsp.rename(metaTmp, ownerMetaPath(owner, id));
            return new URL(siteUrl(id, entry));
          } catch (err) {
            await fsp.rm(stage, { recursive: true, force: true }).catch(() => undefined);
            throw err;
          }
        });
      },

      async withdraw(id: string): Promise<boolean> {
        return enqueue(async () => {
          if (!isSafeRelPath(id) || id.includes("/")) return false;
          const metaPath = ownerMetaPath(owner, id);
          if ((await readEntry(metaPath)) === null) return false;
          const sitePath = path.join(sitesDir, id);
          const trash = path.join(sitesDir, `.trash-${crypto.randomBytes(6).toString("hex")}`);
          await fsp.rm(metaPath, { force: true });
          try {
            await fsp.rename(sitePath, trash);
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
          }
          await fsp.rm(trash, { recursive: true, force: true });
          return true;
        });
      },
    };
  };
}

async function claimSiteId(slug: string, sitesDir: string, retiredDir: string): Promise<string> {
  for (let i = 0; i < 64; i++) {
    const candidate = `${slug}-${crypto.randomInt(100000, 999999)}`;
    const marker = path.join(retiredDir, candidate);
    try {
      await fsp.writeFile(marker, "", { flag: "wx" });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw err;
    }
    try {
      await fsp.access(path.join(sitesDir, candidate));
      continue;
    } catch {
      return candidate;
    }
  }
  throw new Error("Could not allocate a unique site ID.");
}
