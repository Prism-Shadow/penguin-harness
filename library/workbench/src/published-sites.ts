/**
 * Pluggable site-host contract (`SiteHost`) and pure filesystem snapshot store (`fileSiteStore`).
 *
 * Each published version lands in an immutable directory `<root>/sites/public/<id>/` via atomic
 * directory rename. Retired IDs stay recorded under `.published-sites/retired/<id>` via
 * `O_CREAT|O_EXCL` so an origin/slug is never reissued after withdrawal. HTTP serving belongs
 * to the caller's hosting provider or static server, never to `library/workbench`.
 */
import crypto, { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import type { WorkbenchPublication } from "./workbench.js";

export interface SiteHost {
  list(): WorkbenchPublication[] | Promise<WorkbenchPublication[]>;
  withdraw(id: string): Promise<boolean>;
  deploy(assets: ReadonlyMap<string, Blob>, title: string, entry: string): Promise<URL>;
}

/** Pure filesystem snapshot store backed by `<root>/sites/`; `siteUrl` maps `(id, entry)` to its public URL. */
export function fileSiteStore(
  root: string,
  siteUrl: (id: string, entry: string) => URL,
): (owner: string) => SiteHost {
  const store = path.join(root, "sites");
  const publicDir = path.join(store, "public");
  const workDir = path.join(store, ".published-sites");
  const reservedDir = path.join(workDir, "retired");
  let tail: Promise<unknown> = Promise.resolve();

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(work, work);
    tail = next.catch(() => undefined);
    return next;
  };

  function readEntry(id: string): string {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(reservedDir, id), "utf8")) as {
        entry?: unknown;
      };
      return typeof parsed?.entry === "string" ? parsed.entry : "";
    } catch {
      return "";
    }
  }

  return (owner: string): SiteHost => {
    const receiptsDir = path.join(
      workDir,
      "owners",
      createHash("sha256").update(owner).digest("hex"),
    );

    return {
      list(): WorkbenchPublication[] {
        if (!fs.existsSync(receiptsDir)) return [];
        return fs
          .readdirSync(receiptsDir)
          .flatMap((id) => {
            const stat = fs.statSync(path.join(receiptsDir, id), { throwIfNoEntry: false });
            if (!stat || !fs.existsSync(path.join(publicDir, id))) return [];
            return [
              {
                id,
                url: siteUrl(id, readEntry(id)).href,
                publishedAt: stat.mtime.toISOString(),
              },
            ];
          })
          .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
      },

      async deploy(assets: ReadonlyMap<string, Blob>, title: string, entry: string): Promise<URL> {
        if (!assets.has(entry)) throw new Error("Missing site entry");
        for (const name of assets.keys()) {
          if (!isSafeRelPath(name)) throw new Error("Invalid site path: " + name);
        }
        const slug = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 26)
          .replace(/^-|-$/g, "");
        return enqueue(async () => {
          fs.mkdirSync(publicDir, { recursive: true });
          fs.mkdirSync(reservedDir, { recursive: true });
          fs.mkdirSync(receiptsDir, { recursive: true });
          const staging = path.join(workDir, `staging-${crypto.randomBytes(6).toString("hex")}`);
          fs.mkdirSync(staging, { recursive: true });
          let id = "";
          let reserved = false;
          try {
            for (const [name, data] of assets) {
              const target = path.join(staging, ...name.split("/"));
              fs.mkdirSync(path.dirname(target), { recursive: true });
              await fsp.writeFile(target, Buffer.from(await data.arrayBuffer()), {
                flag: "wx",
                mode: 0o444,
              });
            }
            for (;;) {
              const suffix = crypto
                .randomInt(36 ** 6)
                .toString(36)
                .padStart(6, "0");
              id = `${slug || "site"}-${suffix}`;
              if (fs.existsSync(path.join(publicDir, id))) continue;
              try {
                fs.writeFileSync(path.join(reservedDir, id), JSON.stringify({ entry }), {
                  flag: "wx",
                });
                reserved = true;
                break;
              } catch (err) {
                if ((err as NodeJS.ErrnoException).code === "EEXIST") continue;
                throw err;
              }
            }
            fs.writeFileSync(path.join(receiptsDir, id), JSON.stringify({ entry }), { flag: "wx" });
            fs.renameSync(staging, path.join(publicDir, id));
            return siteUrl(id, entry);
          } catch (err) {
            fs.rmSync(staging, { recursive: true, force: true });
            if (reserved && !fs.existsSync(path.join(publicDir, id))) {
              fs.rmSync(path.join(receiptsDir, id), { force: true });
            }
            throw err;
          }
        });
      },

      withdraw(id: string): Promise<boolean> {
        return enqueue(async () => {
          if (!isSafeRelPath(id) || id.includes("/")) return false;
          const receipt = path.join(receiptsDir, id);
          const live = path.join(publicDir, id);
          if (!fs.existsSync(receipt) || !fs.existsSync(live)) return false;
          const trash = path.join(workDir, `trash-${crypto.randomBytes(6).toString("hex")}`);
          fs.renameSync(live, trash);
          fs.rmSync(receipt, { force: true });
          fs.rmSync(trash, { recursive: true, force: true });
          return true;
        });
      },
    };
  };
}
