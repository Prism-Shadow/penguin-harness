import fs from "node:fs";
export { BUILD_DIR, compileWorkbench, pruneBuilds } from "./compile.js";
export { compileWorkbenchUi, hasTsxPages, type UiBuild } from "./compile-ui.js";

/** Observe source edits, including the first directory created after startup. */
export function watchWorkbenches(
  declared: string,
  changed: (segments: string[]) => void,
  appeared: () => void,
  failed: () => void,
): { close(): void } | undefined {
  if (!fs.existsSync(declared)) {
    const created = (stat: fs.Stats) => {
      if (!stat.isDirectory()) return;
      fs.unwatchFile(declared, created);
      appeared();
    };
    try {
      fs.watchFile(declared, { persistent: false, interval: 500 }, created);
    } catch {
      return;
    }
    return { close: () => fs.unwatchFile(declared, created) };
  }
  // Watch the REAL path: libuv compares each event's filename against the string it was
  // given, and a Windows short name (`RUNNER~1\…`, which is what os.tmpdir() hands back
  // on a CI runner) never matches the long name the events carry — the mismatch trips an
  // assertion inside fs-event.c and aborts the whole process, which no `try` can catch.
  let dir: string;
  try {
    dir = fs.realpathSync.native(declared);
  } catch {
    dir = declared;
  }
  let watcher: fs.FSWatcher;
  try {
    watcher = fs.watch(dir, { recursive: true }, (event, filename) => {
      const segments = typeof filename === "string" ? filename.split(/[\\/]/) : [];
      // Windows reports reads of a Workbench directory as changes. Only a rename adds or removes it.
      if (event === "change" && segments.length === 1) return;
      changed(segments);
    });
  } catch {
    return;
  }
  watcher.on("error", () => {
    watcher.close();
    failed();
  });
  return watcher;
}
