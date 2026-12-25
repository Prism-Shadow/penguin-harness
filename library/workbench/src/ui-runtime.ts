/**
 * The page runtime: the browser build of React and the shared UI package that a workbench's
 * TSX pages import, and the declarations those pages are checked against.
 *
 * It travels inside the Web App's files, at `workbench-runtime/`, because every form of the
 * server already carries those — a checkout's web dist, the npm package's, a release, the
 * desktop app, and a hot push (held in memory). So a page runs the copy of the server that
 * answers it, and that server checked the page against the same build's types:
 *
 *   manifest.json   { version, imports: { <bare specifier>: <file> }, stylesheet, types, kit }
 *   <file>          ES modules and the stylesheet, served at `…/workbenches/:id/sdk/ui/<file>`
 *   types/          declarations laid out as a node_modules root, copied into
 *                   `<workbench>/.harness/ui/` for the compiler and the Agent to read
 *
 * `kit` is the same for the component kit (packages/kit/scripts/build-workbench.mjs), which only a
 * page that imports it is given: its imports, among them a `react-dom/client` that sets the kit up
 * around the page, its stylesheet and its declarations, and `classes`, a directory with what a
 * page's own Tailwind classes are compiled with (./page-classes.ts). Absent from a Web App built
 * before pages could draw with the kit.
 *
 * The manifest, the declarations and `classes` are the server's own and never served. Files are read
 * where they lie on each request, so a new Web App build is picked up without a restart.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import { stampOf } from "@prismshadow/penguin-library-http/declaration-files";
import { HARNESS_DIR } from "./compile.js";
import { etagOf } from "./page-sdk.js";
import { isSafeRelPath } from "./source-host.js";

/** Where the runtime lies among the Web App's files. */
export const UI_RUNTIME_DIR = "workbench-runtime";
const MANIFEST_FILE = "manifest.json";
/** A workbench's copy of the runtime's declarations, beside the handler's (./harness-types.ts). */
export const UI_TYPES_DIR = `${HARNESS_DIR}/ui`;

export interface UiRuntimeManifest {
  version: string;
  /** Bare specifier → the runtime file (relative to the runtime) the page loads for it. */
  imports: Record<string, string>;
  stylesheet: string;
  /** The declarations' directory, relative to the runtime. */
  types: string;
  kit?: UiRuntimeKit;
}

/** The component kit's part of the runtime. */
export interface UiRuntimeKit {
  /** What a page that uses the kit imports beside, or instead of, the runtime's own `imports`. */
  imports: Record<string, string>;
  /** The file that has a name of the kit by itself, so that a page loads only what it uses. */
  parts: Record<string, string>;
  /** The files each of those brings along, so that a page can name all it loads at once. */
  needs: Record<string, string[]>;
  /** The file whose `createLucideIcon` makes an icon of a drawing. */
  icons: string;
  stylesheet: string;
  types: string;
  /** The directory of what a page's classes are compiled with. */
  classes: string;
  /** Stands for the bytes under `types` and `classes`. */
  hash: string;
}

/** Entries of the kit's imports that are the kit's alone: naming one makes a page a kit page. */
export function kitSpecifiers(manifest: UiRuntimeManifest): string[] {
  return Object.keys(manifest.kit?.imports ?? {}).filter((name) => !(name in manifest.imports));
}

/** The Web App's files as this server holds them: on disk, or pushed and held in memory. */
export type WebFiles = { kind: "mem"; files: Map<string, Buffer> } | { kind: "dir"; dir: string };

export interface UiRuntime {
  manifest: UiRuntimeManifest;
  /** A file a page may load, by its path in the runtime; null when absent or the server's own. */
  file(rel: string): Promise<{ body: Uint8Array; etag: string } | null>;
  /** The declarations, by their path under `types/`; the kit's with them for a page that uses it. */
  types(kit: boolean): Map<string, Uint8Array>;
  /** The directories they lie in; null for those of a push, which are in memory. */
  typesOnDisk(kit: boolean): string[] | null;
  /** A text of the kit's `classes` directory. */
  classSource(name: string): string;
}

/** The validator of each file on disk, kept while its size and mtime hold: hashing a megabyte per request is waste. */
const diskEtags = new Map<string, { size: number; mtimeMs: number; etag: string }>();
/** Validators of pushed files; a push brings new buffers, and the old ones go with them. */
const memEtags = new WeakMap<Buffer, string>();

function parseManifest(text: string): UiRuntimeManifest {
  const raw = JSON.parse(text) as Partial<UiRuntimeManifest>;
  const file = (value: unknown) => typeof value === "string" && isSafeRelPath(value);
  const imports = raw.imports;
  if (
    typeof raw.version !== "string" ||
    !file(raw.stylesheet) ||
    !file(raw.types) ||
    imports === null ||
    typeof imports !== "object" ||
    !Object.values(imports).every(file)
  ) {
    throw new Error("it is not { version, imports, stylesheet, types }");
  }
  const kit = raw.kit;
  if (
    kit !== undefined &&
    (!file(kit.stylesheet) ||
      !file(kit.types) ||
      !file(kit.classes) ||
      !file(kit.icons) ||
      typeof kit.parts !== "object" ||
      !Object.values(kit.parts).every(file) ||
      typeof kit.needs !== "object" ||
      !Object.values(kit.needs).flat().every(file) ||
      typeof kit.hash !== "string" ||
      typeof kit.imports !== "object" ||
      !Object.values(kit.imports).every(file))
  ) {
    throw new Error(
      "its kit is not { imports, parts, needs, icons, stylesheet, types, classes, hash }",
    );
  }
  return raw as UiRuntimeManifest;
}

function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * The runtime among `source`'s files, or null when they carry none (a Web App built before
 * pages could be TSX). A manifest that does not parse is an error, not an absence.
 */
export function openUiRuntime(source: WebFiles): UiRuntime | null {
  const text =
    source.kind === "mem"
      ? source.files.get(`${UI_RUNTIME_DIR}/${MANIFEST_FILE}`)?.toString("utf8")
      : readText(path.join(source.dir, UI_RUNTIME_DIR, MANIFEST_FILE));
  if (text === undefined) return null;
  let manifest: UiRuntimeManifest;
  try {
    manifest = parseManifest(text);
  } catch (err) {
    throw new Error(
      `the page runtime's ${UI_RUNTIME_DIR}/${MANIFEST_FILE} cannot be read: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return source.kind === "mem"
    ? memRuntime(source.files, manifest)
    : dirRuntime(path.join(source.dir, UI_RUNTIME_DIR), manifest);
}

/** The runtime TSX pages need, or the load error that says it is missing and where it was looked for. */
export function requireUiRuntime(source: WebFiles): UiRuntime {
  const runtime = openUiRuntime(source);
  if (runtime !== null) return runtime;
  const where =
    source.kind === "mem"
      ? "in the Web App files pushed to this server"
      : `at ${path.join(source.dir, UI_RUNTIME_DIR, MANIFEST_FILE)}`;
  throw new Error(
    `ui/ has TSX pages, but this server has no page runtime to compile them against: ` +
      `no ${UI_RUNTIME_DIR}/${MANIFEST_FILE} ${where}. ` +
      `Run the workbench on a server whose Web App includes it, or write the pages in plain JavaScript.`,
  );
}

/** What the compiler reads of a package.json. */
const PACKAGE_FIELDS = [
  "name",
  "version",
  "type",
  "main",
  "types",
  "typings",
  "typesVersions",
  "exports",
  "imports",
];

/**
 * A file of the declarations as {@link uiRuntimeIdentity} counts it. Of a package.json only what the
 * compiler reads: electron-builder takes `scripts`, `keywords` and more out of every one it packs.
 */
function countedText(rel: string, body: Uint8Array): Uint8Array {
  if (path.posix.basename(rel) !== "package.json") return body;
  const said = JSON.parse(Buffer.from(body).toString("utf8")) as Record<string, unknown>;
  return Buffer.from(JSON.stringify(PACKAGE_FIELDS.map((name) => said[name] ?? null)));
}

/**
 * The runtime as pages are compiled against it, its manifest and its declarations, as a text that
 * differs when either does; null when `source` carries none that can be read. The same runtime has
 * one identity: on disk where an app is packed, in the installed app, and pushed into memory.
 */
export async function uiRuntimeIdentity(source: WebFiles): Promise<string | null> {
  try {
    const manifest = openUiRuntime(source)?.manifest;
    if (manifest === undefined) return null;
    const files: [string, Uint8Array][] = [];
    if (source.kind === "mem") {
      const prefix = `${UI_RUNTIME_DIR}/${manifest.types}/`;
      for (const [key, body] of source.files) {
        if (key.startsWith(prefix)) files.push([key.slice(prefix.length), body]);
      }
    } else {
      const dir = path.join(source.dir, UI_RUNTIME_DIR, ...manifest.types.split("/"));
      for (const entry of await fs.promises.readdir(dir, {
        recursive: true,
        withFileTypes: true,
      })) {
        if (!entry.isFile()) continue;
        const abs = path.join(entry.parentPath, entry.name);
        const rel = path.relative(dir, abs).split(path.sep).join("/");
        files.push([rel, await fs.promises.readFile(abs)]);
      }
    }
    const hash = createHash("sha256").update(JSON.stringify(manifest));
    for (const [rel, file] of files.sort(([a], [b]) => (a < b ? -1 : 1))) {
      const body = countedText(rel, file);
      hash.update(`\0${rel}\0${body.byteLength}\0`).update(body);
    }
    return hash.digest("hex");
  } catch {
    return null;
  }
}

/** Whether a path in the runtime is a page's to load: not the manifest, nothing of the compiler's. */
function servable(manifest: UiRuntimeManifest, rel: string): boolean {
  const own = [manifest.types, manifest.kit?.types, manifest.kit?.classes];
  return (
    isSafeRelPath(rel) &&
    rel !== MANIFEST_FILE &&
    !own.some((dir) => dir !== undefined && (rel === dir || rel.startsWith(`${dir}/`)))
  );
}

/** The directories a page's declarations are copied from. */
const typeDirs = (manifest: UiRuntimeManifest, kit: boolean): string[] => [
  manifest.types,
  ...(kit && manifest.kit !== undefined ? [manifest.kit.types] : []),
];

function memRuntime(files: Map<string, Buffer>, manifest: UiRuntimeManifest): UiRuntime {
  const prefix = `${UI_RUNTIME_DIR}/`;
  return {
    manifest,
    async file(rel) {
      const body = servable(manifest, rel) ? files.get(prefix + rel) : undefined;
      if (body === undefined) return null;
      let etag = memEtags.get(body);
      if (etag === undefined) memEtags.set(body, (etag = etagOf(body)));
      return { body, etag };
    },
    types(kit) {
      const out = new Map<string, Uint8Array>();
      for (const dir of typeDirs(manifest, kit)) {
        const typesPrefix = `${prefix}${dir}/`;
        for (const [key, body] of files) {
          if (key.startsWith(typesPrefix)) out.set(key.slice(typesPrefix.length), body);
        }
      }
      return out;
    },
    typesOnDisk: () => null,
    classSource(name) {
      const body = files.get(`${prefix}${manifest.kit?.classes}/${name}`);
      if (body === undefined)
        throw new Error(`the page runtime has no ${name} for a page's classes`);
      return body.toString("utf8");
    },
  };
}

function dirRuntime(root: string, manifest: UiRuntimeManifest): UiRuntime {
  return {
    manifest,
    async file(rel) {
      if (!servable(manifest, rel)) return null;
      const abs = path.join(root, ...rel.split("/"));
      let handle: FileHandle;
      try {
        handle = await fs.promises.open(abs, "r");
      } catch {
        return null;
      }
      try {
        // One handle for both: the validator describes the very bytes that are sent.
        const stat = await handle.stat();
        if (!stat.isFile()) return null;
        const { size, mtimeMs } = stat;
        const body = await handle.readFile();
        const known = diskEtags.get(abs);
        if (known?.size === size && known.mtimeMs === mtimeMs) return { body, etag: known.etag };
        const etag = etagOf(body);
        diskEtags.set(abs, { size, mtimeMs, etag });
        return { body, etag };
      } finally {
        await handle.close();
      }
    },
    types(kit) {
      const out = new Map<string, Uint8Array>();
      for (const rel of typeDirs(manifest, kit)) {
        const dir = path.join(root, ...rel.split("/"));
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(dir, { recursive: true, withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const abs = path.join(entry.parentPath, entry.name);
          out.set(path.relative(dir, abs).split(path.sep).join("/"), fs.readFileSync(abs));
        }
      }
      return out;
    },
    typesOnDisk: (kit) =>
      typeDirs(manifest, kit).map((rel) => path.join(root, ...rel.split("/"))),
    classSource(name) {
      return fs.readFileSync(path.join(root, manifest.kit?.classes ?? "", name), "utf8");
    },
  };
}

/**
 * The files under `dirs` by their metadata: equal stamps, the same files byte for byte (`stampOf`).
 * Null where that can't be told, as when one was written a moment ago.
 */
function stampOfTrees(dirs: readonly string[]): string | null {
  const said: string[] = [];
  try {
    for (const dir of dirs) {
      said.push(dir);
      for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name);
        const stamp = stampOf(file);
        if (stamp === null || !stamp.settled) return null;
        said.push(`${file}\0${stamp.stamp}`);
      }
    }
  } catch {
    return null;
  }
  return said.join("\n");
}

/** Whether `dir` holds exactly `files`, byte for byte. */
function holds(dir: string, files: Map<string, Uint8Array>): boolean {
  let count = 0;
  try {
    for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) count++;
    }
    if (count !== files.size) return false;
    for (const [rel, bytes] of files) {
      if (!fs.readFileSync(path.join(dir, ...rel.split("/"))).equals(bytes)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

type Lookup = import("typescript").ResolvedModuleWithFailedLookupLocations;

/** The declarations a workbench's pages are checked against, as they lie in its folder. */
export interface PageTypes {
  dir: string;
  /**
   * Where the imports between these declarations lead, as compiles found out so far. Finding the
   * hundreds of them was the longest part of a compile, and only other declarations change them.
   */
  lookups: Map<string, Lookup>;
}

interface Laid {
  /** Both copies by {@link stampOfTrees}; null when the next compile has to compare the bytes. */
  stamp: string | null;
  content: string;
  lookups: PageTypes["lookups"];
}

/** What this process laid out or found in place, by directory. */
const laid = new Map<string, Laid>();

const contentOf = (files: Map<string, Uint8Array>): string => {
  const hash = createHash("sha256");
  for (const [rel, bytes] of files) hash.update(`${rel}\0${bytes.byteLength}\0`).update(bytes);
  return hash.digest("hex");
};

/**
 * Copies the runtime's declarations into `<workbench>/.harness/ui/` unless it already holds
 * exactly them, and answers with that directory. Unlike the handler's types, which stay what the
 * workbench was written against, these follow the server: a page runs on this server's
 * runtime, so it is checked against this server's types. Built aside and moved into place,
 * so the compiler never reads a half-written tree.
 */
export function installUiTypes(dir: string, runtime: UiRuntime, kit: boolean): PageTypes {
  const target = path.join(dir, ...UI_TYPES_DIR.split("/"));
  const last = laid.get(target);
  // Taken before the files are read: one that changes from here on makes the next stamp differ.
  const from = runtime.typesOnDisk(kit);
  const stamp = from === null ? null : stampOfTrees([target, ...from]);
  if (last !== undefined && stamp !== null && last.stamp === stamp) {
    return { dir: target, lookups: last.lookups };
  }
  const files = runtime.types(kit);
  const inPlace = holds(target, files);
  if (!inPlace) {
    const staging = `${target}.${process.pid}.tmp`;
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { recursive: true });
    for (const [rel, bytes] of files) {
      const file = path.join(staging, ...rel.split("/"));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    }
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(staging, target);
  }
  const content = contentOf(files);
  const lookups: PageTypes["lookups"] = last?.content === content ? last.lookups : new Map();
  laid.set(target, { stamp: inPlace ? stamp : null, content, lookups });
  return { dir: target, lookups };
}
