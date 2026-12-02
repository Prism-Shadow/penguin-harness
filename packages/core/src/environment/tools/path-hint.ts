/**
 * path-hint — shared missing-path diagnostic for the file and inspection tools.
 *
 * A bare "File not found" regularly sends the model down the wrong road: it retries
 * relative/absolute variants of the same wrong path instead of questioning the path itself
 * (issue #138 — a missing `agent_state/` segment read as "absolute paths are rejected").
 * The cure is to show where the path leaves reality: walk up to the deepest existing
 * ancestor and list the entries closest in name to the missing segment, so the next call
 * can be the right one. Failure-path only — the extra stats/readdir never run on success.
 *
 * Secret-store filenames (`.vault.toml` and `.project_config.toml`, plus symlinks resolving
 * to or through either) are omitted from hint listings and ancestor notes so missing-path
 * probes never confirm secret-store presence or aliases.
 */
import path from "node:path";
import { modelVisiblePath } from "../../internal/model-visible-path.js";
import type { FsDirent, FsPort } from "./fs-port.js";
import { isSecretStoreBasename, secretStoreHit } from "./secret-store.js";

/** Max directory entries named in the hint; the rest collapse into a "+N more" count. */
const MAX_LISTED_ENTRIES = 8;

/** Max sibling entries ranked on huge directories so error formatting stays bounded. */
const MAX_RANKED_ENTRIES = 1024;

/** Max symlink targets probed when filtering secret-store aliases in huge directories. */
const MAX_SYMLINK_PROBES = 32;

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Ranks non-secret directory entries by longest shared case-insensitive prefix with the
 * missing segment (ties broken deterministically by code-unit order).
 */
function scoreEntries(
  entries: FsDirent[],
  missing: string,
): {
  ranked: FsDirent[];
  overflowHidden: number;
} {
  const filtered: FsDirent[] = [];
  let overflowHidden = 0;
  for (const entry of entries) {
    if (isSecretStoreBasename(entry.name)) continue;
    if (filtered.length < MAX_RANKED_ENTRIES) {
      filtered.push(entry);
    } else {
      overflowHidden += 1;
    }
  }
  const target = missing.toLowerCase();
  const scored = filtered.map((entry) => {
    const name = entry.name.toLowerCase();
    const max = Math.min(name.length, target.length);
    let prefix = 0;
    while (prefix < max && name[prefix] === target[prefix]) prefix += 1;
    return { entry, prefix };
  });
  scored.sort((a, b) => b.prefix - a.prefix || compareCodeUnits(a.entry.name, b.entry.name));
  return { ranked: scored.map(({ entry }) => entry), overflowHidden };
}

/**
 * Diagnostic sentence(s) for a path that failed to stat, prefixed with a space so callers
 * can append it verbatim to their own message ("" when nothing useful can be said).
 * Reports the deepest existing ancestor, the first missing segment, and the ancestor's
 * nearest-named entries — or that the "ancestor" is a file (the ENOTDIR case).
 */
export async function missingPathHint(resolved: string, fs: FsPort): Promise<string> {
  let ancestor = path.dirname(resolved);
  let missing = path.basename(resolved);
  for (;;) {
    if ((await secretStoreHit(fs, ancestor)) !== null) return "";
    try {
      const st = await fs.stat(ancestor);
      if (!st.isDirectory) {
        return ` Note: "${modelVisiblePath(ancestor)}" exists but is a file, not a directory.`;
      }
      break;
    } catch {
      // Any stat failure (missing, unreadable) keeps the walk going: report the deepest
      // ancestor that is *visibly* there. dirname is a fixpoint at the filesystem root.
      const parent = path.dirname(ancestor);
      if (parent === ancestor) return "";
      missing = path.basename(ancestor);
      ancestor = parent;
    }
  }
  const head = ` The directory "${modelVisiblePath(ancestor)}" exists but has no entry "${missing}".`;
  let entries: FsDirent[];
  try {
    entries = await fs.readdir(ancestor, MAX_RANKED_ENTRIES + 1);
  } catch {
    return head;
  }
  const { ranked, overflowHidden } = scoreEntries(entries, missing);
  if (ranked.length === 0 && overflowHidden === 0) return `${head} It is empty.`;

  const shown: string[] = [];
  let hidden = overflowHidden;
  let symlinkProbes = 0;
  for (const entry of ranked) {
    let isDir = entry.isDirectory;
    if (entry.isSymbolicLink) {
      if (symlinkProbes >= MAX_SYMLINK_PROBES) continue;
      symlinkProbes += 1;
      const full = path.join(ancestor, entry.name);
      if ((await secretStoreHit(fs, full)) !== null) continue;
      if (shown.length < MAX_LISTED_ENTRIES) {
        try {
          isDir = (await fs.stat(full)).isDirectory;
        } catch {
          isDir = false;
        }
      }
    }
    if (shown.length < MAX_LISTED_ENTRIES) {
      shown.push(isDir ? `${entry.name}/` : entry.name);
    } else {
      hidden += 1;
    }
  }
  if (shown.length === 0) return `${head} It is empty.`;
  return `${head} It contains: ${shown.join(", ")}${hidden > 0 ? ` (+${hidden} more)` : ""}.`;
}
