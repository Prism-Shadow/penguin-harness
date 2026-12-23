/**
 * What an Agent has installed, read from its Agent State: one directory per Skill, hook package or
 * workbench. Every conversation a browser opens asks for these lists, and every model context
 * reads two of them, so a package is read again only when its files changed since
 * (../plugin/kept-read.ts); each ask checks that for every package. The files a list is made from
 * lie at the top of each package's directory: nothing deeper is looked at.
 *
 * Asks for one Agent's list that come while it is being checked share one further check
 * (../plugin/steps.ts SharedRuns), so every answer is of the files as they were at or after its ask.
 */
import fs from "node:fs";
import path from "node:path";
import { TOP_ONLY, isAbsent, keepLastUsed, keptReadSteps } from "../plugin/kept-read.js";
import type { KeptRead } from "../plugin/kept-read.js";
import { SharedRuns, inSlices } from "../plugin/steps.js";

export class InstalledReads<T> {
  /** Per list directory, what each package directory in it last read to. */
  private readonly lists = new Map<string, Map<string, KeptRead<T | null>>>();
  private readonly runs = new SharedRuns<T[]>();

  /**
   * `read` reads one package directory with synchronous calls; null when it holds no package. It
   * calls `unsure` when a file is there and would not read: the package is then as good as absent
   * in this answer, and the next one reads it again.
   * `absent` says which failure to list the directory means that nothing is installed; any other
   * is thrown.
   */
  constructor(
    private readonly read: (dir: string, unsure: () => void) => T | null,
    private readonly absent: (err: NodeJS.ErrnoException) => boolean = () => true,
  ) {}

  /**
   * What the package directories in `base` read to, in the directory's order. A name that starts
   * with a dot is an install's staging directory, never a package. The items are the kept ones:
   * copy them, never change them.
   */
  list(base: string): Promise<T[]> {
    return this.runs.ask(base, () => inSlices(this.steps(base)));
  }

  private *steps(base: string): Generator<void, T[]> {
    const kept = this.lists.get(base) ?? new Map<string, KeptRead<T | null>>();
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(base, { withFileTypes: true });
    } catch (err) {
      this.lists.delete(base);
      if (this.absent(err as NodeJS.ErrnoException)) return [];
      throw err;
    }
    const names = entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name);
    // A package that is gone keeps nothing.
    const present = new Set(names);
    for (const name of kept.keys()) if (!present.has(name)) kept.delete(name);
    keepLastUsed(this.lists, base, kept);
    const items: T[] = [];
    for (const name of names) {
      const dir = path.join(base, name);
      const item = yield* keptReadSteps(kept, name, dir, TOP_ONLY, (unsure) =>
        this.read(dir, unsure),
      );
      if (item !== null) items.push(item);
    }
    return items;
  }
}

/**
 * A plain file's text, read at once, a link to one followed. Anything else under the name counts
 * as not there (ENOENT): a read at once of a pipe would hold the whole server until somebody
 * wrote to it.
 */
export function readFileNow(file: string): string {
  if (!fs.statSync(file).isFile()) {
    throw Object.assign(new Error(`Not a plain file: ${file}`), { code: "ENOENT" });
  }
  return fs.readFileSync(file, "utf8");
}

/** {@link readFileNow}, null for a file that will not read; `unsure` is called when it is there. */
export function readTextNow(file: string, unsure: () => void): string | null {
  try {
    return readFileNow(file);
  } catch (err) {
    if (!isAbsent(err)) unsure();
    return null;
  }
}
