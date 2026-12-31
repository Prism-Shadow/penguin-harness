/**
 * A static host reads only public/. A release enters or leaves that directory in one rename.
 * The operator owns the store; the host and visitors never write to it.
 */
import crypto, { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";
import native from "fs-native-extensions";

export function localSites(home: string, port: number, owner: string) {
  const store = path.join(home, "sites");
  const address = (id: string, entry: string) => {
    const url = new URL(`http://${id}.app.localhost:${port}/`);
    if (entry !== "ui/index.html" && entry !== "index.html")
      url.pathname = entry.split("/").map(encodeURIComponent).join("/");
    return url;
  };
  const root = path.join(store, "public");
  const work = path.join(store, ".published-sites");
  const objects = path.join(work, "objects");
  // Private receipts are scoped to a Project/Agent/Workbench, never served with the site.
  const receipts = path.join(work, "owners", createHash("sha256").update(owner).digest("hex"));
  const reserved = path.join(work, "retired");
  const pending = path.join(work, "pending");

  // Retired or incomplete releases hold ordinary hard links, just like the public ones.
  function discardPending(touched?: Set<string>) {
    if (!fs.existsSync(pending)) return;
    fs.rmSync(pending, { recursive: true });
    for (const name of touched ?? fs.readdirSync(objects)) {
      const file = path.join(objects, name);
      if (fs.statSync(file).nlink === 1) fs.unlinkSync(file);
    }
  }

  async function change<T>(apply: (touched: Set<string>) => T | Promise<T>): Promise<T> {
    fs.mkdirSync(objects, { recursive: true });
    fs.mkdirSync(root, { recursive: true });
    // A release and a withdrawal must never collect objects from one another.
    const fd = fs.openSync(path.join(work, "owner"), "a+");
    try {
      if (!native.tryLock(fd)) throw new Error("Another publisher is using this store");
      discardPending(); // An interrupted operation never left a partial site in public/.
      const touched = new Set<string>();
      try {
        return await apply(touched);
      } finally {
        discardPending(touched);
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  // Existing links point at the origin, and older receipts hold just the object list.
  function readReceipt(id: string): { entry: string; objects: string[] | null } {
    const text = fs.readFileSync(path.join(reserved, id), "utf8");
    const record = text ? JSON.parse(text) : null;
    return record && !Array.isArray(record) ? record : { entry: "", objects: record };
  }

  function list() {
    if (!fs.existsSync(receipts)) return [];
    return fs
      .readdirSync(receipts)
      .flatMap((id) => {
        const receipt = fs.statSync(path.join(receipts, id), { throwIfNoEntry: false });
        if (!receipt || !fs.existsSync(path.join(root, id))) return [];
        return [
          {
            id,
            url: address(id, readReceipt(id).entry).href,
            publishedAt: receipt.mtime.toISOString(),
          },
        ];
      })
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }

  return {
    list,
    async deploy(assets: ReadonlyMap<string, Blob>, title: string, entry: string): Promise<URL> {
      if (!assets.has(entry)) throw new Error("Missing site entry");
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 26)
        .replace(/^-|-$/g, "");
      return change(async (touched) => {
        fs.mkdirSync(pending);
        for (const [name, data] of assets) {
          if (!isSafeRelPath(name)) throw new Error("Invalid site path: " + name);
          const file = path.join(pending, name);
          const hash = createHash("sha256");
          for await (const chunk of data.stream()) hash.update(chunk);
          const digest = hash.digest("hex");
          const object = path.join(objects, digest);
          fs.mkdirSync(path.dirname(file), { recursive: true });
          if (fs.existsSync(object)) {
            fs.linkSync(object, file);
          } else {
            // Link only store-owned copies. A later build can overwrite the input in place.
            await fs.promises.writeFile(file, data.stream(), { flag: "wx", mode: 0o444 });
            fs.linkSync(file, object);
          }
          touched.add(digest);
        }
        // Allocate under the store lock. A retired origin may still hold visitor data.
        let id: string;
        do {
          const suffix = crypto
            .randomInt(36 ** 6)
            .toString(36)
            .padStart(6, "0");
          id = `${slug || "site"}-${suffix}`;
        } while (fs.existsSync(path.join(root, id)) || fs.existsSync(path.join(reserved, id)));
        // Reserve before recording ownership. Even a crash before rename cannot let
        // an orphan receipt claim another workbench's future publication.
        fs.mkdirSync(reserved, { recursive: true });
        const record = path.join(reserved, id);
        fs.writeFileSync(record, JSON.stringify({ entry, objects: [...touched] }), { flag: "wx" });
        fs.mkdirSync(receipts, { recursive: true });
        fs.linkSync(record, path.join(receipts, id));
        fs.renameSync(pending, path.join(root, id));
        return address(id, entry);
      });
    },

    withdraw(id: string): Promise<boolean> {
      return change((touched) => {
        if (
          !isSafeRelPath(id) ||
          id.includes("/") ||
          !fs.existsSync(path.join(receipts, id)) ||
          !fs.existsSync(path.join(root, id))
        )
          return false;
        const receipt = path.join(receipts, id);
        for (const digest of readReceipt(id).objects ?? fs.readdirSync(objects))
          touched.add(digest);
        fs.renameSync(path.join(root, id), pending);
        fs.unlinkSync(receipt);
        fs.truncateSync(path.join(reserved, id));
        return true;
      });
    },
  };
}
