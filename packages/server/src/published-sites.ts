/**
 * A static host reads only public/. A release enters or leaves that directory in one rename.
 * The operator owns the store; the host and visitors never write to it.
 */
import crypto, { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import native from "fs-native-extensions";

function contains(parent: string, child: string) {
  const relative = path.relative(parent, child);
  return !path.isAbsolute(relative) && relative.split(path.sep, 1)[0] !== "..";
}

function siteDirectory(directory: string, store: string) {
  const input = path.resolve(directory);
  if (!fs.lstatSync(input).isDirectory()) {
    throw new Error("Deploy a site directory. Extract a trusted site ZIP first.");
  }
  const source = fs.realpathSync(input);
  if (!fs.lstatSync(path.join(source, "index.html"), { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Missing index.html at the root of the site directory.");
  }

  // Check before creating anything or recovering a previous deployment, even for a new store.
  let existing = path.resolve(store);
  while (!fs.existsSync(existing) && existing !== path.dirname(existing)) {
    existing = path.dirname(existing);
  }
  const target = path.join(fs.realpathSync(existing), path.relative(existing, store));
  if (contains(source, target) || contains(target, source)) {
    throw new Error("Keep the site directory separate from the store.");
  }
  return source;
}

export function localSites(root: string, port: number) {
  return publishedSites(path.join(root, "sites"), new URL(`http://app.localhost:${port}/`));
}

export function publishedSites(store: string, base: URL) {
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  ) {
    throw new Error("Expected a static HTTP(S) base URL without credentials, query or fragment");
  }
  const prefix = new URL(base);
  if (!prefix.pathname.endsWith("/")) prefix.pathname += "/";
  const address = (id: string) =>
    prefix.hostname === "app.localhost"
      ? new URL(`${prefix.protocol}//${id}.${prefix.host}/`)
      : new URL(`${id}/`, prefix);
  const root = path.join(store, "public");
  const work = path.join(store, ".published-sites");
  const objects = path.join(work, "objects");
  const retired = path.join(work, "retired");
  const pending = path.join(work, "pending");

  // Retired or incomplete releases hold ordinary hard links, just like the public ones.
  function discardPending() {
    if (!fs.existsSync(pending)) return;
    fs.rmSync(pending, { recursive: true });
    for (const name of fs.readdirSync(objects)) {
      const file = path.join(objects, name);
      if (fs.statSync(file).nlink === 1) fs.unlinkSync(file);
    }
  }

  async function change<T>(apply: () => T | Promise<T>): Promise<T> {
    fs.mkdirSync(objects, { recursive: true });
    fs.mkdirSync(root, { recursive: true });
    // Different CLI processes must not collect an object while a deploy is linking it.
    const fd = fs.openSync(path.join(work, "owner"), "a+");
    try {
      if (!native.tryLock(fd)) throw new Error("Another publisher is using this store");
      discardPending(); // An interrupted operation never left a partial site in public/.
      try {
        return await apply();
      } finally {
        discardPending();
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  return {
    async deploy(directory: string, title = "site"): Promise<URL> {
      const source = siteDirectory(directory, store);
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 26).replace(/^-|-$/g, "");
      return change(async () => {
        fs.mkdirSync(pending);
        const entries = await fs.promises.opendir(source, { recursive: true });
        for await (const entry of entries) {
          if (entry.isDirectory()) continue;
          if (!entry.isFile()) throw new Error(`Not a regular site file: ${entry.name}`);
          const input = path.join(entry.parentPath, entry.name);
          const file = path.join(pending, path.relative(source, input));
          const data = await fs.openAsBlob(input);
          const hash = createHash("sha256");
          for await (const chunk of data.stream()) hash.update(chunk);
          const object = path.join(objects, hash.digest("hex"));
          fs.mkdirSync(path.dirname(file), { recursive: true });
          if (fs.existsSync(object)) {
            fs.linkSync(object, file);
          } else {
            // Link only store-owned copies. A later build can overwrite the input in place.
            await fs.promises.writeFile(file, data.stream(), { flag: "wx", mode: 0o444 });
            fs.linkSync(file, object);
          }
        }
        // Allocate under the store lock. A retired origin may still hold visitor data.
        let id: string;
        do {
          const suffix = crypto.randomInt(36 ** 6).toString(36).padStart(6, "0");
          id = `${slug || "site"}-${suffix}`;
        } while (fs.existsSync(path.join(root, id)) || fs.existsSync(path.join(retired, id)));
        fs.renameSync(pending, path.join(root, id));
        return address(id);
      });
    },

    withdraw(url: URL): Promise<void> {
      return change(() => {
        // Only take a directory name from our own listing, never from a supplied URL.
        const release = fs
          .readdirSync(root, { withFileTypes: true })
          .find(
            (d) =>
              d.isDirectory() && address(d.name).href === url.href,
          );
        if (!release) throw new Error("Unknown deployment");
        fs.mkdirSync(path.join(retired, release.name), { recursive: true });
        fs.renameSync(path.join(root, release.name), pending);
      });
    },
  };
}
