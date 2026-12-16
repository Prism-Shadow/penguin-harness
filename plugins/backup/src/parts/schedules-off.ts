/**
 * A restored Agent's scheduled tasks arrive switched off, so two computers never run the same task:
 * in the Agent's package, every `agent_state/schedule/<name>.toml` whose `enabled` is true gets
 * `enabled = false` before the host's import sees it. The line is changed in place and the result
 * parsed again; when that does not read back as the same task switched off, the file is written
 * again from its parsed document. A package with no task switched on is passed through untouched;
 * an unreadable task file is left as it is (the scheduler already skips it), and so is
 * `schedule/expired/`, whose tasks are settled.
 *
 * The package's declared sizes are checked against the host's caps before anything is inflated:
 * one past them is passed through for the host's import to refuse.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { parse, stringify } from "smol-toml";
import { MAX_ENTRIES, MAX_UNPACKED_BYTES } from "@prismshadow/penguin-library-agent/agent-zip";

const ENABLED_LINE = /^([ \t]*)enabled[ \t]*=[ \t]*true[ \t]*(#.*)?$/m;

function sameTask(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return JSON.stringify({ ...a, enabled: false }) === JSON.stringify(b);
}

/** `text` with its task switched off; null when it is not switched on (or cannot be read). */
export function switchedOff(text: string): string | null {
  let doc: Record<string, unknown>;
  try {
    doc = parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (doc.enabled !== true) return null;
  const edited = text.replace(ENABLED_LINE, (_line, indent: string) => `${indent}enabled = false`);
  try {
    if (edited !== text && sameTask(doc, parse(edited) as Record<string, unknown>)) return edited;
  } catch {
    // Fall through to the rewrite.
  }
  return stringify({ ...doc, enabled: false });
}

/** The package with its Agent's tasks switched off, and how many were switched on. */
export function schedulesOff(
  pkg: Uint8Array,
  agentId: string,
): { bytes: Uint8Array; count: number } {
  const schedule = new RegExp(`^${agentId}/agent_state/schedule/[^/]+\\.toml$`);
  let entries = 0;
  let unpacked = 0;
  let tasks: Record<string, Uint8Array>;
  try {
    tasks = unzipSync(pkg, {
      filter: (file) => {
        entries += 1;
        unpacked += file.originalSize;
        return schedule.test(file.name);
      },
    });
  } catch {
    return { bytes: pkg, count: 0 };
  }
  if (entries > MAX_ENTRIES || unpacked > MAX_UNPACKED_BYTES) return { bytes: pkg, count: 0 };
  const changed: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(tasks)) {
    const off = switchedOff(strFromU8(data));
    if (off !== null) changed[name] = strToU8(off);
  }
  const count = Object.keys(changed).length;
  if (count === 0) return { bytes: pkg, count: 0 };
  return { bytes: zipSync({ ...unzipSync(pkg), ...changed }), count };
}
