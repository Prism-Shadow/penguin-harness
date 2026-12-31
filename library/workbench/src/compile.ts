/**
 * A workbench's source, checked and transpiled by the server.
 *
 * A workbench is TypeScript — `index.ts`, never JavaScript: what its handler returns and
 * which host members it calls are then questions the compiler answers before any of it
 * runs, not ones the first request answers. The server builds one program from the entry
 * (and whatever it imports), under options the HOST fixes — `strict`, NodeNext; a
 * `tsconfig.json` in the folder is not consulted, so a workbench cannot switch strictness
 * off for itself. `@prismshadow/penguin-server/plugin` resolves to the types the harness
 * wrote into the folder (./harness-types.ts), never to a package: what the workbench was
 * written against. Whether that still fits this platform is ../plugin/iface-check.ts. Node's
 * own modules (`node:fs`, `node:path`, `node:net`, …) are typed from the `@types/node` this
 * server carries (../plugin/typescript.ts `nodeTypesRoot`), and no other `@types` package is:
 * the handler runs in this process, so it reads and writes its folders with Node's `fs`.
 *
 * A second, virtual root file assigns the default export to `WorkbenchPackage`, so the
 * shape is checked even when the author left `satisfies WorkbenchPackage` out (in which
 * case `strict` has already refused the untyped parameters).
 *
 * Any diagnostic fails the load. A clean program is emitted into
 * `<workbench>/.build/<revision>/` — inside the folder, so the emitted code resolves the
 * workbench's own dependencies the way its source does; a dot-directory, so it is no part
 * of the revision, the recorded versions or what the watcher reacts to. Pages written in TSX
 * are a second program of the same load, emitted beside it into `ui/` (./compile-ui.ts). A
 * later start loads the same output again without compiling (./builds.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { keepDeclarationFiles } from "@prismshadow/penguin-library-http/declaration-files";
import type { WorkbenchFolder } from "./store.js";
import { digest, serveSource, UI_DIR, type Source } from "./source-host.js";

/** The compiler handle this module drives: the `typescript` package as the host loads it. */
type TypeScript = typeof import("typescript");

/** The folder beside a workbench's source that holds the harness's rendered types. */
export const HARNESS_DIR = ".harness";
const TYPES_FILE = "plugin.d.ts";

/** The declarations a workbench's `@prismshadow/penguin-server/plugin` import resolves to. */
export function harnessTypesFile(dir: string): string {
  return path.join(dir, HARNESS_DIR, TYPES_FILE);
}

export const ENTRY = "index.ts";
export const BUILD_DIR = ".build";
/** The module a workbench imports its types from. */
export const TYPES_MODULE = "@prismshadow/penguin-server/plugin";
const CHECK_FILE = "__workbench_check__.ts";
const CHECK_SOURCE = `import type { WorkbenchPackage } from ${JSON.stringify(TYPES_MODULE)};
import pkg from "./index.js";
const check: WorkbenchPackage = pkg;
void check;
`;
/** Diagnostics reported per load; a broken import alone can produce hundreds. */
const MAX_DIAGNOSTICS = 12;

export class WorkbenchCompileError extends Error {}

/** What one program emitted. */
export interface Emitted {
  /** Each file by its path below `.build/<revision>/`. */
  files: Map<string, string>;
  /** Whether the source and this server's own declarations were all it read (./source-host.ts). */
  closed: boolean;
}

/**
 * An entry the source holds none of may still be compiled from disk: a link, which is no source,
 * or a name in another case on a disk that folds it. A plain file there now came after the source
 * was read, and is the next load's.
 */
function readFromDisk(entry: string, source: Source): boolean {
  const found = fs.lstatSync(entry, { throwIfNoEntry: false });
  return (
    found !== undefined &&
    (found.isSymbolicLink()
      ? fs.existsSync(entry)
      : [...source.keys()].some((rel) => rel.toLowerCase() === ENTRY))
  );
}

/** How a workbench's server code is checked and emitted, wherever it lies. */
export function codeOptions(
  ts: TypeScript,
  nodeTypes: string | null,
): import("typescript").CompilerOptions {
  return {
    strict: true,
    noEmitOnError: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    esModuleInterop: true,
    forceConsistentCasingInFileNames: true,
    skipLibCheck: true,
    // Node's declarations and nothing else from any `@types`, wherever the server was started.
    ...(nodeTypes !== null ? { typeRoots: [nodeTypes], types: ["node"] } : { types: [] }),
  };
}

/**
 * Type-checks the workbench and emits it. The files read are `source`, the bytes the folder's
 * revision was taken from, so an edit made meanwhile never ends up under an older revision.
 * `nodeTypes` is the `@types` folder holding `@types/node`, or null when this installation
 * carries none (a `node:` import then fails the load).
 */
export function compileWorkbench(
  ts: TypeScript,
  folder: WorkbenchFolder,
  source: Source,
  nodeTypes: string | null,
): Emitted {
  const { dir, revision } = folder;
  const entry = path.join(dir, ENTRY);
  if (!source.has(ENTRY) && !readFromDisk(entry, source)) {
    const js = ["index.mjs", "index.js"].find((f) => fs.existsSync(path.join(dir, f)));
    throw new WorkbenchCompileError(
      js === undefined
        ? `no ${ENTRY} next to package.json`
        : `a workbench is written in TypeScript: rename ${js} to ${ENTRY} and type its default export (\`satisfies WorkbenchPackage\`)`,
    );
  }
  const outDir = path.join(dir, BUILD_DIR, revision);
  const options = { ...codeOptions(ts, nodeTypes), rootDir: dir, outDir };
  const checkFile = path.join(dir, CHECK_FILE);
  const same = (file: string) => path.resolve(file) === checkFile;
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (file) => same(file) || fileExists.call(host, file);
  host.readFile = (file) => (same(file) ? CHECK_SOURCE : readFile.call(host, file));
  host.getSourceFile = (file, languageVersion, ...rest) =>
    same(file)
      ? ts.createSourceFile(file, CHECK_SOURCE, languageVersion, true)
      : getSourceFile.call(host, file, languageVersion, ...rest);
  const types = {
    resolvedFileName: harnessTypesFile(dir),
    extension: ts.Extension.Dts,
    isExternalLibraryImport: false,
  };
  host.resolveModuleNameLiterals = (literals, containingFile, redirected, opts, sourceFile) =>
    literals.map((literal) =>
      literal.text === TYPES_MODULE
        ? { resolvedModule: types }
        : ts.resolveModuleName(
            literal.text,
            containingFile,
            opts,
            host,
            undefined,
            redirected,
            ts.getModeForUsageLocation(sourceFile, literal, opts),
          ),
    );

  keepDeclarationFiles(ts, host, options);
  const reads = serveSource(ts, host, dir, source, [harnessTypesFile(dir), checkFile]);

  const program = ts.createProgram([entry, checkFile], options, host);
  const all = ts.getPreEmitDiagnostics(program);
  // The virtual root asks what `satisfies WorkbenchPackage` already asks; when the author's
  // own files have something to say, its copy of the same complaint is left out.
  const authored = all.filter((d) => d.file === undefined || !same(d.file.fileName));
  const diagnostics = authored.length > 0 ? authored : all;
  if (diagnostics.length > 0) throw new WorkbenchCompileError(describe(ts, dir, diagnostics));

  const files = new Map<string, string>();
  for (const authoredFile of program.getSourceFiles()) {
    if (authoredFile.isDeclarationFile || same(authoredFile.fileName)) continue;
    if (program.isSourceFileFromExternalLibrary(authoredFile)) continue;
    const result = program.emit(authoredFile, (fileName, text) => {
      files.set(path.relative(outDir, fileName).split(path.sep).join("/"), text);
    });
    if (result.emitSkipped) {
      throw new WorkbenchCompileError(describe(ts, dir, result.diagnostics));
    }
  }

  // Everything but the pages' emit (./compile-ui.ts), which replaces itself only once a load
  // succeeds: a failed reload of this same revision leaves the serving pages in place.
  // A file that already holds what would be written stays: the instance now serving may be of
  // this revision too, and may import one of its files only later.
  let previous: string[] = [];
  try {
    previous = fs.readdirSync(outDir);
  } catch {
    // Nothing emitted for this revision yet.
  }
  const kept = new Set([...files.keys()].map((rel) => rel.split("/")[0]));
  for (const name of previous) {
    if (name !== UI_DIR && !kept.has(name)) {
      fs.rmSync(path.join(outDir, name), { recursive: true, force: true });
    }
  }
  for (const [rel, text] of files) {
    const file = path.join(outDir, ...rel.split("/"));
    if (digestOnDisk(file) === digest(text)) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return { files, closed: reads.closed(program) };
}

function digestOnDisk(file: string): string | null {
  try {
    return digest(fs.readFileSync(file));
  } catch {
    return null;
  }
}

/** What the last load came to, beside the emitted code: see {@link writeLoadStatus}. */
export const STATUS_FILE = "status.json";

/**
 * Writes `.build/status.json` after every load, good or bad. The Agent that wrote the
 * workbench has its files and nothing else — no session with the HTTP API — so this is how
 * it learns whether the edit it just made loaded, and what the compiler said if it did not:
 * edit, wait a moment, read this file.
 */
export function writeLoadStatus(
  dir: string,
  status: {
    revision: string;
    checkedAt: string;
    error: string | null;
    tabs: string[];
    hints: string[];
    /** The hints about its pages (./page-hints.ts); null while they are looked for. */
    pageHints?: string[] | null;
  },
): void {
  try {
    fs.mkdirSync(path.join(dir, BUILD_DIR), { recursive: true });
    const file = path.join(dir, BUILD_DIR, STATUS_FILE);
    fs.writeFileSync(
      `${file}.tmp`,
      `${JSON.stringify({ ok: status.error === null, ...status }, null, 1)}\n`,
    );
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // The folder may have just been removed; the status of a workbench that is gone is moot.
  }
}

/** What `.build/status.json` records of the last load of a folder. */
export interface LoadStatus {
  /** The revision that load read; null when the file does not say. */
  revision: string | null;
  failed: boolean;
  /** The load error, when the file records one. */
  error: string | null;
}

/** The last load's status as {@link writeLoadStatus} left it; null when there is none to read. */
export async function readLoadStatus(dir: string): Promise<LoadStatus | null> {
  const file = path.join(dir, BUILD_DIR, STATUS_FILE);
  let status: unknown;
  try {
    status = JSON.parse(await fs.promises.readFile(file, "utf8"));
  } catch {
    // Never loaded here, or the file was cut short: it says nothing.
    return null;
  }
  // Whatever else the file holds, a field it lacks reads as unsaid.
  const { revision, ok, error } = (status ?? {}) as Record<string, unknown>;
  return {
    revision: typeof revision === "string" ? revision : null,
    failed: ok === false,
    error: typeof error === "string" ? error : null,
  };
}

/** Drops the emitted code of every revision but `keep` (the one now serving). */
export function pruneBuilds(dir: string, keep: string): void {
  const base = path.join(dir, BUILD_DIR);
  let entries: string[];
  try {
    entries = fs.readdirSync(base);
  } catch {
    return;
  }
  for (const name of entries) {
    if (name === keep || name === STATUS_FILE) continue;
    fs.rmSync(path.join(base, name), { recursive: true, force: true });
  }
}

/**
 * An assignability failure arrives as a chain from the outermost type down to the member
 * that does not fit, each level restating the whole shape. The first line says what was
 * being assigned and the last two say what is wrong; the levels between are dropped.
 */
function briefly(chain: string): string {
  const lines = chain.split("\n").map((line) => line.trim());
  const kept = lines.length <= 4 ? lines : [lines[0]!, "…", ...lines.slice(-2)];
  return kept.join("\n    ");
}

/** The compiler's diagnostics as a load error: `<file>:<line>:<col> TS<code> <message>`, capped. */
export function describe(
  ts: TypeScript,
  dir: string,
  diagnostics: readonly import("typescript").Diagnostic[],
): string {
  const lines = diagnostics.slice(0, MAX_DIAGNOSTICS).map((d) => {
    const text = briefly(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    if (d.file === undefined || d.start === undefined) return `TS${d.code} ${text}`;
    const at = d.file.getLineAndCharacterOfPosition(d.start);
    const file = path.relative(dir, d.file.fileName).split(path.sep).join("/");
    // The virtual root file is the server's question, not a file the author can open.
    const where =
      file === CHECK_FILE ? "default export" : `${file}:${at.line + 1}:${at.character + 1}`;
    return `${where} TS${d.code} ${text}`;
  });
  if (diagnostics.length > MAX_DIAGNOSTICS) {
    lines.push(`… and ${diagnostics.length - MAX_DIAGNOSTICS} more`);
  }
  return lines.join("\n");
}
