/**
 * Everything a load asks the compiler, in one call: the types a new workbench is given, its
 * server code, its TSX pages, and whether the interfaces it was written against still fit this
 * platform. It touches the workbench's folder and nothing else of the server.
 */
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { IfaceQuestion } from "@prismshadow/penguin-library-http/iface-check";
import type { TypeScript } from "@prismshadow/penguin-library-http/typescript";
import { keepDeclarationFiles } from "@prismshadow/penguin-library-http/declaration-files";
import { codeOptions, compileWorkbench } from "./compile.js";
import { compileWorkbenchUi, pageOptions, discardPages, hasTsxPages } from "./compile-ui.js";
import {
  checkWorkbenchIfaces,
  harnessIdentity,
  installHarnessTypes,
  readHarnessTable,
} from "./harness-types.js";
import type { Source } from "./source-host.js";
import type { WorkbenchFolder } from "./store.js";
import { normalizeLegacyHarnessTable } from "./workbench-compat.js";
import { requireUiRuntime, type WebFiles } from "./ui-runtime.js";

/** What a workbench's manifests ask of the platform, and the table that answers them. */
export interface IfaceAsk {
  /** The interfaces its manifests name. */
  questions: IfaceQuestion[];
  /** Those among them that are not in the platform's base table. */
  extraKeys: readonly string[];
  /** The base table, with the declarations of `extraKeys` that the platform has. */
  platform: IfaceTable & { hash?: string };
}

export interface BuildJob {
  folder: WorkbenchFolder;
  /** The bytes the folder's revision was taken from. */
  source: Source;
  ask: IfaceAsk;
  /** The `@types` folder its server code is checked with. */
  nodeTypes: string | null;
  /** Where the page runtime is; read only for a folder with TSX pages. */
  web: WebFiles;
  now: Date;
}

export interface BuildOutput {
  /** Every emitted file by its path below `.build/<revision>/`, pages included. */
  files: Map<string, string>;
  /** Where the pages wait for the load to succeed; null when there are none to compile. */
  staging: string | null;
  /** Whether the source and this server alone decided the output (./source-host.ts). */
  closed: boolean;
  /** The types it was checked against (./harness-types.ts `harnessIdentity`). */
  harness: string | null;
}

/**
 * Parses the declarations every workbench is checked against, which is most of a first build, so
 * that the next one finds them kept. It checks no workbench and writes nothing.
 */
export function parseDeclarations(ts: TypeScript, nodeTypes: string | null): void {
  for (const options of [codeOptions(ts, nodeTypes), pageOptions(ts)]) {
    const host = ts.createCompilerHost(options);
    keepDeclarationFiles(ts, host, options);
    // A program without files of its own would take none of the libraries either.
    const empty = "/empty.ts";
    const { getSourceFile, fileExists } = host;
    host.fileExists = (file) => file === empty || fileExists.call(host, file);
    host.getSourceFile = (file, version, ...rest) =>
      file === empty
        ? ts.createSourceFile(file, "export {};", version)
        : getSourceFile.call(host, file, version, ...rest);
    // Checking the empty file binds the declarations, which stays with them.
    ts.getPreEmitDiagnostics(ts.createProgram([empty], options, host));
  }
}

/**
 * Checks and emits one workbench; throws the load's error. A new one takes its types from `base`,
 * whatever else its manifests ask for.
 */
export async function buildWorkbench(
  ts: TypeScript,
  base: IfaceTable & { hash?: string },
  keys: readonly [host: string, main: string],
  job: BuildJob,
): Promise<BuildOutput> {
  const { folder, source, ask } = job;
  // A new workbench takes its types from THIS harness; one that has them keeps them, and they
  // are its side of the comparison below.
  installHarnessTypes(folder.dir, base, keys, job.now);
  // Before they are read: a change from here on makes the output's key differ, never pass.
  const harness = harnessIdentity(folder.dir);
  const code = compileWorkbench(ts, folder, source, job.nodeTypes);
  // Pages in TSX are the same load's second program, checked against the runtime this server
  // serves them with; a folder of plain pages never touches the runtime.
  const pages = hasTsxPages(folder.files)
    ? await compileWorkbenchUi(ts, folder, source, requireUiRuntime(job.web))
    : null;
  try {
    const written = readHarnessTable(folder.dir);
    if (typeof written === "string") throw new Error(written);
    const fit = checkWorkbenchIfaces(
      ts,
      folder.dir,
      ask.platform,
      written,
      normalizeLegacyHarnessTable(written, ...keys),
      ask.extraKeys.length === 0 ? keys : [],
      ask.questions,
    );
    // An interface the workbench names but holds no types for cannot be compared, and for a
    // workbench that is a problem, not a pass.
    const misfits = [
      ...fit.uncompared.map((q) => `${q}: not among the types this workbench was written against`),
      ...fit.problems,
    ];
    if (misfits.length > 0) throw new Error(misfits.join("\n"));
  } catch (err) {
    if (pages !== null) discardPages(pages.staging);
    throw err;
  }
  return {
    files: new Map([...code.files, ...(pages?.files ?? [])]),
    staging: pages?.staging ?? null,
    closed: code.closed && (pages?.closed ?? true),
    harness,
  };
}
