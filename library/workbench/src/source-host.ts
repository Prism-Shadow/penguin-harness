/**
 * What a workbench's compile reads: the bytes its revision was taken from, not whatever the disk
 * holds by the time the compiler gets to a file. Its output is kept under that revision and
 * loaded again after a restart (./builds.ts), so the two must be of the same bytes.
 *
 * Only the folder's source comes from there. What the source reaches beyond it (a package the
 * author installed, a linked file) is read from disk, and {@link SourceReads.closed} says that it was:
 * no revision covers those files, so such a build is made anew at each start.
 */
import { createHash } from "node:crypto";
import { isBuiltin } from "node:module";
import path from "node:path";

type TypeScript = typeof import("typescript");
type CompilerHost = import("typescript").CompilerHost;

/** The folder of a workbench's own pages. */
export const UI_DIR = "ui";

export function isSafeRelPath(rel: string): boolean {
  if (rel === "" || rel.startsWith("/") || rel.includes("\\")) return false;
  return rel.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

/** A folder's source by its path relative to the folder, `/` between segments. */
export type Source = ReadonlyMap<string, Uint8Array>;

export const digest = (body: string | Uint8Array): string =>
  createHash("sha256").update(body).digest("hex");

const relTo = (dir: string, file: string): string =>
  path.relative(dir, path.resolve(file)).split(path.sep).join("/");

/** Decoded as the compiler's own file reading does: UTF-8 unless a byte order mark says otherwise. */
function textOf(body: Uint8Array): string {
  const [a, b] = body;
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(body);
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(body);
  return new TextDecoder().decode(body);
}

export interface SourceReads {
  /**
   * Whether the program's root files and everything the authored files name were the source
   * itself, a file under one of `own` (this server's) or one of Node's modules: then the revision
   * and the server decide the output, and nothing else on this computer does.
   */
  closed(program: import("typescript").Program): boolean;
}

/**
 * Makes `host` answer for the files of `source`. Call it once `host` is otherwise complete: it
 * answers before the overrides made earlier.
 */
export function serveSource(
  ts: TypeScript,
  host: CompilerHost,
  dir: string,
  source: Source,
  own: readonly string[],
): SourceReads {
  const { fileExists, readFile, getSourceFile, directoryExists, resolveModuleNameLiterals } = host;
  const folders = new Set<string>();
  for (const rel of source.keys()) {
    for (let at = rel.lastIndexOf("/"); at > 0; at = rel.lastIndexOf("/", at - 1)) {
      folders.add(rel.slice(0, at));
    }
  }
  const bodyOf = (file: string) => source.get(relTo(dir, file));
  const known = (file: string) =>
    bodyOf(file) !== undefined ||
    own.some((at) => {
      const rel = path.relative(at, path.resolve(file));
      return !rel.startsWith("..") && !path.isAbsolute(rel);
    });
  let outside = false;

  host.fileExists = (file) => bodyOf(file) !== undefined || fileExists.call(host, file);
  host.directoryExists = (at) =>
    folders.has(relTo(dir, at)) || (directoryExists?.call(host, at) ?? true);
  host.readFile = (file) => {
    const body = bodyOf(file);
    return body === undefined ? readFile.call(host, file) : textOf(body);
  };
  host.getSourceFile = (file, languageVersion, ...rest) => {
    const body = bodyOf(file);
    return body === undefined
      ? getSourceFile.call(host, file, languageVersion, ...rest)
      : ts.createSourceFile(file, textOf(body), languageVersion);
  };
  host.resolveModuleNameLiterals = (literals, containingFile, ...rest) => {
    const found = resolveModuleNameLiterals!.call(host, literals, containingFile, ...rest);
    if (bodyOf(containingFile) !== undefined) {
      literals.forEach((literal, i) => {
        if (isBuiltin(literal.text)) return;
        const file = found[i]?.resolvedModule?.resolvedFileName;
        if (file === undefined || !known(file)) outside = true;
      });
    }
    return found;
  };

  return {
    closed: (program) =>
      !outside &&
      program.getRootFileNames().every(known) &&
      program
        .getSourceFiles()
        .filter((file) => bodyOf(file.fileName) !== undefined)
        .every(
          (file) =>
            file.typeReferenceDirectives.every((ref) => ref.fileName === "node") &&
            file.referencedFiles.every((ref) =>
              known(path.resolve(path.dirname(file.fileName), ref.fileName)),
            ),
        ),
  };
}
