/**
 * What the UI rules (library/ui-rules) say about a workbench's pages: the hints beside a load's
 * own in `.build/status.json`, where the Agent that wrote the pages looks after every edit.
 *
 * The scan never holds a page up. It starts once the load has been answered and no other load is
 * running, one workbench at a time, and shares the thread as it goes; a load that finds `ui/` as
 * it was takes the hints it already has. A newer load of the same workbench stops it.
 */
import { hintsAside, readable, type ScanFile } from "@prismshadow/penguin-library-ui-rules";
import { UI_DIR } from "./store.js";
import type { SourceFile } from "./repo.js";

/** How long the hints of one workbench wait for the loads of others. */
const PATIENCE_MS = 2_000;

/** Said in the status file while the pages are still being read, so that no hints is not taken for none. */
export const READING_PAGES =
  "The pages under ui/ are still being read for hints: read this file again in a second.";

export class PageHints {
  private readonly found = new Map<string, { uiRev: string; hints: string[] }>();
  private readonly running = new Map<string, AbortController>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly loads: () => Iterable<Promise<unknown>>,
    private readonly log: (line: string) => void,
  ) {}

  /** The hints for these pages; undefined while nobody has read them. */
  of(k: string, uiRev: string | null): string[] | undefined {
    if (uiRev === null) return [];
    const found = this.found.get(k);
    return found?.uiRev === uiRev ? found.hints : undefined;
  }

  /** Reads the pages among `files` when the server has a moment, then calls `done`. */
  read(k: string, uiRev: string, files: readonly SourceFile[], done: () => void): void {
    this.stop(k);
    const stop = new AbortController();
    this.running.set(k, stop);
    const work = async () => {
      await this.quiet();
      const hints = stop.signal.aborted ? null : await this.scan(k, files, stop.signal);
      if (hints === null) return;
      this.running.delete(k);
      this.found.set(k, { uiRev, hints });
      done();
    };
    this.queue = this.queue.then(work).catch((err) => this.failed(k, err));
  }

  /** The hints, or none for pages the scan cannot get through: their load is untouched. */
  private async scan(
    k: string,
    files: readonly SourceFile[],
    signal: AbortSignal,
  ): Promise<string[] | null> {
    try {
      return await hintsAside(pagesOf(files), { signal });
    } catch (err) {
      this.failed(k, err);
      return [];
    }
  }

  private failed(k: string, err: unknown): void {
    this.log(`${k}: ui/ not read for hints: ${err instanceof Error ? err.message : String(err)}`);
  }

  /** The workbench is loading again, or gone: what is being read is out of date. */
  stop(k: string): void {
    this.running.get(k)?.abort();
    this.running.delete(k);
  }

  forget(k: string): void {
    this.stop(k);
    this.found.delete(k);
  }

  dispose(): void {
    for (const k of [...this.running.keys()]) this.stop(k);
    this.found.clear();
  }

  /** Resolves once no load is running, or after {@link PATIENCE_MS} of one that does not end. */
  private async quiet(): Promise<void> {
    const loads = [...this.loads()];
    if (loads.length === 0) return;
    let late: NodeJS.Timeout | undefined;
    await Promise.race([
      Promise.allSettled(loads),
      new Promise((resolve) => (late = setTimeout(resolve, PATIENCE_MS))),
    ]);
    clearTimeout(late);
  }
}

const pagesOf = (files: readonly SourceFile[]): ScanFile[] =>
  files
    .filter((file) => file.rel.startsWith(`${UI_DIR}/`) && readable(file.rel))
    .map((file) => ({ path: file.rel, text: new TextDecoder().decode(file.body) }));
