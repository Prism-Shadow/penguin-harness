/**
 * Declaration files parsed once per process, for every program the server builds.
 *
 * Each workbench load builds up to three programs (its server code, ./compile.ts in the
 * workbench library; its TSX pages, compile-ui.ts; the interface check, ./iface-check.ts), and
 * every one of them parses the same declarations again: the compiler's default libraries
 * (`lib.dom.d.ts` alone is megabytes), Node's types, React's. Listing an Agent's workbenches
 * right after a start loads every one of them, so that parse was most of the wait. A compiler
 * host passed through {@link keepDeclarationFiles} keeps each parsed `.d.ts` and hands the same
 * tree to the next program that asks for it — what the language service's document registry
 * does for an editor's projects.
 *
 * A kept tree is handed out only when it is the same file read the same way:
 * - the same path, by the same compiler (a process can hold two of one version, ./typescript.ts),
 *   under the same source-affecting compiler settings (the registry's own key) and the same parse
 *   options (target, module format, JSDoc mode);
 * - its size, inode and modification and change times unchanged since it was parsed, so a
 *   declaration rewritten on disk (a workbench's harness types after an update) is parsed anew;
 *   and a file modified in the last two seconds is not kept at all, since a second write in the
 *   same clock tick could leave its times as they were.
 * Only declaration files are kept: a program's own sources are the files that change between
 * loads, and they are small. A caller that asks for a fresh tree (`shouldCreateNewSourceFile`)
 * gets one.
 */
import { statSync } from "node:fs";
import type { TypeScript } from "./typescript.js";

type CompilerHost = import("typescript").CompilerHost;
type CompilerOptions = import("typescript").CompilerOptions;
type SourceFile = import("typescript").SourceFile;

interface Kept {
  stamp: string;
  file: SourceFile;
  /** The compiler that parsed it: the ids it gave the tree's nodes mean others to another one. */
  by: TypeScript;
}

const kept = new Map<string, Kept>();

/** How long a file must have gone unmodified for its tree to be kept. */
const SETTLE_MS = 2000;

/**
 * What a file's metadata says of its content — equal stamps, the same bytes as far as a stat can
 * tell — and whether it is settled: not modified in the last {@link SETTLE_MS}. A file system's
 * clock ticks in milliseconds or coarser, so a file written a moment ago may be written again in
 * the same tick with the same size and times; only a settled file's tree is kept.
 */
function stampOf(fileName: string): { stamp: string; settled: boolean } | null {
  try {
    const s = statSync(fileName, { bigint: true });
    return {
      stamp: `${s.size}:${s.ino}:${s.mtimeNs}:${s.ctimeNs}`,
      settled: s.mtimeNs < BigInt(Date.now() - SETTLE_MS) * 1_000_000n,
    };
  } catch {
    return null;
  }
}

/** One registry, for its settings key alone; it never holds a file. */
let registry: import("typescript").DocumentRegistry | null = null;

/**
 * Makes `host` hand out the declaration files it parsed for an earlier program under the same
 * settings, while they are unchanged on disk. Call it after any override of `getSourceFile`
 * the program needs (a virtual file), so that override still answers first for its own files.
 */
export function keepDeclarationFiles(
  ts: TypeScript,
  host: CompilerHost,
  options: CompilerOptions,
): void {
  registry ??= ts.createDocumentRegistry();
  const settings = String(registry.getKeyForCompilationSettings(options));
  const getSourceFile = host.getSourceFile;
  host.getSourceFile = (fileName, languageVersionOrOptions, onError, shouldCreateNewSourceFile) => {
    const fresh = () =>
      getSourceFile.call(
        host,
        fileName,
        languageVersionOrOptions,
        onError,
        shouldCreateNewSourceFile,
      );
    if (shouldCreateNewSourceFile === true || !fileName.endsWith(".d.ts")) return fresh();
    const parse =
      typeof languageVersionOrOptions === "object"
        ? `${languageVersionOrOptions.languageVersion}:${languageVersionOrOptions.impliedNodeFormat}:${languageVersionOrOptions.jsDocParsingMode}`
        : `${languageVersionOrOptions}`;
    const key = `${ts.version}\0${settings}\0${parse}\0${fileName}`;
    const stamp = stampOf(fileName);
    const last = kept.get(key);
    if (stamp !== null && last !== undefined && last.stamp === stamp.stamp && last.by === ts)
      return last.file;
    const file = fresh();
    if (file !== undefined && stamp !== null && stamp.settled) {
      kept.set(key, { stamp: stamp.stamp, file, by: ts });
    } else kept.delete(key);
    return file;
  };
}
