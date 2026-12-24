/**
 * A workbench's compiled output, made once and loaded again for as long as it is what compiling
 * would give.
 *
 * The output lies in the workbench's folder (`.build/<revision>/`), where its imports resolve.
 * What it was made from lies apart, in the server's own part of the Agent's directory:
 *
 *   <agentDir>/workbench-builds/<id>.json   { key, pages, files: { <path>: <sha256> } }
 *
 * The key covers everything the output depends on: the source's revision, this server's code, the
 * compiler and Node's declarations, the platform's interface table, the types the workbench was
 * written against and the page runtime its pages were checked with. With the same key and files
 * that still have their hashes, the checks that passed would pass again and the output would be
 * the same, so neither is repeated. Anything else is compiled as if nothing were there: another
 * version of the server, a file cut short or edited, a record that does not read.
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
import { commitPages, discardPages, hasTsxPages, stagePages } from "./compile-ui.js";
import { harnessIdentity, installHarnessTypes, ownHarnessIdentity } from "./harness-types.js";
import { COMPILE_WORKER_FILE, CompilerThread, ThreadUnavailable } from "./compiler-thread.js";
import { digest } from "./source-host.js";
import type { SourceFile } from "./repo.js";
import { isSafeRelPath, UI_DIR, type WorkbenchFolder } from "./store.js";
import { uiRuntimeIdentity, type WebFiles } from "./ui-runtime.js";

const ENTRY_OUT = "index.js";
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
  /** The server's code, which is in the key as well: {@link WorkbenchBuilds.warm} looks at it alone. */
  code: string | null;
  pages: boolean;
  files: Record<string, string>;
}

/** Output the app was packed with, bodies and all. */
interface PackedBuild {
  /** Of the files and `pages`: a damaged file is compiled over. */
  digest: string;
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
  /** While an app is packed: where what is compiled is written as well, for it to ship. */
  packInto?: string | undefined;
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
   * compiled now. `fresh` compiles in any case. Throws the load's error.
   */
  async build(
    agentDir: string,
    folder: WorkbenchFolder,
    source: readonly SourceFile[],
    questions: IfaceQuestion[],
    fresh: boolean,
  ): Promise<Build> {
    const nodeTypes = nodeTypesRoot(this.host.assets());
    const web = this.host.web();
    // Everything but the types the workbench was written against, which a first build writes.
    const parts = [
      await this.code,
      this.host.compiler?.() ?? compilerIdentity(this.host.assets()).id,
      nodeTypesIdentity(nodeTypes),
      tableIdentity(this.host.platform()),
      folder.revision,
      JSON.stringify(questions),
      hasTsxPages(folder.files) ? await uiRuntimeIdentity(web) : "",
    ];
    const keyFor = (harness: string | null): string | null =>
      harness === null || parts.includes(null) ? null : digest(JSON.stringify([...parts, harness]));

    if (!fresh) {
      const kept = await this.kept(agentDir, folder, keyFor(harnessIdentity(folder.dir)));
      if (kept !== null) return kept;
    }
    const own = this.ownHarness();
    const packedKey = folder.unread.length === 0 ? keyFor(own) : null;
    if (!fresh && packedKey !== null) {
      const packed = await this.packed(packedKey);
      if (packed !== null) {
        // As a build does: the Agent writes against them, and its record goes by them.
        installHarnessTypes(folder.dir, this.host.platform(), this.host.keys, this.host.now());
        return this.unpack(agentDir, folder, packed, keyFor(harnessIdentity(folder.dir)));
      }
    }
    const output = await this.compile({
      folder,
      source: new Map(source.map((file) => [file.rel, file.body])),
      questions,
      nodeTypes,
      web,
      now: this.host.now(),
    });
    const whole = output.closed && folder.unread.length === 0;
    if (whole && packedKey !== null && output.harness === own) await this.pack(packedKey, output);
    return this.made(agentDir, folder, output, whole ? keyFor(output.harness) : null);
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
    const file = path.join(path.dirname(this.codeFile), PACKED_DIR, `${key}.json`);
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
    this.host.log(`[workbenches] ${file} is damaged: the workbench is compiled`);
    return null;
  }

  /** Puts packed output where a compile puts its own: the code in place, the pages aside. */
  private async unpack(
    agentDir: string,
    folder: WorkbenchFolder,
    packed: PackedBuild,
    key: string | null,
  ): Promise<Build> {
    const files = new Map(Object.entries(packed.files));
    const outDir = path.join(folder.dir, BUILD_DIR, folder.revision);
    for (const [rel, text] of files) {
      if (rel.startsWith(`${UI_DIR}/`)) continue;
      const target = path.join(outDir, ...rel.split("/"));
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, text);
    }
    const staging = packed.pages ? stagePages(folder, files) : null;
    return this.made(agentDir, folder, { files, staging, closed: true, harness: null }, key);
  }

  /** Writes output for the app that is being packed; a failure fails the load, and so the packing. */
  private async pack(key: string, output: BuildOutput): Promise<void> {
    const dir = this.host.packInto;
    if (dir === undefined) return;
    const files = Object.fromEntries(output.files);
    const pages = output.staging !== null;
    const packed: PackedBuild = { digest: packedDigest(files, pages), files, pages };
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${key}.json`), JSON.stringify(packed));
  }

  /** Drops the record of a workbench that is gone. */
  async forget(agentDir: string, id: string): Promise<void> {
    await fs.rm(recordFile(agentDir, id), { force: true });
  }

  /**
   * Gets the compiler ready when opening one of these workbenches is about to need it: none of
   * them was built since this version of the server came, or none ever. What was built last says
   * it; one of an older version that nobody opens any more is not waited for. Never on the
   * server's own thread.
   */
  async warm(workbenches: readonly { agentDir: string; id: string }[]): Promise<void> {
    if (this.closed || this.here || workbenches.length === 0) return;
    const code = await this.code;
    const records = await Promise.all(
      workbenches.map(async ({ agentDir, id }) => {
        const file = recordFile(agentDir, id);
        try {
          const { mtimeMs } = await fs.stat(file);
          const { code: by } = JSON.parse(await fs.readFile(file, "utf8")) as Partial<BuildRecord>;
          return { mtimeMs, by };
        } catch {
          return null;
        }
      }),
    );
    const built = records.filter((record) => record !== null);
    const newest = built.sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
    if (newest !== undefined && newest.by === code) return;
    try {
      this.compiler()?.warm(nodeTypesRoot(this.host.assets()));
    } catch {
      // No compiler here: the load that needs one says so.
    }
  }

  /** The compiler off this thread, or null where there is none. */
  private compiler(): CompilerThread | null {
    if (this.closed || this.here) return null;
    if (this.thread !== null) return this.thread;
    const file = (this.host.thread ?? shippedThread)(this.host.assets());
    if (file === null) return null;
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
  private async compile(job: BuildJob): Promise<BuildOutput> {
    if (this.closed) throw new Error("the server is stopping");
    const thread = this.compiler();
    if (thread !== null) {
      try {
        return await thread.run(job);
      } catch (err) {
        if (!(err instanceof ThreadUnavailable)) throw err;
        this.here = true;
        this.host.log(`[workbenches] compiling on the server's own thread: ${err.message}`);
      }
    }
    const ts = await loadTypeScript(this.host.assets());
    return buildWorkbench(ts, this.host.platform(), this.host.keys, job);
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
            code: await this.code,
            pages: staging !== null,
            files: Object.fromEntries([...files].map(([rel, text]) => [rel, digest(text)])),
          });
        } catch (err) {
          // Not kept (a full disk): the next start compiles again, this load stands.
          const why = err instanceof Error ? err.message : String(err);
          this.host.log(`[workbenches] ${folder.id}@${folder.revision}: build not kept: ${why}`);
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
