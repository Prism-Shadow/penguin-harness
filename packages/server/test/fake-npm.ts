/**
 * npm, as far as the server can see it (NpmPluginPackages, the plugin packages' one seam): an
 * install writes the package's files under the prefix's node_modules and records it in the
 * prefix's package.json; a name or link resolves to the package a test registered for it, a
 * tarball to the package a test registered under its file name, and anything else fails the way
 * npm does — a name the registry does not have as npm's "unavailable" (E404), every name as
 * "unreachable" while the test says the registry does not answer, and a link a test put in
 * `unreachable` as "unreachable" too, naming no registry — npm fetched the link's own address. The
 * registry check before a name installs answers the same way, and is recorded apart from the
 * installs.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { strFromU8, strToU8 } from "fflate";
import {
  PluginInstallError,
  type InstalledPackage,
} from "@prismshadow/penguin-library-plugin/install";

export type Files = Record<string, string | Uint8Array>;

const bytes = (value: string | Uint8Array) => (typeof value === "string" ? strToU8(value) : value);

export function fakeNpm() {
  const calls: string[] = [];
  /** The names the registry was asked about before they installed, in order. */
  const checks: string[] = [];
  /** The packages taken back out of the prefix, in order. */
  const removed: string[] = [];
  /** What a name or a link installs. */
  const links = new Map<string, Files>();
  /** What a tarball installs, by its file name. */
  const tarballs = new Map<string, Files>();
  /**
   * How the registry answers a name no test registered: `down` — nothing answers (npm's
   * "unreachable"); `says404` — it answers that the name is not published (npm's "unavailable");
   * neither — a failure npm gives no reason for.
   */
  const registry = { down: false, says404: false };
  /** Links whose address does not answer: npm cannot fetch them. */
  const unreachable = new Set<string>();
  /** How npm fails a name or link the registry cannot serve right now; null when it can. */
  const refusal = (source: string): PluginInstallError | null => {
    if (unreachable.has(source)) {
      const err = new PluginInstallError(
        `npm error code ETIMEDOUT\nnpm error network request to ${source} failed`,
      );
      err.reason = "unreachable";
      return err;
    }
    if (registry.down && !source.includes(":")) {
      const err = new PluginInstallError(
        "npm error code ETIMEDOUT\nnpm error network request to https://registry.npmjs.org failed",
      );
      err.reason = "unreachable";
      err.registry = "https://registry.npmjs.org";
      return err;
    }
    if (links.has(source)) return null;
    const err = new PluginInstallError(`404 Not Found - GET ${source}`);
    if (registry.says404) err.reason = "unavailable";
    return err;
  };
  const place = async (root: string, files: Files, spec: string): Promise<InstalledPackage> => {
    const prefix = path.join(root, "plugins");
    const manifest = JSON.parse(strFromU8(bytes(files["package.json"]!))) as {
      name: string;
      version: string;
    };
    const dir = path.join(prefix, "node_modules", ...manifest.name.split("/"));
    await fs.rm(dir, { recursive: true, force: true });
    for (const [rel, value] of Object.entries(files)) {
      await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
      await fs.writeFile(path.join(dir, rel), bytes(value));
    }
    const prefixFile = path.join(prefix, "package.json");
    const own = JSON.parse(
      await fs
        .readFile(prefixFile, "utf8")
        .catch(() => '{"name":"penguin-plugins","private":true}'),
    ) as { dependencies?: Record<string, string> };
    own.dependencies = { ...own.dependencies, [manifest.name]: spec };
    await fs.writeFile(prefixFile, JSON.stringify(own));
    return { name: manifest.name, version: manifest.version };
  };
  return {
    calls,
    checks,
    removed,
    links,
    tarballs,
    registry,
    unreachable,
    check: async (_root: string, spec: string) => {
      checks.push(spec);
      const err = refusal(spec);
      if (err !== null) throw err;
    },
    install: async (root: string, source: string) => {
      calls.push(source);
      const err = refusal(source);
      if (err !== null) throw err;
      return place(root, links.get(source)!, source);
    },
    installFiles: async (root: string, files: Record<string, Uint8Array>) => {
      calls.push("<zip>");
      return place(root, files, "file:archives/upload.tgz");
    },
    installTarball: async (root: string, file: string, _name: string) => {
      const base = path.basename(file);
      calls.push(`<tarball ${base}>`);
      const files = tarballs.get(base);
      if (files === undefined) throw new PluginInstallError(`could not read ${base}`);
      return place(root, files, `file:archives/${base}`);
    },
    installChannel: async (): Promise<InstalledPackage> => {
      throw new PluginInstallError("no release channel here");
    },
    remove: async (root: string, name: string) => {
      removed.push(name);
      const prefixFile = path.join(root, "plugins", "package.json");
      const own = JSON.parse(await fs.readFile(prefixFile, "utf8")) as {
        dependencies?: Record<string, string>;
      };
      delete own.dependencies?.[name];
      await fs.writeFile(prefixFile, JSON.stringify(own));
      await fs.rm(path.join(root, "plugins", "node_modules", ...name.split("/")), {
        recursive: true,
        force: true,
      });
    },
  };
}
