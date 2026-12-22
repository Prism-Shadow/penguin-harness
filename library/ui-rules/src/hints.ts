/**
 * What an Agent is told about the workbench pages it just wrote, where it looks anyway: the load
 * status and the output of a build. Nothing for a clean page; never more than a screen of code.
 */
import { formatFindings } from "./format.js";
import { readable } from "./read/source.js";
import { rulesTold, type Switches } from "./rules/index.js";
import { pageSurface, scan, scanAside, worstFirst, type ScanOptions } from "./scan.js";
import type { ScanFile, ScanResult, Surface } from "./types.js";

/** All lines together: about 600 tokens, however much is wrong. */
const CHARACTERS = 1800;

/** How one app's pages are scanned for an Agent, or null when there is nothing to read or to tell. */
function hintScan(files: readonly ScanFile[], switches?: Switches): ScanOptions | null {
  if (!files.some((file) => readable(file.path))) return null;
  const surface = pageSurface(files);
  const rules = rulesTold(surface, switches).map((rule) => rule.id);
  return rules.length === 0 ? null : { surface, rules, switches };
}

/** One list for all apps of a kind, so that a fault they share is one line and the cap holds. */
function said(results: readonly ScanResult[]): string[] {
  const kinds = new Map<Surface, ScanResult>();
  for (const result of results) {
    if (result.findings.length === 0) continue;
    const same = kinds.get(result.surface);
    kinds.set(
      result.surface,
      same === undefined
        ? result
        : { ...same, findings: [...same.findings, ...result.findings].sort(worstFirst) },
    );
  }
  const characters = Math.floor(CHARACTERS / Math.max(1, kinds.size));
  return [...kinds.values()].flatMap((result) => formatFindings(result, { characters }));
}

/** The hints for some apps, each given as the files of its pages. */
export function hints(apps: readonly (readonly ScanFile[])[], switches?: Switches): string[] {
  return said(
    apps.flatMap((files) => {
      const options = hintScan(files, switches);
      return options === null ? [] : [scan(files, options)];
    }),
  );
}

/** The hints for one app, found between a server's other work. Null when `signal` stopped it. */
export async function hintsAside(
  files: readonly ScanFile[],
  { signal, switches }: { readonly signal?: AbortSignal; readonly switches?: Switches } = {},
): Promise<string[] | null> {
  const options = hintScan(files, switches);
  if (options === null) return [];
  const result = await scanAside(files, {
    ...options,
    ...(signal === undefined ? {} : { signal }),
  });
  return result === null ? null : said([result]);
}
