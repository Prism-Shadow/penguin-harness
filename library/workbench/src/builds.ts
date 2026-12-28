/**
 * A workbench's compiled output, made once and loaded again for as long as it is what compiling
 * would give.
 *
 * The output lies in the workbench's folder (`.build/<revision>/`), where its imports resolve.
 * What it was made from lies apart, in the server's own part of the Agent's directory:
 *
 *   <agentDir>/workbench-builds/<id>.json   { key, pages, files: { <path>: <sha256> } }
 *
 * The key covers everything the output depends on: the source's revision, the code that compiles it
 * (the compile thread's file, which holds all of it; the server's own where there is no thread), the
 * compiler and Node's declarations, the platform's interface table, the types the workbench was
 * written against and the page runtime its pages were checked with. With the same key and files
 * that still have their hashes, the checks that passed would pass again and the output would be
 * the same, so neither is repeated. Anything else is compiled as if nothing were there: a file cut
 * short or edited, a record that does not read. An update of the server that changes none of this
 * leaves every workbench ready to open.
 *
 * The record is not beside the output because a sandboxed Agent can be given its workbenches to
 * write, and never this folder: output changed by hand, with a record of its own beside it,
 * is compiled over. (An Agent that runs without a sandbox writes as the server's own user, here
 * as in the source, which the server runs unconfined.) The code is handed on as the bytes that
 * were hashed, so what is imported is what was checked and not a file that changed since.
 *
 * The desktop app brings the output of the apps it ships, made and checked with that very server
 * while it was packed (scripts/prebuild-workbenches.mjs), beside the server's code:
 *
 *   workbench-builds/<key>.json   { digest, files: { <path>: <text> }, pages }
 *
 * Its key is the one above but for one part: it names the types this server gives a new workbench
 * where the other names the types in the folder. An Agent keeps the types its folder was given, so
 * after an update they are older, and the same source has passed against the present ones, which is
 * what it runs on. Nothing else may differ: with a byte of the source, the page runtime or the
 * server changed the key is another, and the workbench is compiled. Nothing in it is of the machine.
 *
 * Not kept: a load that failed, and output that used something outside the source, such as a
 * package the author installed (./source-host.ts): no revision covers it.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { IfaceQuestion } from "@prismshadow/penguin-library-http/iface-check";
import {
  compilerIdentity,
  loadTypeScript,
  nodeTypesIdentity,
  nodeTypesRoot,
} from "@prismshadow/penguin-library-http/typescript";
import { buildWorkbench, type BuildJob, type BuildOutput } from "./build.js";
import { BUILD_DIR } from "./compile.js";
import {
  PAGE_LINKS_FILE,
  commitPages,
  discardPages,
  hasTsxPages,
  stagePages,
} from "./compile-ui.js";
import { harnessIdentity, installHarnessTypes, ownHarnessIdentity } from "./harness-types.js";
import { COMPILE_WORKER_FILE, CompilerThread, ThreadUnavailable } from "./compiler-thread.js";
import { digest } from "./source-host.js";
import type { SourceFile } from "./repo.js";
import { isSafeRelPath, readFolder, UI_DIR, type WorkbenchFolder } from "./store.js";
import { findHints, keepHints, keptHints, pagesOf } from "./page-hints.js";
import {
  installUiTypes,
  requireUiRuntime,
  uiRuntimeIdentity,
  type WebFiles,
} from "./ui-runtime.js";

const ENTRY_OUT = "index.js";

/**
 * Raised by hand when output of before may no longer be loaded: when what {@link WorkbenchBuilds}
 * or the loading of a workbench (./service.ts) expects of the files changes, or the page runtime
 * the server answers a page's imports with. What compiles them is in the key by itself.
 */
const OUTPUT_FORMAT = 2;

/** The packing scripts/prebuild-workbenches.mjs asks a server for. */
export function packingFromEnv(env: NodeJS.ProcessEnv): BuildsHost["packing"] {
  const into = env["PENGUIN_PACK_WORKBENCHES_INTO"];
  return into ? { into, from: env["PENGUIN_PACK_WORKBENCHES_FROM"] || undefined } : undefined;
}

/** The output the app was packed with, beside the server's code. */
const PACKED_DIR = "workbench-builds";

/** Where an Agent's build records lie: no part of what its sandboxed commands may write. */
export function buildRecordsDir(agentDir: string): string {
  return path.join(agentDir, "workbench-builds");
}

const recordFile = (agentDir: string, id: string): string =>
  path.join(buildRecordsDir(agentDir), `${id}.json`);

interface BuildRecord {
  key: string;
  /** The code that compiled it, which is in the key as well: {@link WorkbenchBuilds.warm} looks at it alone. */
  code: string | null;
  /** It came with the app: no compiler was started for it. */
  packed?: true;
  pages: boolean;
  files: Record<string, string>;
}

/** Output the app was packed with, bodies and all. */
interface PackedBuild {
  /** Of the files and `pages`: a damaged file is compiled over. */
  digest: string;
  /** Of the source it was compiled from. */
  revision: string;
  files: Record<string, string>;
  pages: boolean;
}

const packedDigest = (files: Record<string, string>, pages: boolean): string =>
  digest(JSON.stringify([files, pages]));

/** Output ready to load. */
export interface Build {
  /** Imports the workbench's entry from the bytes that were checked. */
  load(): Promise<unknown>;
  /** Whether `.build/<revision>/ui/` holds compiled pages once committed. */
  pages: boolean;
  /** Puts the output in place for good: the load has succeeded. */
  commit(): Promise<void>;
  /** Lets go of what a failed load leaves aside. */
  discard(): void;
  /** The hints about its pages, where they were found before. */
  pageHints?: string[];
  /** Finds them and keeps them with the build: for pages made of the kit that have none yet. */
  hints?(): Promise<string[]>;
}

/** What the builds need to know of the server; a test gives its own. */
export interface BuildsHost {
  /** The pushed build's assets, where its compiler lies. */
  assets(): string | null;
  platform(): IfaceTable & { hash?: string };
  /** The interfaces a new workbench is given types for. */
  keys: readonly [host: string, main: string];
  web(): WebFiles;
  now(): Date;
  log(line: string): void;
  /**
   * While an app is packed: where the output of what is loaded is written as well, for it to ship,
   * and a folder of an earlier packing's to take from what is still the same.
   */
  packing?: { into: string; from?: string | undefined } | undefined;
  /** The compiler as {@link compilerIdentity} names it. */
  compiler?(): string;
  /** The file with this server's code; by default the one this module runs from. */
  codeFile?: string;
  /** The compile thread's file, or null to compile here; by default the one this server ships. */
  thread?(): string | null;
  /** Whether that file runs as a process rather than a thread; by default as ./compiler-thread.ts says. */
  apart?: boolean;
}

/** Stands for code run from its sources: there is no one file, so it holds for this process only. */
const unbuilt = randomUUID();
const codes = new Map<string, Promise<string | null>>();

/**
 * This server's code, as a text that differs when it does. A built server is one file (or names
 * its other files by their content), so that file's hash says it. It is read once, when the
 * server starts: an upgrade can replace the file under the running code. Null when it can't be
 * read; nothing is kept then.
 */
function codeIdentity(file: string): Promise<string | null> {
  let code = codes.get(file);
  if (code === undefined) {
    code = /\.m?js$/.test(file)
      ? fs.readFile(file).then(digest, () => null)
      : Promise.resolve(unbuilt);
    codes.set(file, code);
  }
  return code;
}

const tables = new WeakMap<object, string>();
function tableIdentity(table: IfaceTable): string {
  let id = tables.get(table);
  if (id === undefined) tables.set(table, (id = digest(JSON.stringify(table))));
  return id;
}

/** The compile thread's file: in a push's assets, or beside the bundle this is part of. */
function shippedThread(assets: string | null): string | null {
  return (
    [...(assets === null ? [] : [assets]), path.dirname(fileURLToPath(import.meta.url))]
      .map((dir) => path.join(dir, COMPILE_WORKER_FILE))
      .find((file) => existsSync(file)) ?? null
  );
}

export class WorkbenchBuilds {
  private readonly code: Promise<string | null>;
  private readonly codeFile: string;
  private thread: CompilerThread | null = null;
  /** Set once this server has found that it cannot compile on a thread. */
  private here = false;
  private closed = false;
  /** The compile thread's file as {@link thread} runs it. */
  private threadCode: { file: string; seen: string; id: string } | null = null;
  private readonly unpacked = new Set<string>();
  private revisions: Promise<Set<string>> | null = null;
  private own: { table: object; id: string } | null = null;

  constructor(private readonly host: BuildsHost) {
    this.codeFile = host.codeFile ?? fileURLToPath(import.meta.url);
    this.code = codeIdentity(this.codeFile);
  }

  /** Stops compiling at once: a stopping server waits for no compiler. */
  close(): void {
    this.closed = true;
    this.thread?.close();
  }

  /**
   * The output of `folder`: the kept one when it is still what compiling would give, else
   * compiled now. `fresh` compiles in any case. Throws the load's error. `check` runs before
   * anything is written into the folder: it throws when the folder has gone, so none is made again.
   */
  async build(
    agentDir: string,
    folder: WorkbenchFolder,
    source: readonly SourceFile[],
    questions: IfaceQuestion[],
    fresh: boolean,
    check: () => void = () => undefined,
  ): Promise<Build> {
    const nodeTypes = nodeTypesRoot(this.host.assets());
    const web = this.host.web();
    // Everything but the types the workbench was written against, which a first build writes.
    const code = await this.compileCode();
    const parts = [
      code,
      OUTPUT_FORMAT,
      this.host.compiler?.() ?? compilerIdentity(this.host.assets()).id,
      nodeTypesIdentity(nodeTypes),
      tableIdentity(this.host.platform()),
      this.host.keys,
      folder.revision,
      JSON.stringify(questions),
      hasTsxPages(folder.files) ? await uiRuntimeIdentity(web) : "",
    ];
    const keyFor = (harness: string | null): string | null =>
      harness === null || parts.includes(null) ? null : digest(JSON.stringify([...parts, harness]));

    if (!fresh) {
      const kept = await this.kept(agentDir, folder, keyFor(harnessIdentity(folder.dir)));
      if (kept !== null) return { ...kept, ...(await this.keptHints(folder, source, web)) };
    }
    const own = this.ownHarness();
    const packedKey = folder.unread.length === 0 ? keyFor(own) : null;
    if (!fresh && packedKey !== null) {
      const packed = await this.packed(packedKey);
      if (packed !== null) {
        check();
        // As a build does: the Agent writes against them, and its record goes by them.
        installHarnessTypes(folder.dir, this.host.platform(), this.host.keys, this.host.now());
        if (this.host.packing !== undefined) await this.pack(packedKey, packed);
        return this.unpack(agentDir, folder, packed, keyFor(harnessIdentity(folder.dir)), code);
      }
    }
    const output = await this.compile(
      {
        folder,
        source: new Map(source.map((file) => [file.rel, file.body])),
        questions,
        nodeTypes,
        web,
        now: this.host.now(),
      },
      check,
    );
    // Compiled by other code than the key names, where the thread did not start: not kept this time.
    const whole =
      output.closed && folder.unread.length === 0 && (await this.compileCode()) === code;
    if (whole && packedKey !== null && output.harness === own && this.host.packing !== undefined) {
      const files = Object.fromEntries(output.files);
      const pages = output.staging !== null;
      const { revision } = folder;
      await this.pack(packedKey, { digest: packedDigest(files, pages), revision, files, pages });
    }
    const key = whole ? keyFor(output.harness) : null;
    const made = this.made(agentDir, folder, output, key, { code });
    // The compile writes this file for pages that take the kit, and for no others.
    if (!output.files.has(`${UI_DIR}/${PAGE_LINKS_FILE}`)) return made;
    return { ...made, hints: () => this.hints(folder, source, web) };
  }

  /**
   * The code that compiles, as a text that differs when it does. An upgrade can replace the thread's
   * file under a running server: the next compile is then a new thread's, and one that still runs
   * ends with the jobs it has. Null when it can't be read; nothing is kept then.
   */
  private async compileCode(): Promise<string | null> {
    const file = this.threadFile();
    if (file === null) return this.code;
    try {
      const { mtimeMs, size } = await fs.stat(file);
      const seen = `${mtimeMs}:${size}`;
      if (this.threadCode?.file !== file || this.threadCode.seen !== seen) {
        const id = digest(await fs.readFile(file));
        if (this.threadCode !== null && this.threadCode.id !== id) this.thread = null;
        this.threadCode = { file, seen, id };
      }
      return this.threadCode.id;
    } catch {
      return null;
    }
  }

  /** The types this server gives a new workbench, as {@link harnessIdentity} names them. */
  private ownHarness(): string {
    const table = this.host.platform();
    if (this.own?.table !== table) {
      this.own = { table, id: ownHarnessIdentity(table, this.host.keys) };
    }
    return this.own.id;
  }

  /** What the app was packed with for `key`; null when there is none, or it does not read. */
  private async packed(key: string): Promise<PackedBuild | null> {
    const from = this.host.packing?.from;
    return (
      (await this.readPacked(path.join(path.dirname(this.codeFile), PACKED_DIR), key)) ??
      (from === undefined ? null : await this.readPacked(from, key))
    );
  }

  private async readPacked(dir: string, key: string): Promise<PackedBuild | null> {
    const file = path.join(dir, `${key}.json`);
    let text: string;
    try {
      text = await fs.readFile(file, "utf8");
    } catch {
      return null;
    }
    try {
      const packed = JSON.parse(text) as PackedBuild;
      const rels = Object.keys(packed.files);
      if (
        packed.digest === packedDigest(packed.files, packed.pages) &&
        rels.includes(ENTRY_OUT) &&
        rels.every(isSafeRelPath)
      ) {
        return packed;
      }
    } catch {
      // Said below.
    }
    this.host.log(`${file} is damaged: the workbench is compiled`);
    return null;
  }

  /** Whether this server loaded that source from what an app was packed with. */
  cameWithTheApp(revision: string): boolean {
    return this.unpacked.has(revision);
  }

  /** Puts packed output where a compile puts its own: the code in place, the pages aside. */
  private async unpack(
    agentDir: string,
    folder: WorkbenchFolder,
    packed: PackedBuild,
    key: string | null,
    code: string | null,
  ): Promise<Build> {
    this.unpacked.add(folder.revision);
    const files = new Map(Object.entries(packed.files));
    const outDir = path.join(folder.dir, BUILD_DIR, folder.revision);
    for (const [rel, text] of files) {
      if (rel.startsWith(`${UI_DIR}/`)) continue;
      const target = path.join(outDir, ...rel.split("/"));
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, text);
    }
    const staging = packed.pages ? stagePages(folder, files) : null;
    const output = { files, staging, closed: true, harness: null };
    const build = this.made(agentDir, folder, output, key, { code, packed: true });
    if (staging === null) return build;
    const commit = async () => {
      await build.commit();
      this.givePageTypes(folder.dir, files.has(`${UI_DIR}/${PAGE_LINKS_FILE}`));
    };
    return { ...build, commit };
  }

  /**
   * The declarations a compile leaves for whoever edits the pages. Nobody who opens the workbench
   * waits for them, and they are many files, so the compile thread writes them. `kit`: with the
   * component kit's, which its pages draw with.
   */
  private givePageTypes(dir: string, kit: boolean): void {
    const web = this.host.web();
    try {
      const thread = this.compiler();
      if (thread === null) installUiTypes(dir, requireUiRuntime(web), kit);
      else thread.givePageTypes(dir, web, kit);
    } catch (err) {
      // The next compile writes them.
      const why = err instanceof Error ? err.message : String(err);
      this.host.log(`${dir}: no declarations for its pages: ${why}`);
    }
  }

  /** Writes output for the app that is being packed; a failure fails the load, and so the packing. */
  private async pack(key: string, packed: PackedBuild): Promise<void> {
    const { into } = this.host.packing!;
    await fs.mkdir(into, { recursive: true });
    await fs.writeFile(path.join(into, `${key}.json`), JSON.stringify(packed));
  }

  /** Drops the record of a workbench that is gone. */
  async forget(agentDir: string, id: string): Promise<void> {
    await fs.rm(recordFile(agentDir, id), { force: true });
  }

  /**
   * Gets the compiler ready when opening one of these workbenches is about to need it: none of
   * those that did not come with the app was compiled since the code that compiles changed, or none
   * ever. What was compiled last says it; one from before that nobody opens any more is not waited
   * for. What came with the app needs no compiler and says nothing of the others. Never on the
   * server's own thread.
   */
  async warm(
    workbenches: readonly { agentDir: string; id: string; dir?: string }[],
  ): Promise<void> {
    if (this.closed || this.here || this.host.packing || workbenches.length === 0) return;
    const code = await this.compileCode();
    const own = (await Promise.all(workbenches.map((one) => this.compiled(one, code)))).filter(
      (one) => one !== null,
    );
    if (own.length === 0) return;
    const newest = own.sort((a, b) => b.mtimeMs - a.mtimeMs)[0]!;
    if (newest.mtimeMs > 0 && newest.by === code) return;
    try {
      this.compiler()?.warm(nodeTypesRoot(this.host.assets()));
    } catch {
      // No compiler here: the load that needs one says so.
    }
  }

  /** When a workbench was compiled, and by what; null for one that came with the app. */
  private async compiled(
    { agentDir, id, dir }: { agentDir: string; id: string; dir?: string },
    code: string | null,
  ): Promise<{ mtimeMs: number; by: string | null } | null> {
    const never: { mtimeMs: number; by: string | null } = { mtimeMs: 0, by: null };
    let record = never;
    try {
      const file = recordFile(agentDir, id);
      const { mtimeMs } = await fs.stat(file);
      const read = JSON.parse(await fs.readFile(file, "utf8")) as Partial<BuildRecord>;
      if (read.packed === true && read.code === code) return null;
      record = read.packed === true ? never : { mtimeMs, by: read.code ?? null };
    } catch {
      // Never compiled here.
    }
    if (dir === undefined || record.by === code) return record;
    const revision = (await readFolder(dir, id))?.revision;
    return revision !== undefined && (await this.shipped()).has(revision) ? null : record;
  }

  /** The revisions of the workbenches the app was packed with. */
  private shipped(): Promise<Set<string>> {
    return (this.revisions ??= (async () => {
      const dir = path.join(path.dirname(this.codeFile), PACKED_DIR);
      const out = new Set<string>();
      for (const name of await fs.readdir(dir).catch(() => [])) {
        try {
          const text = await fs.readFile(path.join(dir, name), "utf8");
          out.add((JSON.parse(text) as PackedBuild).revision);
        } catch {
          // Damaged: opening it compiles, and says so.
        }
      }
      return out;
    })());
  }

  /** The compile thread's file, or null where this server compiles on its own thread. */
  private threadFile(): string | null {
    return this.here ? null : (this.host.thread ?? shippedThread)(this.host.assets());
  }

  /** The compiler off this thread, or null where there is none. */
  private compiler(): CompilerThread | null {
    if (this.closed) return null;
    const file = this.threadFile();
    if (file === null) return null;
    if (this.thread !== null) return this.thread;
    const data = () => ({
      compiler: compilerIdentity(this.host.assets()).file,
      platform: this.host.platform(),
      keys: this.host.keys,
    });
    return (this.thread = new CompilerThread(file, data, { apart: this.host.apart }));
  }

  /**
   * On a thread of its own, so that the server answers meanwhile. Here only where the thread
   * cannot be started: run from its sources, or shipped without the thread's file.
   */
  private async compile(job: BuildJob, check: () => void): Promise<BuildOutput> {
    if (this.closed) throw new Error("the server is stopping");
    check();
    const thread = this.compiler();
    if (thread !== null) {
      try {
        return await thread.run(job);
      } catch (err) {
        if (!(err instanceof ThreadUnavailable)) throw err;
        this.here = true;
        this.host.log(`compiling on the server's own thread: ${err.message}`);
      }
    }
    const ts = await loadTypeScript(this.host.assets());
    check();
    return buildWorkbench(ts, this.host.platform(), this.host.keys, job);
  }

  /** On the compiler's thread, which has just built these pages; without one, here. */
  private async hints(
    folder: WorkbenchFolder,
    source: readonly SourceFile[],
    web: WebFiles,
  ): Promise<string[]> {
    const parts = requireUiRuntime(web).manifest.kit?.parts ?? {};
    const pages = pagesOf(source.map((file) => [file.rel, file.body] as const));
    const job = { pages, components: Object.keys(parts) };
    const thread = this.compiler();
    const hints = thread === null ? findHints(job) : await thread.hints(job);
    await keepHints(folder, await this.code, hints);
    return hints;
  }

  /**
   * Of a build that was kept: a server may have stopped before it looked, or its code is another. An
   * app as it was packed gets none: nobody here wrote it, and opening it starts no compiler.
   */
  private async keptHints(
    folder: WorkbenchFolder,
    source: readonly SourceFile[],
    web: WebFiles,
  ): Promise<Pick<Build, "pageHints" | "hints">> {
    const links = path.join(folder.dir, BUILD_DIR, folder.revision, UI_DIR, PAGE_LINKS_FILE);
    if (this.cameWithTheApp(folder.revision) || !existsSync(links)) return {};
    const pageHints = await keptHints(folder, await this.code);
    return pageHints === undefined
      ? { hints: () => this.hints(folder, source, web) }
      : { pageHints };
  }

  private async kept(
    agentDir: string,
    folder: WorkbenchFolder,
    key: string | null,
  ): Promise<Build | null> {
    if (key === null) return null;
    let record: BuildRecord;
    try {
      record = JSON.parse(
        await fs.readFile(recordFile(agentDir, folder.id), "utf8"),
      ) as BuildRecord;
      if (record.key !== key || record.files[ENTRY_OUT] === undefined) return null;
    } catch {
      return null;
    }
    const outDir = path.join(folder.dir, BUILD_DIR, folder.revision);
    const files = new Map<string, Uint8Array>();
    for (const [rel, hash] of Object.entries(record.files)) {
      if (!isSafeRelPath(rel)) return null;
      const body = await fs.readFile(path.join(outDir, ...rel.split("/"))).catch(() => null);
      if (body === null || digest(body) !== hash) return null;
      files.set(rel, body);
    }
    if (record.packed === true) this.unpacked.add(folder.revision);
    return {
      load: () => importFrom(outDir, files),
      pages: record.pages,
      commit: async () => undefined,
      discard: () => undefined,
    };
  }

  private made(
    agentDir: string,
    folder: WorkbenchFolder,
    output: BuildOutput,
    key: string | null,
    by: Pick<BuildRecord, "code" | "packed">,
  ): Build {
    const outDir = path.join(folder.dir, BUILD_DIR, folder.revision);
    const { files, staging } = output;
    return {
      load: () => importFrom(outDir, files),
      pages: staging !== null,
      commit: async () => {
        if (staging !== null) commitPages(folder, staging);
        try {
          if (key === null) return await this.forget(agentDir, folder.id);
          await this.record(agentDir, folder.id, {
            key,
            ...by,
            pages: staging !== null,
            files: Object.fromEntries([...files].map(([rel, text]) => [rel, digest(text)])),
          });
        } catch (err) {
          // Not kept (a full disk): the next start compiles again, this load stands.
          const why = err instanceof Error ? err.message : String(err);
          this.host.log(`${folder.id}@${folder.revision}: build not kept: ${why}`);
        }
      },
      discard: () => {
        if (staging !== null) discardPages(staging);
      },
    };
  }

  private async record(agentDir: string, id: string, record: BuildRecord): Promise<void> {
    const file = recordFile(agentDir, id);
    const staged = `${file}.${process.pid}.tmp`;
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    try {
      await fs.writeFile(staged, JSON.stringify(record));
      await fs.rename(staged, file);
    } catch (err) {
      await fs.rm(staged, { force: true }).catch(() => undefined);
      throw err;
    }
  }
}

/**
 * Imports `index.js` of `outDir` with these bytes for the files of `outDir`: what its imports name
 * still resolves from the folder, and is read from disk only where it is not among them.
 */
async function importFrom(
  outDir: string,
  files: ReadonlyMap<string, string | Uint8Array>,
): Promise<unknown> {
  // An import's URL carries the file's real path.
  const at = await fs.realpath(outDir);
  const bodies = new Map(
    [...files]
      .filter(([rel]) => !rel.startsWith(`${UI_DIR}/`))
      .map(([rel, body]) => [pathToFileURL(path.join(at, ...rel.split("/"))).href, body]),
  );
  const hooks = registerHooks({
    load(url, context, nextLoad) {
      const body = bodies.get(url);
      if (body === undefined) return nextLoad(url, context);
      const format = url.endsWith(".json") ? "json" : url.endsWith(".cjs") ? "commonjs" : "module";
      return { format, source: body, shortCircuit: true };
    },
  });
  try {
    return await import(pathToFileURL(path.join(at, ENTRY_OUT)).href);
  } finally {
    hooks.deregister();
  }
}
