/**
 * Everything a load asks the compiler, in one call: the types a new workbench is given, its
 * server code, its TSX pages, and whether the interfaces it was written against still fit this
 * platform. It touches the workbench's folder and nothing else of the server.
 */
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import { checkIfaces, type IfaceQuestion } from "@prismshadow/penguin-library-http/iface-check";
import type { TypeScript } from "@prismshadow/penguin-library-http/typescript";
import { compileWorkbench } from "./compile.js";
import { compileWorkbenchUi, discardPages, hasTsxPages } from "./compile-ui.js";
import { harnessIdentity, installHarnessTypes, readHarnessTable } from "./harness-types.js";
import type { Source } from "./source-host.js";
import type { WorkbenchFolder } from "./store.js";
import { normalizeLegacyHarnessTable } from "./workbench-compat.js";
import { requireUiRuntime, type WebFiles } from "./ui-runtime.js";

export interface BuildJob {
  folder: WorkbenchFolder;
  /** The bytes the folder's revision was taken from. */
  source: Source;
  /** The interfaces its manifests name. */
  questions: IfaceQuestion[];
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

/** Checks and emits one workbench; throws the load's error. */
export function buildWorkbench(
  ts: TypeScript,
  platform: IfaceTable & { hash?: string },
  keys: readonly string[],
  job: BuildJob,
): BuildOutput {
  const { folder, source } = job;
  // A new workbench takes its types from THIS harness; one that has them keeps them, and they
  // are its side of the comparison below.
  installHarnessTypes(folder.dir, platform, keys, job.now);
  // Before they are read: a change from here on makes the output's key differ, never pass.
  const harness = harnessIdentity(folder.dir);
  const code = compileWorkbench(ts, folder, source, job.nodeTypes);
  // Pages in TSX are the same load's second program, checked against the runtime this server
  // serves them with; a folder of plain pages never touches the runtime.
  const pages = hasTsxPages(folder.files)
    ? compileWorkbenchUi(ts, folder, source, requireUiRuntime(job.web))
    : null;
  try {
    const written = readHarnessTable(folder.dir);
    if (typeof written === "string") throw new Error(written);
    const [host, main] = keys as [string, string];
    const fit = checkIfaces(
      ts,
      platform,
      normalizeLegacyHarnessTable(written, host, main),
      job.questions,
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
